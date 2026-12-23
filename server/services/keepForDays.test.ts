import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KEEP_SECONDS, KeptEntries } from "./keepForDays";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const DAY = 24 * 60 * 60 * 1000;
const noRedis = () => null;

it("keeps an entry for two days after it was last seen", async () => {
  const kept = new KeptEntries<{ n: number }>("k", noRedis);
  await kept.keep({ a: { n: 1 }, b: { n: 1 } });
  vi.advanceTimersByTime(1.5 * DAY);
  await kept.keep({ b: { n: 2 } });
  expect(await kept.all()).toEqual({ a: { n: 1 }, b: { n: 2 } });

  vi.advanceTimersByTime(0.5 * DAY);
  expect(await kept.all()).toEqual({ b: { n: 2 } });
  expect(await kept.get("a")).toBeNull();
  expect(await kept.get("b")).toEqual({ n: 2 });
});

it("stores entries in Redis with their expiry in one step", async () => {
  const chain = { hset: vi.fn().mockReturnThis(), hexpire: vi.fn().mockReturnThis(), exec: vi.fn() };
  const kept = new KeptEntries<{ n: number }>("k", () => ({ multi: () => chain }) as never);
  await kept.keep({ a: { n: 1 } });
  expect(chain.hset).toHaveBeenCalledWith("k", { a: { n: 1 } });
  expect(chain.hexpire).toHaveBeenCalledWith("k", ["a"], KEEP_SECONDS);
  expect(chain.exec).toHaveBeenCalledOnce();
});

it("falls back to its own copy when Redis fails", async () => {
  const fail = async () => { throw new Error("down"); };
  const chain = { hset: () => chain, hexpire: () => chain, exec: fail };
  const kept = new KeptEntries<{ n: number }>("k", () => ({ multi: () => chain, hgetall: fail, hget: fail }) as never);
  await kept.keep({ a: { n: 1 } });
  expect(await kept.all()).toEqual({ a: { n: 1 } });
  expect(await kept.get("a")).toEqual({ n: 1 });
});
