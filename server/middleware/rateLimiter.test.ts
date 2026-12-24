import type { AddressInfo } from "node:net";
import express from "express";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { limit, redisCredentials } = vi.hoisted(() => ({ limit: vi.fn(), redisCredentials: vi.fn() }));
vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class {
    static slidingWindow() {}
    limit = limit;
  },
}));
vi.mock("@upstash/redis", () => ({ Redis: class {} }));
vi.mock("../services/redisConfig.js", () => ({ redisCredentials }));

let close = () => {};
/** Starts an app that allows 2 requests a minute, and returns a way to call it. */
async function start(header?: string) {
  vi.resetModules();
  vi.stubEnv("CLIENT_IP_HEADER", header ?? "");
  const { rateLimiter } = await import("./rateLimiter");
  const app = express().get("/", rateLimiter({ max: 2, windowSec: 60, prefix: "test" }), (_req, res) => { res.send("ok"); });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  close = () => { server.close(); server.closeAllConnections(); };
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  return async (headers: Record<string, string> = {}) =>
    (await fetch(url, { headers, signal: AbortSignal.timeout(1500) })).status;
}

beforeEach(() => {
  redisCredentials.mockReturnValue({ url: "https://redis.test", token: "t" });
  const seen = new Map<string, number>();
  limit.mockReset().mockImplementation(async (id: string) => {
    seen.set(id, (seen.get(id) ?? 0) + 1);
    return { success: seen.get(id)! <= 2, limit: 2, remaining: 0, reset: Date.now() + 60_000 };
  });
});
afterEach(() => { close(); vi.unstubAllEnvs(); });

it("can't be dodged with a made-up address", async () => {
  const call = await start();
  const statuses = [];
  for (const i of [1, 2, 3]) statuses.push(await call({ "x-forwarded-for": `9.9.9.${i}`, "cf-connecting-ip": `9.9.9.${i}`, "x-real-ip": `9.9.9.${i}` }));
  expect(statuses).toEqual([200, 200, 429]);
});

it("tells visitors apart by the header the host sets, and only that one", async () => {
  const call = await start("CF-Connecting-IP");
  for (const ip of ["1.1.1.1", "1.1.1.1", "2.2.2.2"]) expect(await call({ "cf-connecting-ip": ip })).toBe(200);
  expect(await call({ "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "3.3.3.3" })).toBe(429);
});

it("counts one IPv6 network as one visitor", async () => {
  const call = await start("cf-connecting-ip");
  const statuses = [];
  for (const ip of ["2001:db8:1:2::1", "2001:DB8:1:2:a:b:c:d", "2001:db8:1:2::3", "2001:db8:1:3::1"]) statuses.push(await call({ "cf-connecting-ip": ip }));
  expect(statuses).toEqual([200, 200, 429, 200]);
});

it("falls back to the connection when the header is missing or isn't an address", async () => {
  const call = await start("cf-connecting-ip");
  expect([await call(), await call({ "cf-connecting-ip": "made up" }), await call()]).toEqual([200, 200, 429]);
});

it.each([
  ["there is no Redis", () => { redisCredentials.mockReturnValue(null); }],
  ["Redis fails", () => { limit.mockRejectedValue(new Error("max requests limit exceeded")); }],
  ["Redis is too slow", () => { limit.mockResolvedValue({ success: true, reason: "timeout", limit: 2, remaining: 0, reset: 0 }); }],
])("still limits when %s", async (_when, setUp) => {
  setUp();
  const call = await start();
  expect([await call(), await call(), await call()]).toEqual([200, 200, 429]);
});
