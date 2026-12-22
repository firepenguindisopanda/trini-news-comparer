/**
 * AgentOrchestrator
 *
 * Runs the 5-agent NVIDIA NIMs comparison pipeline:
 *   1. TopicExpander    - enriches user topic
 *   2. ArticleMatcher   - picks relevant headlines
 *      (code then reads those articles and numbers their passages)
 *   3. SourceAnalyst    - per-source tone/emphasis/omissions (parallel)
 *   4. CrossSynthesizer - cross-source comparison
 *      (code drops any finding whose quote is not in the passage it cites)
 *   5. Verifier         - checks that the evidence supports what is left
 *
 * Each agent publishes progress via Pusher, caches intermediate results
 * in Redis. If no analysis can be produced it throws AnalysisUnavailableError
 * rather than filling the gap with template text.
 */

import { NvidiaNimsClient } from "./NvidiaNimsClient.js";
import {
  TOPIC_EXPANDER_PROMPT,
  ARTICLE_MATCHER_PROMPT,
  SOURCE_ANALYST_PROMPT,
  CROSS_SOURCE_SYNTHESIZER_PROMPT,
  VERIFIER_PROMPT,
  TOPIC_EXPANDER_SCHEMA,
  ARTICLE_MATCHER_SCHEMA,
  SOURCE_ANALYST_SCHEMA,
  CROSS_SOURCE_SYNTHESIZER_SCHEMA,
  VERIFIER_SCHEMA,
} from "./prompts.js";
import type { ComparisonClaim, EvidencePoint, ScrapedArticle, NewsSourceReport, NewsComparisonResult, NewsSynthesis } from "../types.js";
import { buildPassages, checkClaims, checkFindings, filterSentences, forPrompt, omissionCandidates, splitSentences, type Passage, type RawClaim, type RawFinding } from "./evidence.js";
import { readArticles, type ReadArticle } from "../../server/services/articleReader.js";
import { balanceBySource, groupBySource } from "../../server/services/headlineMatcher.js";
import { publishProgress, type ProgressPayload } from "../../server/services/pusher.js";
import {
  setCachedComparison,
} from "../../server/services/cache.js";
import { childLogger } from "../../server/services/logger.js";
import { applyOutputGuardrail } from "../../server/services/outputGuardrail.js";
import { getCheckpoint, setCheckpoint } from "../../server/services/cache.js";
import { createNimClassifier } from "../../server/services/nimClassifier.js";
import type { ModelConfig } from "./models.js";

const log = childLogger({ module: "orchestrator" });

/** Relevant articles exist, but the AI could not analyse them. */
export class AnalysisUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AnalysisUnavailableError";
  }
}

/** Most headlines sent to the matcher, shared evenly between sources. */
const MAX_HEADLINES = 150;
const MIN_RELEVANCE = 0.5;
const MAX_ARTICLES_PER_SOURCE = 3;

/** Quick non-crypto hash for article-set invalidation. */
function simpleHash(items: string[]): string {
  let h = 0;
  for (const s of items) {
    for (let i = 0; i < s.length; i++) {
      h = (h << 5) - h + s.charCodeAt(i);
      h |= 0;
    }
  }
  return Math.abs(h).toString(36);
}

//
// Types
//

interface TopicExpanderOutput {
  expandedTopic: string; searchTerms: string[]; entities: string[]; originalTopic: string;
  /** Set when the AI failed and a basic fallback was used; never checkpointed. */
  degraded?: boolean;
}

interface MatchedArticle extends ScrapedArticle {
  relevanceScore: number;
}

interface ArticleMatcherOutput {
  matchedArticles: MatchedArticle[];
  degraded?: boolean;
}

interface Check {
  verified: boolean;
  issues: string[];
  failed: boolean;
}

/** A comparison before checking. */
interface Draft {
  claims: ComparisonClaim[];
  takeaway?: ComparisonClaim;
}

interface VerifierOutput {
  checks?: { id: string; reason: string; supported: boolean }[];
}

//
// Config
//

export interface OrchestratorConfig extends ModelConfig {
  nvidiaApiKey: string;
}

//
// Orchestrator
//

export class AgentOrchestrator {
  private nvidia: NvidiaNimsClient;
  private cfg: OrchestratorConfig;

  constructor(config: OrchestratorConfig) {
    this.nvidia = new NvidiaNimsClient(config.nvidiaApiKey);
    this.cfg = config;
  }

  /** Expose the NIMs client for circuit-breaker inspection. */
  getCircuitState(): string { return this.nvidia.getCircuitState(); }
  getCircuitSummary(): Record<string, unknown> { return this.nvidia.getCircuitSummary(); }
  resetCircuit(): void { this.nvidia.resetCircuit(); }

  /** Models in use, without the API key. */
  getModels(): ModelConfig {
    const { nvidiaApiKey: _key, ...models } = this.cfg;
    return models;
  }

  //
  // Progress helper
  //

  private async pub(
    sessionId: string,
    stage: string,
    status: ProgressPayload["status"],
    message: string,
    progress: number,
    metadata?: Record<string, unknown>,
  ) {
    await publishProgress(sessionId, {
      stage, status, message, progress,
      timestamp: new Date().toISOString(),
      metadata,
    });
  }

  //
  // Agent 1 - TopicExpander
  //

  private async expandTopic(
    topic: string,
    sessionId: string,
  ): Promise<TopicExpanderOutput> {
    await this.pub(sessionId, "topicExpander", "started", "Expanding topic with Trinidad context…", 10);

    try {
      const { data } = await this.nvidia.chat<TopicExpanderOutput>({
        model: this.cfg.expanderModel,
        systemPrompt: TOPIC_EXPANDER_PROMPT,
        userContent: JSON.stringify({ topic }),
        agent: "TopicExpander",
        requestId: `topic-expand-${sessionId.slice(0, 8)}`,
        responseSchema: TOPIC_EXPANDER_SCHEMA,
      });

      const output: TopicExpanderOutput = {
        expandedTopic: data.expandedTopic || topic,
        searchTerms: Array.isArray(data.searchTerms) && data.searchTerms.length > 0 ? data.searchTerms : [topic],
        entities: Array.isArray(data.entities) ? data.entities : [],
        originalTopic: topic,
      };

      await this.pub(sessionId, "topicExpander", "completed",
        `Expanded to ${output.searchTerms.length} search terms`, 20);
      return output;
    } catch (err) {
      log.warn({ err: (err as Error).message }, "TopicExpander failed, using fallback");
      await this.pub(sessionId, "topicExpander", "failed", "Topic expansion failed, using original", 20);
      return { expandedTopic: topic, searchTerms: [topic], entities: [], originalTopic: topic, degraded: true };
    }
  }

  //
  // Agent 2 - ArticleMatcher
  //

  private async matchArticles(
    expanded: TopicExpanderOutput,
    articles: ScrapedArticle[],
    sessionId: string,
  ): Promise<ArticleMatcherOutput> {
    await this.pub(sessionId, "articleMatcher", "started",
      `Matching ${articles.length} articles to topic…`, 25);

    try {
      const candidates = balanceBySource(articles, MAX_HEADLINES);
      const { data } = await this.nvidia.chat<{ matchedArticles?: { id: number; relevanceScore: number }[] }>({
        model: this.cfg.matcherModel,
        systemPrompt: ARTICLE_MATCHER_PROMPT,
        userContent: JSON.stringify({
          topic: expanded,
          headlines: candidates.map((a, id) => ({ id, source: a.source, title: a.title })),
        }),
        agent: "ArticleMatcher",
        requestId: `match-${sessionId.slice(0, 8)}`,
        responseSchema: ARTICLE_MATCHER_SCHEMA,
      });

      // The model only returns ids and scores; everything else comes from the scrape.
      const scores = new Map((data.matchedArticles ?? []).map((m) => [m.id, Number(m.relevanceScore) || 0]));
      const matched = candidates
        .map((a, id) => ({ ...a, relevanceScore: scores.get(id) ?? 0 }))
        .filter((a) => a.relevanceScore >= MIN_RELEVANCE)
        .sort((a, b) => b.relevanceScore - a.relevanceScore);

      await this.pub(sessionId, "articleMatcher", "completed",
        `Matched ${matched.length} of ${articles.length} headlines`, 40, { matchCount: matched.length });
      return { matchedArticles: matched };
    } catch (err) {
      log.warn({ err: (err as Error).message }, "ArticleMatcher failed, using keyword fallback");
      return this.keywordFallback(expanded, articles, sessionId);
    }
  }

  private keywordFallback(
    expanded: TopicExpanderOutput,
    articles: ScrapedArticle[],
    sessionId: string,
  ): ArticleMatcherOutput {
    const terms = [...expanded.searchTerms, expanded.originalTopic]
      .flatMap((t) => t.toLowerCase().split(/\s+/))
      .filter((t) => t.length > 2);
    const unique = [...new Set(terms)];

    const matched: MatchedArticle[] = articles
      .map((a) => {
        const lower = a.title.toLowerCase();
        const count = unique.filter((t) => lower.includes(t)).length;
        if (count === 0) return null;
        return {
          ...a,
          relevanceScore: Math.min(1, count / Math.max(3, unique.length) + 0.3),
        };
      })
      .filter((m): m is MatchedArticle => m !== null)
      .sort((a, b) => b.relevanceScore - a.relevanceScore);

    this.pub(sessionId, "articleMatcher", "completed",
      `Keyword fallback: ${matched.length} matches`, 40, { matchCount: matched.length });
    return { matchedArticles: matched, degraded: true };
  }

  //
  // Agent 3 - SourceAnalyst (parallel per source)
  //

  /** Report on one outlet, or null if the AI failed. */
  private async analyzeSource(
    topic: string,
    sourceName: string,
    articles: ReadArticle[],
    passages: Passage[],
  ): Promise<NewsSourceReport | null> {
    const primary = articles.find((a) => a.basis !== "headline") ?? articles[0];
    const base = {
      sourceName,
      headline: primary.title,
      publishDate: primary.pubDate,
      articleUrl: primary.link,
      basis: primary.basis,
      articlesRead: articles.map(({ title, link, basis }) => ({ title, link, basis })),
    };

    // With only a headline there is no coverage to describe, so don't ask for it.
    if (primary.basis === "headline") {
      return {
        ...base,
        synopsis: "The app could not read this outlet's article, so only its headline is used.",
        toneAngle: "Not assessed",
        detailsEmphasized: [],
        detailsOmittedOrDownplayed: [],
      };
    }

    const own = passages.filter((p) => p.source === sourceName);
    const others = omissionCandidates(passages, sourceName);
    // Saying what an outlet left out needs the full text of what it did publish.
    const canJudgeOmissions = others.length > 0 && articles.every((a) => a.basis === "article");

    try {
      const { data } = await this.nvidia.chat<{
        synopsis?: string; toneAngle?: string; emphasized?: RawFinding[]; notMentioned?: RawFinding[];
      }>({
        model: this.cfg.analystModel,
        systemPrompt: SOURCE_ANALYST_PROMPT,
        userContent: JSON.stringify({
          topic, outlet: sourceName, canJudgeOmissions,
          outletPassages: forPrompt(own),
          otherPassages: canJudgeOmissions ? forPrompt(others) : [],
        }),
        agent: "SourceAnalyst",
        requestId: `analyst-${sourceName.replace(/\s+/g, "-")}-${Date.now()}`,
        responseSchema: SOURCE_ANALYST_SCHEMA,
      });
      if (!data.synopsis) throw new Error("No synopsis returned");

      return {
        ...base,
        synopsis: data.synopsis,
        toneAngle: data.toneAngle || "Not assessed",
        detailsEmphasized: checkFindings(data.emphasized, own),
        detailsOmittedOrDownplayed: canJudgeOmissions ? checkFindings(data.notMentioned, others) : [],
      };
    } catch (err) {
      log.warn({ err: (err as Error).message, sourceName }, "SourceAnalyst failed");
      return null;
    }
  }

  //
  // Agent 4 - CrossSourceSynthesizer
  //

  private async synthesize(
    topic: string,
    reports: NewsSourceReport[],
    passages: Passage[],
    sessionId: string,
  ): Promise<Draft> {
    await this.pub(sessionId, "synthesizer", "started",
      `Comparing ${reports.length} outlets…`, 70);

    const userContent = JSON.stringify({
      topic,
      passages: forPrompt(passages),
      reports: reports.map(({ sourceName, synopsis, toneAngle, basis }) => ({ sourceName, synopsis, toneAngle, basis })),
    });

    let answered = false;
    for (const model of new Set([this.cfg.synthesizerModel, this.cfg.fallbackSynthesizerModel])) {
      try {
        const { data } = await this.nvidia.chat<{ claims?: RawClaim[]; takeaway?: RawClaim }>({
          model,
          systemPrompt: CROSS_SOURCE_SYNTHESIZER_PROMPT,
          userContent,
          maxTokens: 4096,
          agent: "CrossSourceSynthesizer",
          requestId: `synthesize-${sessionId.slice(0, 8)}`,
          responseSchema: CROSS_SOURCE_SYNTHESIZER_SCHEMA,
        });
        answered = true;
        const claims = checkClaims(data.claims, passages);
        if (claims.length === 0) throw new Error("No claim had a valid quote from every outlet it names");
        log.info({ model, returned: data.claims?.length, kept: claims.length }, "Claims checked");
        await this.pub(sessionId, "synthesizer", "completed", "Comparison written", 85);
        return { claims, takeaway: checkClaims([data.takeaway], passages)[0] };
      } catch (err) {
        log.warn({ err: (err as Error).message, model }, "Synthesizer failed");
      }
    }
    await this.pub(sessionId, "synthesizer", "failed", "Synthesis failed", 85);
    // The per-outlet reports are still good, so show those without a comparison.
    if (answered) return { claims: [] };
    throw new AnalysisUnavailableError("Cross-source synthesis failed");
  }

  //
  // Agent 5 - Verifier
  //

  /** Judges every sentence and finding, and removes those the evidence doesn't support. */
  private async verify(
    draft: Draft,
    reports: NewsSourceReport[],
    passages: Passage[],
    sessionId: string,
  ): Promise<Check> {
    await this.pub(sessionId, "verifier", "started", "Checking the comparison against the articles…", 88);

    // Items are keyed by the sentence, finding or claim they describe.
    type Key = string | EvidencePoint | ComparisonClaim;
    const items = new Map<Key, Record<string, unknown>>();
    const add = (key: Key, item: Record<string, unknown>) => {
      if (!items.has(key)) items.set(key, { id: `V${items.size + 1}`, ...item });
    };
    const addText = (text: string, about: string) => {
      for (const sentence of text.split(/\n+/).flatMap(splitSentences)) add(sentence, { type: "sentence", about, text: sentence });
    };
    const addPoints = (points: EvidencePoint[], type: string, outlet?: string) => {
      for (const p of points) add(p, { type, outlet: outlet ?? p.sourceName, text: p.text, quote: p.quote, quoteFrom: p.sourceName });
    };
    for (const claim of draft.takeaway ? [...draft.claims, draft.takeaway] : draft.claims) {
      add(claim, { type: "claim", text: claim.text, quotes: claim.evidence.map((e) => ({ outlet: e.sourceName, quote: e.quote })) });
    }
    const described = reports.filter((r) => r.basis !== "headline");
    for (const report of described) {
      addText(report.synopsis, report.sourceName);
      addPoints(report.detailsEmphasized, "emphasized", report.sourceName);
      addPoints(report.detailsOmittedOrDownplayed, "notMentioned", report.sourceName);
    }

    try {
      const { data } = await this.nvidia.chat<VerifierOutput>({
        model: this.cfg.verifierModel,
        systemPrompt: VERIFIER_PROMPT,
        userContent: JSON.stringify({ passages: forPrompt(passages), items: [...items.values()] }),
        maxTokens: 4096,
        agent: "Verifier",
        requestId: `verify-${sessionId.slice(0, 8)}`,
        responseSchema: VERIFIER_SCHEMA,
      });

      const verdicts = new Map((data.checks ?? []).map((c) => [c.id, c]));
      const unchecked = [...items.values()].filter((item) => !verdicts.has(String(item.id))).length;
      const removed = [...items.values()].filter((item) => verdicts.get(String(item.id))?.supported === false);
      const keep = (key: Key) => verdicts.get(String(items.get(key)?.id))?.supported !== false;

      draft.claims = draft.claims.filter(keep);
      if (draft.takeaway && !keep(draft.takeaway)) draft.takeaway = undefined;
      for (const report of described) {
        report.synopsis = filterSentences(report.synopsis, keep) || "The AI's description did not pass its checks, so it was removed.";
        report.detailsEmphasized = report.detailsEmphasized.filter(keep);
        report.detailsOmittedOrDownplayed = report.detailsOmittedOrDownplayed.filter(keep);
      }

      const issues: string[] = [];
      if (unchecked > 0) issues.push(`${unchecked} of ${items.size} statements could not be checked.`);
      if (draft.claims.length === 0) issues.push("The comparison was removed because the articles did not support it.");
      const verified = issues.length === 0;
      log.info({
        items: items.size, unchecked,
        removed: removed.map((item) => ({ type: item.type, text: item.text, reason: verdicts.get(String(item.id))?.reason })),
      }, "Verification complete");
      await this.pub(sessionId, "verifier", "completed",
        `Checked ${items.size - unchecked} statements and removed ${removed.length}`, 95, { verified });
      return { verified, issues, failed: false };
    } catch (err) {
      log.warn({ err: (err as Error).message }, "Verifier failed");
      await this.pub(sessionId, "verifier", "failed", "Verification unavailable", 95);
      return { verified: false, issues: ["The automatic check could not be completed"], failed: true };
    }
  }

  //
  // Public entry point - runs the full 5-agent pipeline
  //

  async compareNews(
    topic: string,
    scrapedArticles: ScrapedArticle[],
    sessionId: string,
  ): Promise<{ result: NewsComparisonResult; cost: number }> {
    await this.pub(sessionId, "orchestrator", "started", `Multi-agent analysis for "${topic}"`, 0,
      { sessionId });

    // Agent 1: Topic Expansion (checkpointable - independent of articles) ---
    const expanderCheck = await getCheckpoint<TopicExpanderOutput>(topic, "expander");
    let expanded: TopicExpanderOutput;
    if (expanderCheck) {
      expanded = expanderCheck.data;
      log.info({ topic }, "Loaded TopicExpander from checkpoint");
      await this.pub(sessionId, "topicExpander", "completed", "Loaded from cache", 20);
    } else {
      expanded = await this.expandTopic(topic, sessionId);
      if (!expanded.degraded) await setCheckpoint(topic, "expander", expanded);
    }

    // Agent 2: Article Matching (checkpoint invalidated if articles changed) ---
    const matcherCheck = await getCheckpoint<ArticleMatcherOutput>(topic, "matcher");
    let matchedOutput: ArticleMatcherOutput;
    if (matcherCheck && matcherCheck.articleSetHash === simpleHash(scrapedArticles.map(a => a.link))) {
      matchedOutput = matcherCheck.data;
      log.info({ topic }, "Loaded ArticleMatcher from checkpoint");
      await this.pub(sessionId, "articleMatcher", "completed", "Loaded from cache", 40);
    } else {
      matchedOutput = await this.matchArticles(expanded, scrapedArticles, sessionId);
      if (!matchedOutput.degraded) await setCheckpoint(topic, "matcher", matchedOutput, scrapedArticles);
    }

    // Read the best matches from each outlet and number their passages ---
    const toRead = [...groupBySource(matchedOutput.matchedArticles).values()]
      .flatMap((group) => group.slice(0, MAX_ARTICLES_PER_SOURCE));
    await this.pub(sessionId, "articleReader", "started", `Reading ${toRead.length} articles…`, 42);
    const read = await readArticles(toRead);
    const passages = buildPassages(read);
    const withText = read.filter((a) => a.basis !== "headline").length;
    log.info({ matched: matchedOutput.matchedArticles.length, toRead: toRead.length, withText }, "Articles read");
    await this.pub(sessionId, "articleReader", "completed", `Read ${withText} of ${toRead.length} articles`, 50);

    // Agent 3: Source Analysis (PARALLEL) ---
    const bySource = groupBySource(read);
    await this.pub(sessionId, "sourceAnalysts", "started", `Analyzing ${bySource.size} outlets…`, 52);
    const reports = (await Promise.all(
      [...bySource].map(([sourceName, articles]) => this.analyzeSource(topic, sourceName, articles, passages)),
    )).filter((r): r is NewsSourceReport => r !== null);
    const analysed = reports.filter((r) => r.basis !== "headline");
    await this.pub(sessionId, "sourceAnalysts", "completed", `Analyzed ${analysed.length} outlets`, 65);
    if (withText > 0 && analysed.length === 0) {
      throw new AnalysisUnavailableError("Every source analysis failed");
    }

    // Agents 4 and 5: compare, then check. Needs two outlets, at least one with text ---
    let synthesis: NewsSynthesis = { overallAnalysis: "", keyTakeaway: "", claims: [] };
    let check: Check | null = null;
    if (reports.length >= 2 && analysed.length >= 1) {
      const draft = await this.synthesize(topic, reports, passages, sessionId);
      check = await this.verify(draft, reports, passages, sessionId);
      synthesis = {
        claims: draft.claims,
        keyTakeaway: draft.takeaway?.text ?? "",
        overallAnalysis: draft.claims.map((claim) => claim.text).join(" ")
          || "No comparison is shown, because none of the AI's statements passed their checks.",
      };
    } else {
      synthesis.overallAnalysis =
        reports.length === 0
          ? `No headlines matching "${topic}" were found in the latest scan. Try a different search term.`
          : analysed.length === 0
            ? "Only headlines could be read for this topic, so there is no analysis. Follow the links to read the articles."
            : "Only one outlet's coverage could be found and analysed, so there is nothing to compare it with.";
      await this.pub(sessionId, "synthesizer", "skipped", "Not enough coverage to compare", 85);
    }

    // Assemble final result ---
    const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
    const result: NewsComparisonResult = {
      topic,
      summary: reports.length === 0
        ? `No matching headlines found for "${topic}".`
        : `Found ${count(matchedOutput.matchedArticles.length, "related headline")} from ${count(bySource.size, "outlet")}, and read ${count(withText, "article")}.`,
      lastUpdated: new Date().toISOString(),
      synthesis,
      sourcesFound: reports,
      analysisStatus: "complete",
      matchedHeadlines: [],
      // Without a comparison the verifier never ran, so don't claim a pass.
      verificationStatus: !check ? "not_checked" : check.verified ? "verified" : "flagged",
      verificationIssues: check?.issues ?? [],
    };

    // Output guardrail: PII redaction + optional content safety check
    const contentCheck = createNimClassifier(this.cfg.nvidiaApiKey, this.cfg.guardrailModel);

    const safe = await applyOutputGuardrail(result as unknown as Record<string, unknown>, contentCheck);
    if (!safe) {
      result.verificationStatus = "flagged";
      result.verificationIssues.push("Content flagged by output safety check.");
      log.warn({ topic }, "Output guardrail flagged content");
    }

    // Cache only complete results, so a partial one is retried next time
    const complete = analysed.length > 0 && reports.length === bySource.size && !matchedOutput.degraded && !check?.failed && !read.some((a) => a.deferred);
    if (complete) await setCachedComparison(topic, result);

    const totalCost = this.nvidia.getTotalCost();
    log.info({ sources: reports.length, verified: check?.verified ?? null, cost: Number(totalCost.toFixed(5)) }, "Pipeline complete");

    await this.pub(sessionId, "orchestrator", "completed", "Analysis complete!", 100, {
      result,
      sourceCount: reports.length,
      verified: check?.verified ?? null,
      cost: totalCost,
      costBreakdown: this.nvidia.getCostBreakdown(),
      circuitState: this.getCircuitState(),
    });

    return { result, cost: totalCost };
  }
}
