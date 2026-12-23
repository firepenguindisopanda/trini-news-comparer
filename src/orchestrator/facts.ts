/**
 * The grid: which outlet reported which fact.
 *
 * The AI proposes facts and looks for them in each outlet's articles. Code
 * decides what each box may say. An omission is the riskiest thing to get
 * wrong, so any doubt ends in "not_checked".
 */

import type { ReadArticle } from "../../server/services/articleReader.js";
import { matchHeadlines } from "../../server/services/headlineMatcher.js";
import type { EvidencePoint, Fact, FactCell, ScrapedArticle, SharedArticle } from "../types.js";
import { checkFindings, labelTitles, namesOutlet, type Passage } from "./evidence.js";

export const MAX_FACTS = 8;

/** A fact the AI proposed, with the quotes that hold up. */
export interface FoundFact {
  text: string;
  evidence: EvidencePoint[];
  aiWording?: string[];
}

/** One outlet's answer about one fact, as returned by the AI. */
export interface RawFactCheck {
  id?: unknown;
  passageId?: unknown;
  quote?: unknown;
  verdict?: unknown;
}

export type Verdict = { kind: "reported"; evidence: EvidencePoint } | { kind: "absent" } | { kind: "unsure" };

export function checkFacts(raw: unknown, passages: Passage[]): FoundFact[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.flatMap((fact: { text?: unknown; citations?: unknown }) => {
    const text = typeof fact?.text === "string" ? fact.text.trim() : "";
    // A fact goes beside every outlet, so it can't be about one of them.
    if (!text || seen.has(text) || namesOutlet(text) || !Array.isArray(fact.citations)) return [];
    const evidence = checkFindings(fact.citations.map((c) => ({ ...c, text })), passages);
    if (evidence.length === 0) return [];
    seen.add(text);
    return [{ text, evidence, ...labelTitles(text, passages) }];
  }).slice(0, MAX_FACTS);
}

/** Read the answer for one fact. "Reported" needs a real quote. */
export function readVerdict(raw: RawFactCheck | undefined, text: string, own: Passage[]): Verdict {
  if (raw?.verdict === "absent") return { kind: "absent" };
  const [evidence] = raw?.verdict === "reported" ? checkFindings([{ ...raw, text }], own) : [];
  return evidence ? { kind: "reported", evidence } : { kind: "unsure" };
}

/**
 * Turn verdicts, one per outlet, into the boxes of one row.
 *
 * `headlines` is everything collected, including articles that weren't read.
 */
export function decideCells(
  fact: FoundFact,
  verdicts: Map<string, Verdict>,
  articles: ReadArticle[],
  headlines: ScrapedArticle[] = [],
): FactCell[] {
  const unread = headlines.filter((h) => !articles.some((a) => a.link === h.link));
  // Outlets with another headline that may well report this.
  const mayReportElsewhere = new Set(matchHeadlines(fact.text, unread).map((h) => h.source));
  const verdictOf = (outlet: string): Verdict => verdicts.get(outlet) ?? { kind: "unsure" };
  const dates = new Map(articles.map((a) => [a.link, Date.parse(a.pubDate)]));
  const outlets = [...new Set(articles.map((a) => a.source))];

  const reportDates = outlets.flatMap((outlet) => {
    const verdict = verdictOf(outlet);
    return verdict.kind === "reported" ? [dates.get(verdict.evidence.articleUrl) ?? NaN] : [];
  });
  const firstReport = Math.min(...reportDates.filter((d) => !isNaN(d)));
  const everyReportDated = reportDates.every((d) => !isNaN(d));

  return outlets.map((outlet): FactCell => {
    const verdict = verdictOf(outlet);
    if (verdict.kind === "reported") return { outlet, state: "reported", evidence: verdict.evidence };

    const own = articles.filter((a) => a.source === outlet);
    if (own.every((a) => a.basis === "headline")) return { outlet, state: "headline_only" };

    const readInFull = own.every((a) => a.basis === "article");
    // The first pass quoted this outlet, so "absent" contradicts it.
    const disputed = fact.evidence.some((e) => e.sourceName === outlet);
    if (verdict.kind !== "absent" || disputed || !readInFull || mayReportElsewhere.has(outlet)) return { outlet, state: "not_checked" };

    // An unknown date gives NaN, which fails both comparisons.
    const latest = Math.max(...own.map((a) => Date.parse(a.pubDate)));
    if (latest >= firstReport && firstReport !== Infinity) return { outlet, state: "not_in_article" };
    if (latest < firstReport && firstReport !== Infinity && everyReportDated) return { outlet, state: "published_before" };
    return { outlet, state: "not_checked" };
  });
}

/** Keep facts somebody reported, with those from the most separate newsrooms first. */
export function rankFacts(facts: Fact[], shared: SharedArticle[][]): Fact[] {
  const separateReports = (fact: Fact) =>
    new Set(fact.cells.flatMap(({ evidence }) => {
      if (!evidence) return [];
      const group = shared.findIndex((articles) => articles.some((a) => a.link === evidence.articleUrl));
      return [group === -1 ? evidence.sourceName : `shared ${group}`];
    })).size;
  return facts
    .filter((fact) => fact.cells.some((cell) => cell.state === "reported"))
    .sort((a, b) => separateReports(b) - separateReports(a));
}

const RUN_WORDS = 6;
const MIN_RUNS = 30;
const SHARED_SHARE = 0.6;

/** Every run of six words in the article, ignoring case and punctuation. */
function wordRuns(article: ReadArticle): Set<string> {
  const words = article.paragraphs.join(" ").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.slice(RUN_WORDS - 1).map((_, i) => words.slice(i, i + RUN_WORDS).join(" ")));
}

/** Groups of articles from different outlets that are mostly the same text. */
export function findSharedArticles(articles: ReadArticle[]): SharedArticle[][] {
  const full = articles.filter((a) => a.basis === "article").map((article) => ({ article, runs: wordRuns(article) }));
  const groups: ReadArticle[][] = [];
  full.forEach(({ article, runs }, i) => {
    for (const other of full.slice(0, i)) {
      const shorter = Math.min(runs.size, other.runs.size);
      if (other.article.source === article.source || shorter < MIN_RUNS) continue;
      const common = [...runs].filter((run) => other.runs.has(run)).length;
      if (common / shorter < SHARED_SHARE) continue;

      const mine = groups.find((g) => g.includes(article));
      const theirs = groups.find((g) => g.includes(other.article));
      if (mine && theirs && mine !== theirs) {
        mine.push(...theirs);
        groups.splice(groups.indexOf(theirs), 1);
      } else if (!mine && !theirs) groups.push([other.article, article]);
      else if (!mine) theirs!.push(article);
      else if (!theirs) mine.push(other.article);
    }
  });
  return groups.map((group) => group.map(({ source, link }) => ({ outlet: source, link })));
}
