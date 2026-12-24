/**
 * Redis-backed rate‑limiting middleware using @upstash/ratelimit.
 *
 * Uses sliding window algorithm for smooth rate enforcement.
 * Counts in memory when Redis is unavailable.
 *
 * Usage:
 *   app.get("/api/news/latest", rateLimiter({ max: 30, windowSec: 60 }), handler);
 */

import { isIP, isIPv6 } from "node:net";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { Request, Response, NextFunction } from "express";

import { childLogger } from "../services/logger.js";
import { redisCredentials } from "../services/redisConfig.js";

const log = childLogger({ module: "rateLimiter" });

export interface RateLimiterOptions {
  /** Maximum requests in the window (default: 30). */
  max?: number;
  /** Window size in seconds (default: 60). */
  windowSec?: number;
  /** Optional key prefix (default: "default"). */
  prefix?: string;
}

// ---------------------------------------------------------------------------
// Redis client factory (matches cache.ts convention)
// ---------------------------------------------------------------------------

function createRedis(): Redis | null {
  const credentials = redisCredentials();
  if (!credentials) {
    log.warn("UPSTASH_REDIS_REST_URL/TOKEN not set - rate limits are counted in memory");
    return null;
  }
  try {
    return new Redis(credentials);
  } catch (err) {
    log.error({ err }, "Failed to initialise Redis for rate limiter");
    return null;
  }
}

// ---------------------------------------------------------------------------
// Module‑level Ratelimit instance cache (create once per config)
// ---------------------------------------------------------------------------

const limiters = new Map<string, Ratelimit | null>();

function getLimiter(
  prefix: string,
  max: number,
  windowSec: number,
): Ratelimit | null {
  const key = `${prefix}:${max}:${windowSec}`;
  let limiter = limiters.get(key);
  if (limiter !== undefined) return limiter;

  const redis = createRedis();
  if (!redis) {
    limiters.set(key, null);
    return null;
  }

  limiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(max, `${windowSec} s`),
    prefix: `rate:${prefix}`,
    analytics: true,
    // Then the request is counted in memory instead
    timeout: 1000,
  });

  limiters.set(key, limiter);
  return limiter;
}

// ---------------------------------------------------------------------------
// Who is asking
// ---------------------------------------------------------------------------

/**
 * The visitor's address, from the header named in CLIENT_IP_HEADER. Only name
 * one the host overwrites: visitors can write anything in X-Forwarded-For.
 * Otherwise it's the connection's address, which behind a proxy means everyone
 * shares one limit. That is strict, but can't be dodged.
 */
export function clientAddress(req: Request): string {
  const header = process.env.CLIENT_IP_HEADER?.trim();
  const given = header ? req.get(header)?.trim() : undefined;
  const ip = given && isIP(given) ? given : req.socket.remoteAddress ?? "unknown";
  return isIPv6(ip) ? network(ip) : ip;
}

/** One home or phone has a whole /64 of IPv6 addresses, so count them together. */
function network(ip: string): string {
  if (ip.includes(".")) return ip.slice(ip.lastIndexOf(":") + 1);
  const [start, rest] = ip.toLowerCase().split("::");
  const parts = start.split(":");
  while (rest !== undefined && parts.length < 4) parts.push("0");
  return `${parts.slice(0, 4).map((part) => part.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

// ---------------------------------------------------------------------------
// Counting in memory, for when Redis can't
// ---------------------------------------------------------------------------

interface Outcome {
  success: boolean;
  limit: number;
  remaining: number;
  /** When the window ends, in milliseconds. */
  reset: number;
}

const MAX_KEPT = 10_000;
const windows = new Map<string, { count: number; reset: number }>();

function countInMemory(key: string, max: number, windowSec: number): Outcome {
  const now = Date.now();
  if (windows.size >= MAX_KEPT) {
    for (const [k, { reset }] of windows) if (reset <= now) windows.delete(k);
    // Still full, so drop the oldest rather than grow without end.
    if (windows.size >= MAX_KEPT) windows.delete(windows.keys().next().value!);
  }
  let current = windows.get(key);
  if (!current || current.reset <= now) {
    current = { count: 0, reset: now + windowSec * 1000 };
    windows.set(key, current);
  }
  current.count++;
  return { success: current.count <= max, limit: max, remaining: max - current.count, reset: current.reset };
}

// ---------------------------------------------------------------------------
// Middleware factory
// ---------------------------------------------------------------------------

export function rateLimiter(opts: RateLimiterOptions = {}) {
  const { max = 30, windowSec = 60, prefix = "default" } = opts;

  const count = async (visitor: string): Promise<Outcome> => {
    try {
      const outcome = await getLimiter(prefix, max, windowSec)?.limit(visitor);
      // On a timeout Upstash lets everyone through without counting.
      if (outcome && outcome.reason !== "timeout") return outcome;
    } catch (err) {
      log.warn({ err: (err as Error).message }, "Redis rate limit failed - counting in memory");
    }
    return countInMemory(`${prefix}:${visitor}`, max, windowSec);
  };

  return async (req: Request, res: Response, next: NextFunction) => {
    const { success, limit, remaining, reset } = await count(clientAddress(req));

    // Standard rate‑limit headers (RFC 6585)
    res.setHeader("X-RateLimit-Limit", limit);
    res.setHeader("X-RateLimit-Remaining", Math.max(0, remaining));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil(reset / 1000)));

    if (!success) {
      res.status(429).json({
        error: "Too many requests. Please slow down.",
        retryAfterSeconds: Math.max(1, Math.ceil((reset - Date.now()) / 1000)),
      });
      return;
    }

    next();
  };
}
