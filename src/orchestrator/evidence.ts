/**
 * Evidence: numbered passages the AI may cite, and the code that checks it did.
 *
 * A finding survives only if its passage exists and its quote is really in it.
 */

import type { ReadArticle } from "../../server/services/articleReader.js";
import type { ComparisonClaim, EvidencePoint } from "../types.js";
import { findUnsupportedTitles } from "./titles.js";

const MAX_ARTICLE_CHARS = 4_000;
const MAX_PASSAGE_CHARS = 800;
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

/** Some feeds put a whole article in one paragraph, so break long ones between sentences. */
function splitLong(paragraph: string): string[] {
  if (paragraph.length <= MAX_PASSAGE_CHARS) return [paragraph];
  const parts: string[] = [];
  for (const sentence of splitSentences(paragraph)) {
    const last = parts.at(-1);
    if (last && last.length + sentence.length < MAX_PASSAGE_CHARS) parts[parts.length - 1] = `${last} ${sentence}`;
    else parts.push(sentence);
  }
  return parts;
}

/** Number each headline and paragraph: E1, E2, ... Long articles are cut off at `maxChars`. */
export function buildPassages(articles: ReadArticle[], maxChars = MAX_ARTICLE_CHARS): Passage[] {
  const passages: Passage[] = [];
  const add = (article: ReadArticle, kind: Passage["kind"], text: string) =>
    passages.push({
      id: `E${passages.length + 1}`, kind, text,
      source: article.source, articleTitle: article.title, articleUrl: article.link, published: article.pubDate,
    });

  for (const article of articles) {
    add(article, "headline", article.title);
    let used = 0;
    for (const paragraph of article.paragraphs.flatMap(splitLong)) {
      if (used + paragraph.length > maxChars) break;
      used += paragraph.length;
      add(article, "text", paragraph);
    }
  }
  return passages;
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
    if (!finding.text.trim() || !quote || claimsAbsence(finding.text)) return [];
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
  "TV6 News": /\bTV6\b/,
  "Wired868": /\bWired868\b/,
  "Newsday": /\bNewsday\b/,
};
export const namesOutlet = (text: string): boolean => Object.values(OUTLET_NAMES).some((name) => name.test(text));

/** Wording that speaks for a group of outlets without naming them. */
const GROUP = /\b(?:all|both|every|each|other|two|three|four|five|six|the|most|several)\s+(?:of the\s+)?(?:\w+\s+)?(?:outlets?|newsrooms?|sources|publications)\b/i;

const OUTLET = String.raw`(?:Express|Guardian|CNC3|TTT|TV6|Wired868|Newsday|outlet|newspaper|broadcaster)(?: News)?(?:['\u2019]s)?(?: (?:articles?|reports?|coverage|story))?`;
/**
 * Says an outlet left something out. We only read a few of its articles, so we
 * can't know that. Must be about the outlet: "the Guardian reports police did
 * not respond" is fine.
 */
const ABSENCE = new RegExp([
  String.raw`\b${OUTLET}(?: (?:both|also|still|simply))? (?:${[
    String.raw`(?:do|does|did|has|have|had|is|are|was|were)(?:n['\u2019]t| not)\b`,
    String.raw`(?:makes?|made|gives?|gave|offers?|offered|contains?|contained|carr(?:y|ies|ied)|has|have) no\b`,
    String.raw`\w+ nothing (?:about|on|of)\b`,
    String.raw`(?:reports?|reported|mentions?|mentioned|covers?|covered|focus(?:es|ed)?(?: on)?|gives?|gave|provides?|provided|offers?|offered|has|had|carr(?:y|ies|ied)|publish(?:es|ed)?|contains?|contained|includes?|included) (?:only|solely|just|merely)\b`,
    String.raw`(?:only|never|alone|omits?|omitted|ignores?|ignored|excludes?|excluded|lacks?|lacked)\b`,
    String.raw`(?:leaves?|left) out\b`,
    String.raw`fail(?:s|ed)? to\b`,
  ].join("|")})`,
  String.raw`\b(?:only|unlike|neither)(?: the)?(?: Trinidad)? ${OUTLET}`,
  String.raw`\b(?:absent|missing|omitted|not (?:mentioned|reported|covered|included|found|present|featured|seen)) (?:from|by|in)(?: the)?(?: Trinidad)? ${OUTLET}`,
  String.raw`\b${OUTLET} [^,;]*\b(?:solely|exclusively)\b`,
  String.raw`\bwithout (?:mentioning|reporting|noting|quoting|naming|citing)\b`,
].join("|"), "i");

export const claimsAbsence = (text: string): boolean => ABSENCE.test(text);

const CONTRAST = String.raw`(?:while|whereas|but|though|although)`;

/**
 * Cut the clause that says an outlet left something out and keep the reported
 * fact, or return null if nothing safe is left. Dropping the whole claim could
 * lose something as important as a denial.
 */
export function withoutAbsence(text: string): string | null {
  if (!claimsAbsence(text)) return text;
  const leading = text.match(new RegExp(`^${CONTRAST}\\s.+?,\\s+(?=(?:the\\s+)?(?:Trinidad\\s+)?${OUTLET})(.+)$`, "i"));
  const kept = leading ? leading[1] : text.split(new RegExp(`[,;]?\\s+${CONTRAST}\\s+`, "i"))[0];
  if (kept === text || claimsAbsence(kept)) return null;
  return kept[0].toUpperCase() + kept.slice(1).replace(/[.,;\s]+$/, "") + ".";
}

/** "TTT names X, while the Guardian names X" is not a difference. */
function saysTheSameTwice(text: string): boolean {
  const sides = text.split(/,?\s+(?:while|whereas)\s+/i).map((side) =>
    normalise(side).replace(new RegExp(`(?:the )?(?:trinidad )?${OUTLET}`, "gi"), "").replace(/grammes/g, "grams").replace(/[^a-z0-9 ]/g, "").trim());
  return sides.length === 2 && sides[0] === sides[1];
}

/** Job titles in the text that the passages don't back up, if there are any. */
export function labelTitles(text: string, passages: Passage[]): { aiWording?: string[] } {
  const aiWording = findUnsupportedTitles(text, passages);
  return aiWording.length > 0 ? { aiWording } : {};
}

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
    const text = withoutAbsence(typeof claim?.text === "string" ? claim.text.trim() : "");
    if (!text || GROUP.test(text) || saysTheSameTwice(text) || !Array.isArray(claim.citations)) return [];
    const named = Object.keys(OUTLET_NAMES).filter((outlet) => OUTLET_NAMES[outlet].test(text));
    const evidence = checkFindings(claim.citations.map((citation) => ({ ...citation, text })), passages)
      .filter((e) => named.includes(e.sourceName));
    const quoted = new Set(evidence.map((e) => e.sourceName));
    return named.length > 0 && named.every((outlet) => quoted.has(outlet)) ? [{ text, evidence, ...labelTitles(text, passages) }] : [];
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
