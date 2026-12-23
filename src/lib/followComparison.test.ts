import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ComparisonStatus } from "./api";
import { followComparison, type ComparisonState } from "./followComparison";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const status = (step: 0 | 1 | 2 | 3, change: Partial<ComparisonStatus> = {}): ComparisonStatus => ({
  topic: "WASA", status: "queued", elapsed: 1, expiresAt: null, result: null,
  progress: { step, headlines: 9, articles: [] }, ...change,
});
const done = status(3, { status: "completed", result: { topic: "WASA" } as never });

/** Plays the replies in order, repeating the last. An Error is a failed request. */
function follow(replies: (ComparisonStatus | null | Error)[], listen = (_id: string, _onEvent: () => void) => () => {}) {
  const states: ComparisonState[] = [];
  const fetch = vi.fn(async () => {
    const next = replies.length > 1 ? replies.shift()! : replies[0];
    if (next instanceof Error) throw next;
    return next;
  });
  return { states, fetch, stop: followComparison("id", (s) => states.push(s), { fetch, listen }) };
}

it("shows each step and the result with no push events at all", async () => {
  const { states, fetch } = follow([status(0), status(1), status(3), done]);
  await vi.advanceTimersByTimeAsync(9_000);
  expect(states.map((s) => (s.status === "running" ? s.progress.step : s.status))).toEqual([0, 1, 3, "done"]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it("looks straight away when a push event arrives, and stops listening at the end", async () => {
  let push = () => {};
  const stopListening = vi.fn();
  const { states } = follow([status(0), status(1), done], (_id, onEvent) => { push = onEvent; return stopListening; });
  await vi.advanceTimersByTimeAsync(0);
  push();
  await vi.advanceTimersByTimeAsync(0);
  expect(states).toHaveLength(2);
  push();
  await vi.advanceTimersByTimeAsync(0);
  expect(states.at(-1)!.status).toBe("done");
  expect(stopListening).toHaveBeenCalled();
});

it("reports a failed comparison and one that no longer exists", async () => {
  const failed = follow([status(0, { status: "failed" })]);
  const missing = follow([null]);
  await vi.advanceTimersByTimeAsync(0);
  expect(failed.states).toEqual([{ status: "failed", topic: "WASA" }]);
  expect(missing.states).toEqual([{ status: "missing" }]);
});

it("keeps the last progress when contact is lost, then recovers", async () => {
  const down = new Error("offline");
  const { states } = follow([status(1), down, down, down, down, down, status(2)]);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(states.at(-1)).toMatchObject({ status: "running", offline: true, progress: { step: 1 } });
  await vi.advanceTimersByTimeAsync(3_000);
  expect(states.at(-1)).toMatchObject({ status: "running", offline: false, progress: { step: 2 } });
});

it("says so when the server was never reached", async () => {
  const { states } = follow([new Error("offline")]);
  await vi.advanceTimersByTimeAsync(9_000);
  expect(states).toEqual([]);
  await vi.advanceTimersByTimeAsync(3_000);
  expect(states).toEqual([{ status: "unreachable" }]);
});

it("stops asking when the reader leaves", async () => {
  const { fetch, stop } = follow([status(0)]);
  await vi.advanceTimersByTimeAsync(0);
  stop();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(fetch).toHaveBeenCalledTimes(1);
});
