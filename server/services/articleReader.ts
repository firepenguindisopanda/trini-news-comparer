/**
 * Gets the text of matched articles for analysis.
 *
 * Text is used for analysis only. Do not return it from the API: the app shows
 * short quotes with links, never whole articles.
 */

import * as cheerio from "cheerio";
import type { ScrapedArticle, TextBasis } from "../../src/types.js";
import { cacheGet, cacheSet } from "./cache.js";
import { groupBySource } from "./headlineMatcher.js";
import { KeptEntries } from "./keepForDays.js";
import { childLogger } from "./logger.js";
import { checkRobots, USER_AGENT, waitTurn } from "./politeness.js";

const log = childLogger({ module: "article-reader" });

type Policy =
  | { mode: "page"; host: string; paragraphs: string }
  | { mode: "feed" }
  | { mode: "headline" };

/** How each outlet's text may be used. Reviewed 2026-12-23; see docs/SOURCES.md. */
const POLICIES: Record<string, Policy> = {
  "Trinidad Express": { mode: "headline" },
  "Trinidad Guardian": { mode: "page", host: "guardian.co.tt", paragraphs: ".bodytext" },
  "CNC3 News": { mode: "feed" },
  "TTT News": { mode: "page", host: "ttt.live", paragraphs: ".entry-content p" },
  "TV6 News": { mode: "headline" },
  "Wired868": { mode: "feed" },
  "Newsday": { mode: "headline" },
};

const MAX_BYTES = 3_000_000;
const TEXT_TTL_SECONDS = 86_400;

export interface StoredText {
  paragraphs: string[];
  basis: Exclude<TextBasis, "headline">;
  publishedAt?: string;
}

export interface ReadArticle extends ScrapedArticle {
  paragraphs: string[];
  basis: TextBasis;
  /** The page could be read later, but its site's request gap left no time now. */
  deferred?: boolean;
}

/** No free request slot before the deadline. */
class NoSlotError extends Error {}

// Redis when configured, with a small in-process copy so it also works without.
const memory = new Map<string, unknown>();
async function save(key: string, value: unknown): Promise<void> {
  if (memory.size >= 300) memory.delete(memory.keys().next().value!);
  memory.set(key, value);
  await cacheSet(key, value, TEXT_TTL_SECONDS);
}
async function load<T>(key: string): Promise<T | null> {
  return (await cacheGet<T>(key)) ?? (memory.get(key) as T | undefined) ?? null;
}

// As long as the headlines, since a feed drops the text along with the story.
const feedTexts = new KeptEntries<StoredText>("text:feed:v2");
const pageKey = (link: string) => `text:page:v2:${link}`;

export function cleanText(text: string): string {
  return text.replace(/\u00AD/g, "").replace(/\s+/g, " ").trim();
}

export function htmlToParagraphs(html: string, selector: string): string[] {
  const $ = cheerio.load(html);
  $("script, style, figure, aside").remove();
  return $(selector).map((_, el) => cleanText($(el).text())).get()
    // Short lines can still matter ("He denied it all."), so only drop what no quote could use.
    .filter((p) => p.split(" ").length >= 3);
}

/** Keep text a site publishes in its own RSS feed, so its pages needn't be fetched. */
export async function saveFeedTexts(texts: Record<string, StoredText>): Promise<void> {
  await feedTexts.keep(texts);
}

function findPublishedAt(html: string): string | undefined {
  const $ = cheerio.load(html);
  const value =
    $('meta[property="article:published_time"]').attr("content") ||
    $('meta[property="article:modified_time"]').attr("content");
  const date = value ? new Date(value) : null;
  return date && !isNaN(date.getTime()) ? date.toISOString() : undefined;
}

const onHost = (url: string, host: string) => {
  const { protocol, hostname } = new URL(url);
  return /^https?:$/.test(protocol) && (hostname === host || hostname.endsWith(`.${host}`));
};

async function readPage(
  link: string,
  policy: Extract<Policy, { mode: "page" }>,
  deadline: number,
): Promise<StoredText | null> {
  const stored = await load<StoredText>(pageKey(link));
  if (stored) return stored;
  if (!onHost(link, policy.host)) return null;

  const { allowed, delayMs } = await checkRobots(link);
  if (!allowed) return null;
  if (!(await waitTurn(new URL(link).hostname, delayMs, deadline))) throw new NoSlotError("No request slot in time");

  const response = await fetch(link, {
    headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok || !onHost(response.url, policy.host)) return null;
  const html = await response.text();
  if (html.length > MAX_BYTES) return null;

  const paragraphs = htmlToParagraphs(html, policy.paragraphs);
  if (paragraphs.length === 0) return null;
  const text: StoredText = { paragraphs, basis: "article", publishedAt: findPublishedAt(html) };
  await save(pageKey(link), text);
  return text;
}

/** Read matched articles, one at a time per outlet and all outlets at once. */
export async function readArticles(
  articles: ScrapedArticle[],
  onRead: (article: ReadArticle) => void = () => {},
  budgetMs = 35_000,
): Promise<ReadArticle[]> {
  const deadline = Date.now() + budgetMs;
  const perSource = [...groupBySource(articles).values()].map(async (group) => {
    const read: ReadArticle[] = [];
    for (const article of group) {
      const result = await readArticle(article, deadline);
      read.push(result);
      onRead(result);
    }
    return read;
  });
  return (await Promise.all(perSource)).flat();
}

/** Read one article as far as its outlet allows. Falls back to the headline. */
export async function readArticle(article: ScrapedArticle, deadline: number): Promise<ReadArticle> {
  const policy = POLICIES[article.source] ?? { mode: "headline" };
  let text: StoredText | null = null;
  let deferred = false;
  try {
    if (policy.mode === "page") {
      text = await readPage(article.link, policy, deadline).catch((err) => {
        deferred = err instanceof NoSlotError;
        log.warn({ err: (err as Error).message, link: article.link }, "Could not read page");
        return null;
      });
    }
    if (!text && policy.mode !== "headline") {
      text = await feedTexts.get(article.link);
    }
  } catch (err) {
    log.warn({ err: (err as Error).message, link: article.link }, "Could not load stored text");
  }
  return {
    title: article.title,
    link: article.link,
    source: article.source,
    pubDate: article.pubDate || text?.publishedAt || "",
    paragraphs: text?.paragraphs ?? [],
    basis: text?.basis ?? "headline",
    deferred,
  };
}
