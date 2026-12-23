import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { NewsComparisonResult } from "../../src/types";
import { ComparisonStore, KEEP_SECONDS, type ComparisonRecord, type RecordDb } from "./comparisonStore";

const ID = "0b6f1c1e-1111-4222-8333-444455556666";
const result = { topic: "WASA" } as NewsComparisonResult;

function fakeDb() {
  const data = new Map<string, string>();
  return {
    data,
    get: vi.fn(async (key: string) => (data.has(key) ? JSON.parse(data.get(key)!) : null)),
    set: vi.fn(async (key: string, value: ComparisonRecord, _options: { ex: number }) => { data.set(key, JSON.stringify(value)); }),
    del: vi.fn(async (key: string) => data.delete(key)),
  };
}
const store = (db: ReturnType<typeof fakeDb> | null) => new ComparisonStore(db as RecordDb | null);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it("keeps a finished comparison across a restart, for 30 days", async () => {
  const db = fakeDb();
  const before = store(db);
  await before.create(ID, "WASA");
  await before.finish(ID, result);
  expect(await store(db).get(ID)).toMatchObject({ status: "completed", result, expiresAt: Date.now() + KEEP_SECONDS * 1000 });
  expect(db.set.mock.lastCall![2]).toEqual({ ex: KEEP_SECONDS });
});

it("reports a job cut off by a restart as failed, but not one still running elsewhere", async () => {
  const db = fakeDb();
  const running = store(db);
  await running.create(ID, "WASA");
  await vi.advanceTimersByTimeAsync(120_000);
  expect((await store(db).get(ID))!.status).toBe("queued");

  // The process stops, so its heartbeat does too. Clearing also resets the clock.
  const stoppedAt = Date.now();
  vi.clearAllTimers();
  vi.setSystemTime(stoppedAt + 39_000);
  expect((await store(db).get(ID))!.status).toBe("queued");
  vi.setSystemTime(stoppedAt + 41_000);
  expect((await store(db).get(ID))!.status).toBe("failed");
});

it("shares a running job's progress, and drops it once finished", async () => {
  const db = fakeDb();
  const s = store(db);
  await s.create(ID, "WASA");
  s.progress(ID, { headlines: 210 });
  s.progress(ID, { step: 1 });
  expect((await s.get(ID))!.progress).toEqual({ step: 1, headlines: 210, articles: [] });
  // Another server sees it with the next heartbeat.
  await vi.advanceTimersByTimeAsync(10_000);
  expect((await store(db).get(ID))!.progress).toMatchObject({ step: 1 });

  await s.finish(ID, result);
  s.progress(ID, { step: 2 });
  expect((await store(db).get(ID))!.progress).toBeUndefined();
});

it("never lets a late heartbeat overwrite the result", async () => {
  const db = fakeDb();
  const slow = store(db);
  await slow.create(ID, "WASA");
  let release = () => {};
  db.set.mockImplementationOnce(async (key, value) => {
    await new Promise<void>((resolve) => { release = resolve; });
    db.data.set(key, JSON.stringify(value));
  });
  await vi.advanceTimersByTimeAsync(10_000);
  const finished = slow.finish(ID, result);
  release();
  await finished;
  expect((await store(db).get(ID))!.status).toBe("completed");
});

it("deletes for good, even while the job is running", async () => {
  const db = fakeDb();
  const s = store(db);
  await s.create(ID, "WASA");
  expect(await s.remove(ID)).toBe(true);
  await s.finish(ID, result);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await s.get(ID)).toBeNull();
  expect(db.data.size).toBe(0);
  expect(await s.remove(ID)).toBe(false);
});

it("works from memory without Redis, and doesn't promise the link will last", async () => {
  const s = store(null);
  await s.create(ID, "WASA");
  await s.finish(ID, result);
  expect(await s.get(ID)).toMatchObject({ status: "completed", result, expiresAt: null });
});

it("never shows a result as temporary while it is still being saved", async () => {
  const db = fakeDb();
  const s = store(db);
  await s.create(ID, "WASA");
  let release = () => {};
  db.set.mockImplementationOnce(async (key, value) => {
    await new Promise<void>((resolve) => { release = resolve; });
    db.data.set(key, JSON.stringify(value));
  });
  const finished = s.finish(ID, result);
  await vi.advanceTimersByTimeAsync(0);
  expect((await s.get(ID))!.status).toBe("queued");
  release();
  await finished;
  expect(await s.get(ID)).toMatchObject({ status: "completed", expiresAt: expect.any(Number) });
});

it("still shows a result Redis refused to save", async () => {
  const db = fakeDb();
  const s = store(db);
  await s.create(ID, "WASA");
  db.set.mockRejectedValue(new Error("down"));
  await s.finish(ID, result);
  expect(await s.get(ID)).toMatchObject({ status: "completed", expiresAt: null });
});

it("says it can't tell when Redis is down, instead of saying the link is dead", async () => {
  const db = fakeDb();
  db.get.mockRejectedValue(new Error("down"));
  await expect(store(db).get(ID)).rejects.toThrow("down");
});

it("doesn't look up anything that isn't an ID", async () => {
  const db = fakeDb();
  expect(await store(db).get("../compare:id")).toBeNull();
  expect(db.get).not.toHaveBeenCalled();
});
