/**
 * Evidence: numbered passages the AI may cite, and the code that checks it did.
 *
 * A finding survives only if its passage exists and its quote is really in it.
 */

import type { ReadArticle } from "../../server/services/articleReader.js";
import type { ComparisonClaim, EvidencePoint } from "../types.js";

const MAX_ARTICLE_CHARS = 4_000;
const MIN_QUOTE_WORDS = 3;
const MAX_QUOTE_WORDS = 25;

export interface Passage {
  id: string;
  kind: "headline" | "text";
  source: string;
  articleTitle: string;
  articleUrl: string;
  /** When the article was published, or "" if unknown. */
  published: string;
  text: string;
}

/** What the AI is asked to return for each finding. */
export interface RawFinding {
  text?: unknown;
  passageId?: unknown;
  quote?: unknown;
}

/** Number each headline and paragraph: E1, E2, ... */
export function buildPassages(articles: ReadArticle[]): Passage[] {
  const passages: Passage[] = [];
  const add = (article: ReadArticle, kind: Passage["kind"], text: string) =>
    passages.push({
      id: `E${passages.length + 1}`, kind, text,
      source: article.source, articleTitle: article.title, articleUrl: article.link, published: article.pubDate,
    });

  for (const article of articles) {
    add(article, "headline", article.title);
    let used = 0;
    for (const paragraph of article.paragraphs) {
      if (used + paragraph.length > MAX_ARTICLE_CHARS) break;
      used += paragraph.length;
      add(article, "text", paragraph);
    }
  }
  return passages;
}

/**
 * Passages an outlet could fairly be said to have left out: text from other
 * outlets, published no later than this outlet's own latest article.
 */
export function omissionCandidates(passages: Passage[], source: string): Passage[] {
  const latest = Math.max(...passages.filter((p) => p.source === source).map((p) => Date.parse(p.published)));
  // An unknown date gives NaN, which fails the comparison, so nothing is claimed.
  return passages.filter((p) => p.source !== source && p.kind === "text" && Date.parse(p.published) <= latest);
}

/** Passages as sent to the AI, without URLs it has no use for. */
export function forPrompt(passages: Passage[]) {
  return passages.map(({ id, kind, source, text }) => ({ id, kind, source, text }));
}

/** Ignore case and typographic quotes and dashes. Keeps length, so positions still line up. */
function normalise(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[A-Z]/g, (c) => c.toLowerCase());
}

/** The quote as it appears in the passage, shortened if long, or null if it isn't there. */
export function findQuote(quote: string, passage: string): string | null {
  const wanted = normalise(quote).replace(/\s+/g, " ").replace(/^["'.\s]+|["'.,\s]+$/g, "");
  if (wanted.split(" ").length < MIN_QUOTE_WORDS) return null;
  const start = normalise(passage).indexOf(wanted);
  if (start === -1) return null;
  const words = passage.slice(start, start + wanted.length).split(" ");
  return words.length > MAX_QUOTE_WORDS ? `${words.slice(0, MAX_QUOTE_WORDS).join(" ")}…` : words.join(" ");
}

/** Keep the findings whose citation checks out against the allowed passages. */
export function checkFindings(raw: unknown, allowed: Passage[]): EvidencePoint[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map(allowed.map((p) => [p.id, p]));
  return raw.flatMap((finding: RawFinding) => {
    const passage = byId.get(String(finding?.passageId));
    if (!passage || typeof finding.text !== "string" || typeof finding.quote !== "string") return [];
    const quote = findQuote(finding.quote, passage.text);
    if (!finding.text.trim() || !quote) return [];
    return [{
      text: finding.text.trim(), quote,
      sourceName: passage.source, articleUrl: passage.articleUrl, articleTitle: passage.articleTitle,
    }];
  });
}

const OUTLET_NAMES: Record<string, RegExp> = {
  "Trinidad Express": /\bExpress\b/,
  "Trinidad Guardian": /\bGuardian\b/,
  "CNC3 News": /\bCNC3\b/,
  "TTT News": /\bTTT\b/,
  "Wired868": /\bWired868\b/,
  "Newsday": /\bNewsday\b/,
};
/** Wording that speaks for a group of outlets without naming them. */
const GROUP = /\b(?:all|both|every|each|other|two|three|four|five|six|the|most|several)\s+(?:of the\s+)?(?:\w+\s+)?(?:outlets?|newsrooms?|sources|publications)\b/i;

export interface RawClaim {
  text?: unknown;
  citations?: unknown;
}

/**
 * Keep claims that name their outlets and quote every one of them. Models
 * readily write "all outlets agree" when one of them never said it.
 */
export function checkClaims(raw: unknown, passages: Passage[]): ComparisonClaim[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((claim: RawClaim) => {
    const text = typeof claim?.text === "string" ? claim.text.trim() : "";
    if (!text || GROUP.test(text) || !Array.isArray(claim.citations)) return [];
    const evidence = checkFindings(claim.citations.map((citation) => ({ ...citation, text })), passages);
    const quoted = new Set(evidence.map((e) => e.sourceName));
    const named = Object.keys(OUTLET_NAMES).filter((outlet) => OUTLET_NAMES[outlet].test(text));
    return named.length > 0 && named.every((outlet) => quoted.has(outlet)) ? [{ text, evidence }] : [];
  });
}

/** Split into sentences, without breaking after titles such as "Mr." */
export function splitSentences(paragraph: string): string[] {
  return paragraph.split(/(?<=[.!?]["'\u201D\u2019]?)(?<!\b(?:Mr|Mrs|Ms|Dr|St|Sgt|Insp|Supt|Cpl|PC|No|vs)\.)\s+(?=["'\u201C\u2018]?[A-Z])/)
    .map((sentence) => sentence.trim()).filter(Boolean);
}

/** Rebuild text from the sentences that pass, keeping its paragraphs. */
export function filterSentences(text: string, keep: (sentence: string) => boolean): string {
  return text.split(/\n+/)
    .map((paragraph) => splitSentences(paragraph).filter(keep).join(" "))
    .filter(Boolean).join("\n\n");
}
