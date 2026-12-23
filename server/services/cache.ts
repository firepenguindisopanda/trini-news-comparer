/**
 * Upstash Redis Cache Service
 *
 * Provides read-through / write-through caching for:
 *   - Scraped articles (short TTL: 5 min)
 *   - LLM comparison results (long TTL: 24 h)
 *
 * Every method is safe to call even when Redis is unavailable -
 * it gracefully falls through to the live code path.
 */

import { Redis } from "@upstash/redis";
import { childLogger } from "./logger.js";
import { redisCredentials } from "./redisConfig.js";
import type { ScrapedArticle } from "../../src/types.js";

const log = childLogger({ module: "cache" });

//
// Singleton client
//

let client: Redis | null = null;

/** The shared Redis client, or null when Redis is not configured. */
export function getClient(): Redis | null {
  if (client) return client;

  const credentials = redisCredentials();
  if (!credentials) {
    log.warn("UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN not set - caching disabled");
    return null;
  }

  try {
    client = new Redis(credentials);
    log.info("Upstash Redis client initialised");
    return client;
  } catch (err) {
    log.error({ err }, "Failed to initialise Redis client");
    return null;
  }
}

//
// TTL constants (in seconds)
//

export const TTL = {
  /** Scraped articles – 5 minutes */
  SCRAPED_ARTICLES: 300,
  /** Aggregated "all articles" – 4 minutes (shorter so trending list stays fresh) */
  ALL_ARTICLES: 240,
  /** Per‑source scrape result – 5 minutes */
  SOURCE_SCRAPE: 300,
  /** LLM comparison result – 24 hours */
  COMPARISON: 86_400,
  /** Trending topic list – 1 hour */
  TRENDING: 3_600,
} as const;

//
// Generic helpers
//

export async function cacheGet<T>(key: string): Promise<T | null> {
  const r = getClient();
  if (!r) return null;

  try {
    const raw = await r.get<T>(key);
    // Upstash Redis client handles JSON deserialization automatically.
    // If raw is null/undefined, the key does not exist.
    if (raw === null || raw === undefined) return null;
    return raw;
  } catch (err) {
    log.warn({ err, key }, "Cache GET error");
    return null;
  }
}

export async function cacheSet(
  key: string,
  value: unknown,
  ttlSeconds: number,
): Promise<void> {
  const r = getClient();
  if (!r) return;

  try {
    // Upstash Redis client handles JSON serialization automatically.
    // Pass the value directly, not JSON.stringify'd.
    await r.setex(key, ttlSeconds, value);
  } catch (err) {
    log.warn({ err, key }, "Cache SET error");
  }
}

async function cacheDel(key: string): Promise<void> {
  const r = getClient();
  if (!r) return;

  try {
    await r.del(key);
  } catch (err) {
    log.warn({ err, key }, "Cache DEL error");
  }
}

//
// Health check
//

export async function cacheHealth(): Promise<{
  ok: boolean;
  latencyMs: number;
  message: string;
}> {
  const start = Date.now();
  const r = getClient();
  if (!r) {
    return { ok: false, latencyMs: Date.now() - start, message: "Not configured" };
  }

  try {
    await r.ping();
    return { ok: true, latencyMs: Date.now() - start, message: "Connected" };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: (err as Error).message,
    };
  }
}

//
// Scraped-article cache keys
//

function articlesKey(source?: string): string {
  const base = "scrape:articles";
  // v2 records when the check ran.
  return source ? `${base}:${sourceSlug(source)}` : `${base}:all:v2`;
}

function sourceSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

/** Cache-fetch scraped articles for one source (or aggregated). */
export async function getCachedArticles(
  source?: string,
): Promise<unknown | null> {
  return cacheGet<unknown>(articlesKey(source));
}

/** Store scraped articles in cache. */
export async function setCachedArticles(
  data: unknown,
  source?: string,
  ttl = TTL.SOURCE_SCRAPE,
): Promise<void> {
  return cacheSet(articlesKey(source), data, ttl);
}

/** One check of every source. */
export interface NewsSnapshot {
  articles: ScrapedArticle[];
  /** ISO date. */
  checkedAt: string;
}

export async function getCachedAllArticles(): Promise<NewsSnapshot | null> {
  return cacheGet<NewsSnapshot>(articlesKey());
}

/** Store aggregated all‑source articles. */
export async function setCachedAllArticles(
  data: NewsSnapshot,
  ttl = TTL.ALL_ARTICLES,
): Promise<void> {
  return cacheSet(articlesKey(), data, ttl);
}

/** Invalidate scraped-article caches (e.g. after a manual refresh). */
export async function invalidateArticleCaches(): Promise<void> {
  // We can't list keys in Upstash Redis REST, so we delete the known keys.
  await cacheDel(articlesKey());
  // We can't enumerate per-source keys easily, so rely on TTL expiry.
}

//
// Finished comparisons by topic
//

/**
 * Points to the comparison's own record and holds no copy of the result, so
 * deleting that record leaves nothing behind.
 */
interface ComparisonPointer {
  id: string;
  finishedAt: number;
}

function comparisonKey(topicHash: string): string {
  // Bump the version when the result shape or its checks change.
  return `compare:id:v8:${topicHash}`;
}

export const normaliseTopic = (topic: string): string => topic.toLowerCase().replace(/\s+/g, " ").trim();

/** Simple hash for topic normalisation (not crypto-secure, just for keys). */
export function hashTopic(topic: string): string {
  const normalized = normaliseTopic(topic);
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    const char = normalized.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0; // Convert to 32-bit int
  }
  return Math.abs(hash).toString(36);
}

/** The ID of a recent comparison of this topic, if one finished within `maxAgeMs`. */
export async function getRecentComparisonId(topic: string, maxAgeMs: number): Promise<string | null> {
  const pointer = await cacheGet<ComparisonPointer>(comparisonKey(hashTopic(topic)));
  return pointer && Date.now() - pointer.finishedAt < maxAgeMs ? pointer.id : null;
}

export async function setRecentComparisonId(topic: string, id: string): Promise<void> {
  const pointer: ComparisonPointer = { id, finishedAt: Date.now() };
  return cacheSet(comparisonKey(hashTopic(topic)), pointer, TTL.COMPARISON);
}

//
// Brief cache keys
//

const BRIEF_KEY = "brief:daily:latest";

/** Cache-fetch the daily brief. */
export async function getCachedBrief<T = unknown>(): Promise<T | null> {
  return cacheGet<T>(BRIEF_KEY);
}

/** Store the daily brief in cache (24h TTL). */
export async function setCachedBrief(
  data: unknown,
): Promise<void> {
  return cacheSet(BRIEF_KEY, data, TTL.COMPARISON);
}

//
// Financial brief cache keys
//

const FINANCIAL_BRIEF_KEY = "brief:financial:latest";

/** Cache-fetch the financial brief. */
export async function getCachedFinancialBrief<T = unknown>(): Promise<T | null> {
  return cacheGet<T>(FINANCIAL_BRIEF_KEY);
}

/** Store the financial brief in cache (24h TTL). */
export async function setCachedFinancialBrief(data: unknown): Promise<void> {
  return cacheSet(FINANCIAL_BRIEF_KEY, data, TTL.COMPARISON);
}

//
// Per-agent checkpoint keys
//

function checkpointKey(topicHash: string, stageName: string): string {
  return `cmp:v6:${topicHash}:stage:${stageName}`;
}

/** Compute a quick content hash for the article set (for invalidation). */
function articleSetHash(articles: Array<{ link: string }>): string {
  let h = 0;
  for (const a of articles) {
    for (let i = 0; i < a.link.length; i++) {
      h = (h << 5) - h + a.link.charCodeAt(i);
      h |= 0;
    }
  }
  return Math.abs(h).toString(36);
}

/** Cache-fetch a per-agent checkpoint. */
export async function getCheckpoint<T = unknown>(
  topic: string,
  stageName: string,
): Promise<{ data: T; articleSetHash?: string } | null> {
  const key = checkpointKey(hashTopic(topic), stageName);
  const raw = await cacheGet<{ data: T; cachedAt: string; articleSetHash?: string }>(key);
  if (!raw) return null;
  return { data: raw.data, articleSetHash: raw.articleSetHash };
}

/** Store a per-agent checkpoint (24h TTL). */
export async function setCheckpoint(
  topic: string,
  stageName: string,
  data: unknown,
  articles: Array<{ link: string }> = [],
): Promise<void> {
  const key = checkpointKey(hashTopic(topic), stageName);
  const payload = {
    data,
    cachedAt: new Date().toISOString(),
    articleSetHash: articles.length > 0 ? articleSetHash(articles) : undefined,
  };
  return cacheSet(key, payload, TTL.COMPARISON);
}

/** Remove a checkpoint (for invalidation). */
export async function removeCheckpoint(
  topic: string,
  stageName: string,
): Promise<void> {
  const key = checkpointKey(hashTopic(topic), stageName);
  return cacheDel(key);
}

//
// Rate-limit helpers
//

export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; remaining: number; resetIn: number }> {
  const r = getClient();
  if (!r) {
    // No Redis - allow (but log a warning every 100 calls)
    return { allowed: true, remaining: 1, resetIn: 0 };
  }

  try {
    const multi = r.multi();
    multi.incr(key);
    multi.ttl(key);
    const [countRaw, ttlRaw] = (await multi.exec()) as [number, number];

    const count = countRaw ?? 0;

    // First increment - set expiry
    if (count === 1) {
      await r.expire(key, windowSeconds);
      return { allowed: true, remaining: maxRequests - 1, resetIn: windowSeconds };
    }

    const ttl = ttlRaw > 0 ? ttlRaw : windowSeconds;
    return {
      allowed: count <= maxRequests,
      remaining: Math.max(0, maxRequests - count),
      resetIn: ttl,
    };
  } catch (err) {
    log.warn({ err, key }, "Rate-limit error");
    return { allowed: true, remaining: 1, resetIn: 0 };
  }
}
