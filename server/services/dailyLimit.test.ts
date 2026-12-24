import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DailyLimit, DEFAULT_DAILY_LIMIT, dailyLimit, secondsUntilReset } from "./dailyLimit";

beforeEach(() => { vi.useFakeTimers({ now: new Date("2026-12-24T15:00:00Z") }); });
afterEach(() => { vi.useRealTimers(); });

const noRedis = () => null;

/** A stand-in for Redis that several servers can share, and that can be switched off. */
function fakeRedis() {
  const counts = new Map<string, number>();
  const expiries: number[] = [];
  const state = { counts, expiries, down: false };
  const add = (key: string, by: number) => {
    counts.set(key, (counts.get(key) ?? 0) + by);
    return counts.get(key)!;
  };
  const client = {
    multi() {
      let key = "";
      const chain = {
        incr: (k: string) => { key = k; return chain; },
        expire: (_k: string, seconds: number) => { expiries.push(seconds); return chain; },
        exec: async () => {
          if (state.down) throw new Error("max requests limit exceeded");
          return [add(key, 1), 1];
        },
      };
      return chain;
    },
    decr: async (key: string) => {
      if (state.down) throw new Error("max requests limit exceeded");
      return add(key, -1);
    },
  };
  return { ...state, state, client: () => client as never };
}

const takeAll = async (limit: DailyLimit, times: number) => {
  const taken = [];
  for (let i = 0; i < times; i++) taken.push((await limit.take()) !== null);
  return taken;
};

it("stops at the limit and starts again at midnight in Trinidad", async () => {
  const limit = new DailyLimit(2, noRedis);
  expect(await takeAll(limit, 3)).toEqual([true, true, false]);
  vi.setSystemTime(new Date("2026-12-25T03:59:59Z"));
  expect(await limit.take()).toBeNull();
  vi.setSystemTime(new Date("2026-12-25T04:00:00Z"));
  expect(await takeAll(limit, 3)).toEqual([true, true, false]);
});

it("shares one count between servers and through a restart", async () => {
  const redis = fakeRedis();
  expect(await takeAll(new DailyLimit(2, redis.client), 1)).toEqual([true]);
  expect(await takeAll(new DailyLimit(2, redis.client), 2)).toEqual([true, false]);
  expect([...redis.counts]).toEqual([["compare:day:2026-12-24", 2]]);
  expect(redis.expiries.every((seconds) => seconds > 24 * 60 * 60)).toBe(true);
});

it("never lets more through when many start at once", async () => {
  const limit = new DailyLimit(5, fakeRedis().client);
  const slots = await Promise.all(Array.from({ length: 20 }, () => limit.take()));
  expect(slots.filter(Boolean)).toHaveLength(5);
});

it("carries on from the last known count when Redis fails", async () => {
  const redis = fakeRedis();
  await takeAll(new DailyLimit(3, redis.client), 1);
  const limit = new DailyLimit(3, redis.client);
  await limit.take();
  redis.state.down = true;
  expect(await takeAll(limit, 2)).toEqual([true, false]);
});

it.each([["in memory", noRedis], ["in Redis", fakeRedis().client]])("reuses a slot that was given back, counting %s", async (_where, redis) => {
  const limit = new DailyLimit(1, redis);
  const slot = await limit.take();
  expect(await limit.take()).toBeNull();
  await slot!.giveBack();
  expect(await takeAll(limit, 2)).toEqual([true, false]);
});

it("doesn't take from today when yesterday's slot is given back", async () => {
  const limit = new DailyLimit(1, noRedis);
  const slot = await limit.take();
  vi.setSystemTime(new Date("2026-12-25T05:00:00Z"));
  await limit.take();
  await slot!.giveBack();
  expect(await limit.take()).toBeNull();
});

it("reads the setting, and falls back to the default rather than to no limit", () => {
  expect(["25", " 25 ", "0"].map((v) => dailyLimit(v))).toEqual([25, 25, 0]);
  for (const value of ["", "lots", "-1", "1.5", "Infinity"]) expect(dailyLimit(value)).toBe(DEFAULT_DAILY_LIMIT);
});

it("knows how long is left until midnight in Trinidad", () => {
  expect(secondsUntilReset(Date.parse("2026-12-25T03:59:00Z"))).toBe(60);
  expect(secondsUntilReset(Date.parse("2026-12-25T04:00:00Z"))).toBe(24 * 60 * 60);
});
