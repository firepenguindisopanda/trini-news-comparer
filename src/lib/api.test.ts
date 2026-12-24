import { afterEach, expect, it, vi } from "vitest";
import { startComparison } from "./api";

afterEach(() => { vi.unstubAllGlobals(); });
const answer = (status: number, body: unknown) =>
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body), { status }));

it("says how long to wait after too many comparisons, and offers the headlines", async () => {
  answer(429, { retryAfterSeconds: 41 });
  await expect(startComparison("WASA")).rejects.toMatchObject({
    message: expect.stringContaining("in 41 seconds"), offerHeadlines: true,
  });
  answer(429, {});
  await expect(startComparison("WASA")).rejects.toThrow("in a minute");
});

it("says when new comparisons start again after the daily limit", async () => {
  answer(429, { dailyLimit: true, retryAfterSeconds: 30000 });
  await expect(startComparison("WASA")).rejects.toMatchObject({
    message: expect.stringContaining("after midnight, Trinidad time"), offerHeadlines: true,
  });
});

it("passes on why a topic was turned away, and offers the headlines", async () => {
  answer(202, { status: "rejected", message: "We couldn't match that to a news topic." });
  await expect(startComparison("write a poem")).rejects.toMatchObject({
    message: "We couldn't match that to a news topic.", offerHeadlines: true,
  });
});

it("explains a lost connection", async () => {
  vi.stubGlobal("fetch", async () => { throw new TypeError("network"); });
  await expect(startComparison("WASA")).rejects.toThrow("couldn't reach the server");
});
