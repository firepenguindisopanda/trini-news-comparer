/**
 * AgentOrchestrator
 *
 * Runs the NVIDIA NIMs comparison pipeline:
 *   1. TopicExpander    - enriches user topic
 *   2. ArticleMatcher   - picks relevant headlines
 *      (code then reads those articles and numbers their passages)
 *   3. SourceAnalyst    - per-source tone and emphasis (parallel)
 *      FactFinder       - lists the facts to compare (parallel with 3)
 *      FactChecker      - looks for each fact in one outlet's full text
 *      (code decides what each box of the grid may say; see facts.ts)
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
  FACT_FINDER_PROMPT,
  FACT_CHECKER_PROMPT,
  VERIFIER_PROMPT,
  TOPIC_EXPANDER_SCHEMA,
  ARTICLE_MATCHER_SCHEMA,
  SOURCE_ANALYST_SCHEMA,
  CROSS_SOURCE_SYNTHESIZER_SCHEMA,
  FACT_FINDER_SCHEMA,
  FACT_CHECKER_SCHEMA,
  VERIFIER_SCHEMA,
} from "./prompts.js";
import type { ComparisonClaim, ComparisonProgress, EvidencePoint, Fact, ScrapedArticle, SharedArticle, NewsSourceReport, NewsComparisonResult, NewsSynthesis } from "../types.js";
import { buildPassages, checkClaims, checkFindings, claimsAbsence, filterSentences, forPrompt, labelTitles, splitSentences, type Passage, type RawClaim, type RawFinding } from "./evidence.js";
import { checkFacts, decideCells, findSharedArticles, rankFacts, readVerdict, type RawFactCheck, type Verdict } from "./facts.js";
import { isOneText } from "../lib/facts.js";
import { outletsNotLoaded } from "../lib/outlets.js";
import { readArticles, type ReadArticle } from "../../server/services/articleReader.js";
import { balanceBySource, groupBySource, matchHeadlines, similarTitles } from "../../server/services/headlineMatcher.js";
import { publishProgress, type ProgressPayload } from "../../server/services/pusher.js";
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
/** The matcher scores the same story 0.7 or more. Below that, outlets would look silent on stories they never covered. */
const MIN_RELEVANCE = 0.7;
const SAME_STORY = 0.9;
const MAX_ARTICLES_PER_SOURCE = 3;
/** Enough for three long articles. Beyond it, absences can't be judged. */
const MAX_CHECK_CHARS = 40_000;
const REMOVED_SYNOPSIS = "The AI's description did not pass its checks, so it was removed.";

/** When there are too many headlines for the matcher, keep the ones sharing words with the topic. */
export function pickCandidates(articles: ScrapedArticle[], terms: string[]): ScrapedArticle[] {
  if (articles.length <= MAX_HEADLINES) return balanceBySource(articles, MAX_HEADLINES);
  const likely = new Set(terms.flatMap((term) => matchHeadlines(term, articles)));
  const rest = articles.filter((a) => !likely.has(a));
  const first = balanceBySource([...likely], MAX_HEADLINES);
  return [...first, ...balanceBySource(rest, MAX_HEADLINES - first.length)];
}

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

export interface CompareOptions {
  /** Outlets that gave nothing in the latest check. */
  notLoaded?: string[];
  onProgress?: (change: Partial<ComparisonProgress>) => void;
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
      const candidates = pickCandidates(articles, [expanded.originalTopic, ...expanded.searchTerms]);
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
      // The AI can miss an outlet's near-identical headline, which would make that outlet look silent.
      const anchors = [expanded.originalTopic, ...candidates.filter((_, id) => scores.get(id) >= SAME_STORY).map((a) => a.title)];
      const twin = (title: string) => anchors.some((anchor) => similarTitles(anchor, title));
      const matched = candidates
        .map((a, id) => ({ ...a, relevanceScore: Math.max(scores.get(id) ?? 0, twin(a.title) ? SAME_STORY : 0) }))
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
      };
    }

    const own = passages.filter((p) => p.source === sourceName);

    try {
      const { data } = await this.nvidia.chat<{
        synopsis?: string; toneAngle?: string; emphasized?: RawFinding[];
      }>({
        model: this.cfg.analystModel,
        systemPrompt: SOURCE_ANALYST_PROMPT,
        userContent: JSON.stringify({ topic, outlet: sourceName, passages: forPrompt(own) }),
        agent: "SourceAnalyst",
        requestId: `analyst-${sourceName.replace(/\s+/g, "-")}-${Date.now()}`,
        responseSchema: SOURCE_ANALYST_SCHEMA,
      });
      if (!data.synopsis) throw new Error("No synopsis returned");

      const synopsis = filterSentences(data.synopsis, (sentence) => !claimsAbsence(sentence)) || REMOVED_SYNOPSIS;

      return {
        ...base,
        synopsis,
        synopsisAiWording: labelTitles(synopsis, passages).aiWording,
        toneAngle: data.toneAngle || "Not assessed",
        detailsEmphasized: checkFindings(data.emphasized, own)
          .map((point) => ({ ...point, ...labelTitles(point.text, passages) })),
      };
    } catch (err) {
      log.warn({ err: (err as Error).message, sourceName }, "SourceAnalyst failed");
      return null;
    }
  }

  //
  // The grid - FactFinder, then one FactChecker per outlet
  //

  /** Which outlet reported which fact. Empty if the AI failed or nothing passed. */
  private async compareFacts(
    topic: string,
    headlines: ScrapedArticle[],
    read: ReadArticle[],
    passages: Passage[],
    shared: SharedArticle[][],
    sessionId: string,
  ): Promise<Fact[]> {
    try {
      const { data } = await this.nvidia.chat<{ facts?: unknown }>({
        model: this.cfg.synthesizerModel,
        systemPrompt: FACT_FINDER_PROMPT,
        userContent: JSON.stringify({ topic, passages: forPrompt(passages) }),
        maxTokens: 4096,
        agent: "FactFinder",
        requestId: `facts-${sessionId.slice(0, 8)}`,
        responseSchema: FACT_FINDER_SCHEMA,
      });
      const found = checkFacts(data.facts, passages);
      if (found.length === 0) return [];

      const texts = found.map((fact) => fact.text);
      const byOutlet = new Map(await Promise.all(
        [...groupBySource(read)].map(async ([outlet, articles]) =>
          [outlet, await this.checkOutlet(topic, texts, outlet, articles, sessionId)] as const),
      ));
      const facts = found.map((fact, i): Fact => ({
        text: fact.text,
        ...(fact.aiWording && { aiWording: fact.aiWording }),
        cells: decideCells(fact, new Map([...byOutlet].map(([outlet, verdicts]) => [outlet, verdicts[i]])), read, headlines),
      }));
      const ranked = rankFacts(facts, shared);
      log.info({ found: found.length, kept: ranked.length }, "Facts checked");
      return ranked;
    } catch (err) {
      log.warn({ err: (err as Error).message }, "FactFinder failed");
      return [];
    }
  }

  /** Look for every fact in the whole of one outlet's text. */
  private async checkOutlet(
    topic: string,
    facts: string[],
    outlet: string,
    articles: ReadArticle[],
    sessionId: string,
  ): Promise<Verdict[]> {
    const unsure = facts.map((): Verdict => ({ kind: "unsure" }));
    const length = articles.flatMap((a) => a.paragraphs).join("").length;
    if (length > MAX_CHECK_CHARS) return unsure;
    const own = buildPassages(articles, Infinity);

    try {
      const { data } = await this.nvidia.chat<{ sameStory?: boolean; checks?: RawFactCheck[] }>({
        model: this.cfg.verifierModel,
        systemPrompt: FACT_CHECKER_PROMPT,
        userContent: JSON.stringify({
          topic, outlet, passages: forPrompt(own), facts: facts.map((text, i) => ({ id: `F${i + 1}`, text })),
        }),
        maxTokens: 4096,
        agent: "FactChecker",
        requestId: `check-facts-${outlet.replace(/\s+/g, "-")}-${sessionId.slice(0, 8)}`,
        responseSchema: FACT_CHECKER_SCHEMA,
      });
      const byId = new Map((data.checks ?? []).map((check) => [check.id, check]));
      const verdicts = facts.map((text, i) => readVerdict(byId.get(`F${i + 1}`), text, own));
      if (data.sameStory === true) return verdicts;
      // An outlet that wasn't covering this story didn't leave anything out of it.
      return verdicts.map((verdict) => (verdict.kind === "absent" ? { kind: "unsure" } : verdict));
    } catch (err) {
      log.warn({ err: (err as Error).message, outlet }, "FactChecker failed");
      return unsure;
    }
  }

  //
  // Agent 4 - CrossSourceSynthesizer
  //

  private async synthesize(
    topic: string,
    reports: NewsSourceReport[],
    passages: Passage[],
    shared: SharedArticle[][],
    sessionId: string,
  ): Promise<Draft> {
    await this.pub(sessionId, "synthesizer", "started",
      `Comparing ${reports.length} outlets…`, 70);

    const userContent = JSON.stringify({
      topic,
      sharedText: shared.map((group) => [...new Set(group.map((a) => a.outlet))]),
      passages: forPrompt(passages),
      reports: reports.map(({ sourceName, synopsis, basis }) => ({ sourceName, synopsis, basis })),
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
        // Outlets that ran the same article can't differ, whatever the AI says.
        const usable = (raw: unknown) => checkClaims(raw, passages).filter((claim) => !isOneText(claim.evidence, shared));
        const claims = usable(data.claims);
        if (claims.length === 0) throw new Error("No claim had a valid quote from every outlet it names");
        log.info({ model, returned: data.claims?.length, kept: claims.length }, "Claims checked");
        await this.pub(sessionId, "synthesizer", "completed", "Comparison written", 85);
        return { claims, takeaway: usable([data.takeaway])[0] };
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

  /** Judges every sentence and finding, and labels those the evidence doesn't support. */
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
      for (const sentence of text.split(/\n+/).flatMap(splitSentences)) add(sentence, { type: "sentence", about, text: sentence, alreadyLabelled: labelTitles(sentence, passages).aiWording });
    };
    const addPoints = (points: EvidencePoint[], type: string, outlet?: string) => {
      for (const p of points) add(p, { type, outlet: outlet ?? p.sourceName, text: p.text, alreadyLabelled: p.aiWording, quote: p.quote, quoteFrom: p.sourceName });
    };
    for (const claim of draft.takeaway ? [...draft.claims, draft.takeaway] : draft.claims) {
      add(claim, { type: "claim", text: claim.text, alreadyLabelled: claim.aiWording, quotes: claim.evidence.map((e) => ({ outlet: e.sourceName, quote: e.quote })) });
    }
    const described = reports.filter((r) => r.basis !== "headline");
    for (const report of described) {
      addText(report.synopsis, report.sourceName);
      addPoints(report.detailsEmphasized, "emphasized", report.sourceName);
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
      const isUnchecked = (key: Key) => items.has(key) && !verdicts.has(String(items.get(key)!.id));
      const unchecked = [...items.keys()].filter(isUnchecked).length;
      if (unchecked === items.size) throw new Error("No verdicts returned");
      const rejected = [...items.values()].filter((item) => verdicts.get(String(item.id))?.supported === false);
      const passed = (key: Key) => verdicts.get(String(items.get(key)?.id))?.supported !== false;

      const hadClaims = draft.claims.length > 0;
      const supported = draft.claims.filter(passed);
      // Readers see what failed, labelled as the AI's own wording, after what passed.
      for (const claim of draft.claims) if (!passed(claim)) claim.aiWording = [claim.text];
      draft.claims = [...supported, ...draft.claims.filter((claim) => !passed(claim))];
      // The takeaway is the headline finding, so it has to pass.
      if (draft.takeaway && !passed(draft.takeaway)) draft.takeaway = undefined;
      for (const report of described) {
        const failed = report.synopsis.split(/\n+/).flatMap(splitSentences).filter((sentence) => !passed(sentence));
        if (failed.length > 0) {
          const titles = (report.synopsisAiWording ?? []).filter((title) => !failed.some((sentence) => sentence.includes(title)));
          report.synopsisAiWording = [...failed, ...titles];
        }
        for (const point of report.detailsEmphasized) if (!passed(point)) point.aiWording = [point.text];
      }

      // Say so beside each one, not across the whole page.
      for (const claim of draft.claims) if (isUnchecked(claim)) claim.unchecked = true;
      if (draft.takeaway && isUnchecked(draft.takeaway)) draft.takeaway = undefined;
      for (const report of described) {
        if (report.synopsis.split(/\n+/).flatMap(splitSentences).some(isUnchecked)) report.synopsisUnchecked = true;
        for (const point of report.detailsEmphasized) if (isUnchecked(point)) point.unchecked = true;
      }
      const verified = unchecked === 0 && !(hadClaims && supported.length === 0);
      log.info({
        items: items.size, unchecked,
        rejected: rejected.map((item) => ({ type: item.type, text: item.text, reason: verdicts.get(String(item.id))?.reason })),
      }, "Verification complete");
      await this.pub(sessionId, "verifier", "completed",
        `Checked ${items.size - unchecked} statements and labelled ${rejected.length}`, 95, { verified });
      return { verified, failed: false };
    } catch (err) {
      log.warn({ err: (err as Error).message }, "Verifier failed");
      await this.pub(sessionId, "verifier", "failed", "Verification unavailable", 95);
      return { verified: false, failed: true };
    }
  }

  //
  // Public entry point - runs the full pipeline
  //

  async compareNews(
    topic: string,
    scrapedArticles: ScrapedArticle[],
    sessionId: string,
    { notLoaded = outletsNotLoaded(scrapedArticles), onProgress = () => {} }: CompareOptions = {},
  ): Promise<{ result: NewsComparisonResult; cost: number; complete: boolean }> {
    await this.pub(sessionId, "orchestrator", "started", `Multi-agent analysis for "${topic}"`, 0,
      { sessionId });

    // Agent 1: Topic Expansion (checkpointable - independent of articles) ---
    const expanderCheck = await getCheckpoint<TopicExpanderOutput>(topic, "expander");
    let expanded: TopicExpanderOutput;
    if (scrapedArticles.some((a) => a.title === topic)) {
      // The reader picked a real headline, so there is nothing to guess.
      expanded = { expandedTopic: topic, searchTerms: [topic], entities: [], originalTopic: topic };
      await this.pub(sessionId, "topicExpander", "completed", "Topic is a headline", 20);
    } else if (expanderCheck) {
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
    // Updated in place below, so whoever holds this list sees each article as it is read.
    const waiting: ComparisonProgress["articles"] = toRead.map(({ title, link, source }) => ({ title, link, source }));
    onProgress({ step: 1, articles: waiting });
    await this.pub(sessionId, "articleReader", "started", `Reading ${toRead.length} articles…`, 42);
    const read = await readArticles(toRead, ({ link, basis }) => {
      waiting[waiting.findIndex((a) => a.link === link)].basis = basis;
    });
    const passages = buildPassages(read);
    const withText = read.filter((a) => a.basis !== "headline").length;
    log.info({ matched: matchedOutput.matchedArticles.length, toRead: toRead.length, withText }, "Articles read");
    onProgress({ step: 2 });
    await this.pub(sessionId, "articleReader", "completed", `Read ${withText} of ${toRead.length} articles`, 50);

    // Agent 3: Source Analysis (PARALLEL) ---
    const bySource = groupBySource(read);
    const shared = findSharedArticles(read);
    // Runs alongside the steps below, so the grid adds little to the wait.
    const factsPromise = bySource.size >= 2 && withText > 0
      ? this.compareFacts(topic, scrapedArticles, read, passages, shared, sessionId)
      : null;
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
    let synthesisFailed = false;
    if (reports.length >= 2 && analysed.length >= 1) {
      const draft = await this.synthesize(topic, reports, passages, shared, sessionId).catch(async (err) => {
        // The grid can stand on its own.
        if (!(await factsPromise)?.length) throw err;
        synthesisFailed = true;
        return { claims: [] } as Draft;
      });
      onProgress({ step: 3 });
      check = await this.verify(draft, reports, passages, sessionId);
      synthesis = {
        claims: draft.claims,
        keyTakeaway: draft.takeaway?.text ?? "",
        ...(draft.takeaway?.aiWording && { takeawayAiWording: draft.takeaway.aiWording }),
        overallAnalysis: draft.claims.map((claim) => claim.text).join(" ")
          || "No comparison is shown, because none of the AI's statements passed their checks.",
      };
    } else {
      synthesis.overallAnalysis =
        reports.length === 0
          ? `No headlines matching "${topic}" were found in the last two days. Try a different search term.`
          : analysed.length === 0
            ? "Only headlines could be read for this topic, so there is no analysis. Follow the links to read the articles."
            : "Only one outlet's coverage could be found and analysed, so there is nothing to compare it with.";
      await this.pub(sessionId, "synthesizer", "skipped", "Not enough coverage to compare", 85);
    }

    const facts = await factsPromise;

    // Assemble final result ---
    const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
    const result: NewsComparisonResult = {
      topic,
      summary: reports.length === 0
        ? `No matching headlines found for "${topic}".`
        : `Found ${count(matchedOutput.matchedArticles.length, "related headline")} from ${count(bySource.size, "outlet")}, and read ${count(withText, "article")}.`,
      lastUpdated: new Date().toISOString(),
      synthesis,
      facts: facts ?? [],
      sharedArticles: shared,
      sourcesFound: reports,
      // An outlet that is in the result was covered by headlines we had kept.
      outletsNotLoaded: notLoaded.filter((name) => !reports.some((r) => r.sourceName === name)),
      analysisStatus: "complete",
      nothingToCompare: bySource.size === 0 ? "no_match" : bySource.size === 1 ? "one_outlet" : undefined,
      matchedHeadlines: [],
      // Without a comparison the verifier never ran, so don't claim a pass.
      verificationStatus: !check || check.failed ? "not_checked" : check.verified ? "verified" : "flagged",
      verificationIssues: [],
    };

    // Output guardrail: PII redaction + optional content safety check
    const contentCheck = createNimClassifier(this.cfg.nvidiaApiKey, this.cfg.guardrailModel);

    const safe = await applyOutputGuardrail(result as unknown as Record<string, unknown>, contentCheck);
    if (!safe) {
      result.verificationStatus = "flagged";
      result.verificationIssues.push("An automatic check raised a concern about this wording, so read it with care.");
      log.warn({ topic }, "Output guardrail flagged content");
    }

    // Only complete results are reused, so a partial one, or a story other outlets may still pick up, is tried again
    const complete = analysed.length > 0 && bySource.size > 1 && reports.length === bySource.size && !matchedOutput.degraded && !check?.failed && !synthesisFailed && (!facts || facts.length > 0) && !read.some((a) => a.deferred);

    const totalCost = this.nvidia.getTotalCost();
    log.info({ sources: reports.length, verified: check?.verified ?? null, cost: Number(totalCost.toFixed(5)) }, "Pipeline complete");

    await this.pub(sessionId, "orchestrator", "completed", "Analysis complete!", 100, {
      sourceCount: reports.length,
      verified: check?.verified ?? null,
      cost: totalCost,
      costBreakdown: this.nvidia.getCostBreakdown(),
      circuitState: this.getCircuitState(),
    });

    return { result, cost: totalCost, complete };
  }
}
