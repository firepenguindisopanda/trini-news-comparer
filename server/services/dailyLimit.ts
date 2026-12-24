/**
 * One shared limit on new comparisons each day, so many visitors together
 * can't use up the NVIDIA allowance. The per-visitor limits don't cover that.
 *
 * Redis holds the count, so a restart doesn't reset it. This process keeps its
 * own copy to carry on with if Redis is missing or fails.
 */

import type { Redis } from "@upstash/redis";
import { getClient } from "./cache.js";
import { childLogger } from "./logger.js";

const log = childLogger({ module: "dailyLimit" });

export const DEFAULT_DAILY_LIMIT = 100;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Trinidad is four hours behind UTC all year. */
const OFFSET_MS = 4 * 60 * 60 * 1000;
/** Longer than a day, so a slot given back just after midnight still finds its count. */
const KEEP_SECONDS = 2 * 24 * 60 * 60;

/** DAILY_COMPARISON_LIMIT, where 0 stops new comparisons. Anything unclear gets the default, never no limit. */
export function dailyLimit(value = process.env.DAILY_COMPARISON_LIMIT): number {
  const given = value?.trim();
  if (!given) return DEFAULT_DAILY_LIMIT;
  if (/^\d+$/.test(given)) return Number(given);
  log.warn({ given, using: DEFAULT_DAILY_LIMIT }, "DAILY_COMPARISON_LIMIT isn't a whole number");
  return DEFAULT_DAILY_LIMIT;
}

export interface Slot {
  /** For a comparison that turned out not to run. */
  giveBack(): Promise<void>;
}

export class DailyLimit {
  private day = "";
  private count = 0;

  constructor(
    private readonly max: number,
    private readonly redis: () => Redis | null = getClient,
  ) {}

  /** Takes one of today's comparisons, or returns null if none are left. */
  async take(): Promise<Slot | null> {
    const day = new Date(Date.now() - OFFSET_MS).toISOString().slice(0, 10);
    if (day !== this.day) {
      this.day = day;
      this.count = 0;
    }
    this.count++;

    let used = this.count;
    const key = `compare:day:${day}`;
    try {
      // Together, so the count is never left without an expiry.
      const reply = await this.redis()?.multi().incr(key).expire(key, KEEP_SECONDS).exec<[number, number]>();
      if (reply) {
        used = reply[0];
        if (day === this.day) this.count = Math.max(this.count, used);
      }
    } catch (err) {
      log.warn({ err: (err as Error).message }, "Could not count a comparison in Redis - counting in memory");
    }

    const slot: Slot = { giveBack: () => this.giveBack(day, key) };
    if (used <= this.max) return slot;

    log.warn({ day, max: this.max }, "Daily comparison limit reached");
    await slot.giveBack();
    return null;
  }

  private async giveBack(day: string, key: string): Promise<void> {
    if (day === this.day) this.count--;
    try {
      await this.redis()?.decr(key);
    } catch (err) {
      // The count stays one too high, which is the safe way to be wrong.
      log.warn({ err: (err as Error).message }, "Could not give back a comparison");
    }
  }
}

/** Seconds until the count starts again, at midnight in Trinidad. */
export function secondsUntilReset(now = Date.now()): number {
  return Math.ceil((DAY_MS - ((now - OFFSET_MS) % DAY_MS)) / 1000);
}
