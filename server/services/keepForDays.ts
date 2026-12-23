/**
 * Keeps small records for two days after they were last seen.
 *
 * CNC3 and TTT list only their newest 10 stories, so without this a story from
 * this morning is gone by the afternoon. Each entry expires on its own.
 */

import type { Redis } from "@upstash/redis";
import { getClient } from "./cache.js";
import { childLogger } from "./logger.js";

const log = childLogger({ module: "keep-for-days" });

export const KEEP_SECONDS = 2 * 24 * 60 * 60;

type Entries<T> = Record<string, T>;

export class KeptEntries<T extends object> {
  /** Used when Redis is missing or failing. Lost when this process stops. */
  private readonly local = new Map<string, { value: T; expiresAt: number }>();

  constructor(
    private readonly key: string,
    private readonly redis: () => Redis | null = getClient,
  ) {}

  /** Add entries, or restart the two days for ones already here. */
  async keep(entries: Entries<T>): Promise<void> {
    const names = Object.keys(entries);
    if (names.length === 0) return;

    const now = Date.now();
    for (const [name, { expiresAt }] of this.local) if (expiresAt <= now) this.local.delete(name);
    for (const name of names) this.local.set(name, { value: entries[name], expiresAt: now + KEEP_SECONDS * 1000 });

    try {
      // Together, so no entry is ever left without an expiry.
      await this.redis()?.multi().hset(this.key, entries).hexpire(this.key, names, KEEP_SECONDS).exec();
    } catch (err) {
      log.warn({ err: (err as Error).message, key: this.key }, "Could not store entries");
    }
  }

  async all(): Promise<Entries<T>> {
    const now = Date.now();
    const local = Object.fromEntries(
      [...this.local].filter(([, { expiresAt }]) => expiresAt > now).map(([name, { value }]) => [name, value]),
    );
    try {
      return { ...local, ...(await this.redis()?.hgetall<Entries<T>>(this.key)) };
    } catch (err) {
      log.warn({ err: (err as Error).message, key: this.key }, "Could not load entries");
      return local;
    }
  }

  async get(name: string): Promise<T | null> {
    const kept = this.local.get(name);
    const local = kept && kept.expiresAt > Date.now() ? kept.value : null;
    try {
      return (await this.redis()?.hget<T>(this.key, name)) ?? local;
    } catch (err) {
      log.warn({ err: (err as Error).message, key: this.key }, "Could not load an entry");
      return local;
    }
  }
}
