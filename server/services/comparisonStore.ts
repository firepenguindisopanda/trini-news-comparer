/**
 * Keeps each comparison at its own address for 30 days.
 *
 * Redis holds the record, so a link survives a restart. Without Redis, records
 * stay in this process only and are lost when it stops.
 */

import type { ComparisonProgress, NewsComparisonResult } from "../../src/types.js";
import { childLogger } from "./logger.js";

const log = childLogger({ module: "comparisonStore" });

export const KEEP_SECONDS = 30 * 24 * 60 * 60;
/** Memory is a stopgap, so it only holds the newest records. */
const MAX_LOCAL = 200;
const HEARTBEAT_MS = 10_000;
/** A running job that hasn't been heard from for this long was cut off. */
const SILENCE_MS = 40_000;

export const START: ComparisonProgress = { step: 0, headlines: null, articles: [] };

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface ComparisonRecord {
  /** Bump when the result shape changes. 1: before the grid. 2: has `facts`. */
  version: 1 | 2;
  topic: string;
  status: "queued" | "completed" | "failed";
  createdAt: number;
  /** Refreshed while the job runs. */
  heartbeatAt: number;
  /** When the link stops working, or null if it may not outlive this process. */
  expiresAt: number | null;
  /** Set while the job runs. */
  progress?: ComparisonProgress;
  result: NewsComparisonResult | null;
}

/** The parts of the Upstash client used here. */
export interface RecordDb {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: ComparisonRecord, options: { ex: number }): Promise<unknown>;
  del(key: string): Promise<unknown>;
}

const keyFor = (id: string) => `comparison:v1:${id}`;

export class ComparisonStore {
  /** Jobs running here, and any record Redis couldn't take. */
  private readonly local = new Map<string, ComparisonRecord>();
  private readonly heartbeats = new Map<string, ReturnType<typeof setInterval>>();
  /** The last write per record, so a late heartbeat can't overwrite the result. */
  private readonly writes = new Map<string, Promise<boolean>>();

  constructor(private readonly db: RecordDb | null) {
    if (!db) log.warn("Redis is not configured. Comparison links will stop working when the server restarts");
  }

  async create(id: string, topic: string): Promise<void> {
    const now = Date.now();
    const record: ComparisonRecord = {
      version: 2, topic, status: "queued", createdAt: now, heartbeatAt: now, expiresAt: null, progress: START, result: null,
    };
    this.keepLocal(id, record);
    if (!this.db) return;
    await this.write(id, record);
    const timer = setInterval(() => {
      record.heartbeatAt = Date.now();
      void this.write(id, record);
    }, HEARTBEAT_MS);
    timer.unref();
    this.heartbeats.set(id, timer);
  }

  /** Records what a running job has done. Redis gets it with the next heartbeat. */
  progress(id: string, change: Partial<ComparisonProgress>): void {
    const record = this.local.get(id);
    if (record?.status === "queued") record.progress = { ...(record.progress ?? START), ...change };
  }

  async finish(id: string, result: NewsComparisonResult): Promise<void> {
    await this.end(id, { status: "completed", result });
  }

  async fail(id: string): Promise<void> {
    await this.end(id, { status: "failed" });
  }

  /** Returns null if there is no such comparison. Throws if Redis can't say. */
  async get(id: string): Promise<ComparisonRecord | null> {
    if (!ID.test(id)) return null;
    const local = this.local.get(id);
    if (local || !this.db) return local ?? null;

    const record = await this.db.get<ComparisonRecord>(keyFor(id));
    if (record?.status === "queued" && Date.now() - record.heartbeatAt > SILENCE_MS) {
      return { ...record, status: "failed" };
    }
    return record;
  }

  /** Deletes the only copy. Throws if Redis can't confirm it. */
  async remove(id: string): Promise<boolean> {
    const existed = (await this.get(id)) !== null;
    this.stopHeartbeat(id);
    this.local.delete(id);
    await this.writes.get(id);
    if (this.db && ID.test(id)) await this.db.del(keyFor(id));
    return existed;
  }

  private async end(id: string, change: Partial<ComparisonRecord>): Promise<void> {
    this.stopHeartbeat(id);
    const current = this.local.get(id);
    // Removed while it was running: don't bring it back.
    if (!current) return;
    const stored: ComparisonRecord = { ...current, ...change, progress: undefined, expiresAt: Date.now() + KEEP_SECONDS * 1000 };
    // The page stops checking once it sees a result, so show it only when we know how long it lasts.
    const saved = this.db !== null && (await this.write(id, stored));
    if (saved) this.local.delete(id);
    else if (this.local.has(id)) this.keepLocal(id, { ...stored, expiresAt: null });
  }

  private write(id: string, record: ComparisonRecord): Promise<boolean> {
    const snapshot = { ...record };
    const next = (this.writes.get(id) ?? Promise.resolve(true)).then(async () => {
      if (!this.local.has(id)) return false;
      try {
        await this.db!.set(keyFor(id), snapshot, { ex: KEEP_SECONDS });
        return true;
      } catch (err) {
        log.warn({ err: (err as Error).message, id }, "Comparison not saved to Redis");
        return false;
      }
    });
    this.writes.set(id, next);
    void next.then(() => {
      if (this.writes.get(id) === next) this.writes.delete(id);
    });
    return next;
  }

  private keepLocal(id: string, record: ComparisonRecord): void {
    this.local.set(id, record);
    if (this.local.size <= MAX_LOCAL) return;
    for (const [oldId, old] of this.local) {
      if (old.status !== "queued") {
        this.local.delete(oldId);
        return;
      }
    }
  }

  private stopHeartbeat(id: string): void {
    clearInterval(this.heartbeats.get(id));
    this.heartbeats.delete(id);
  }
}
