import { afterEach, expect, it, vi } from "vitest";
import { checkRobots, noteVisit, waitTurn } from "./politeness";

afterEach(() => { vi.unstubAllGlobals(); });
const robots = (body: string, status = 200) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));

it("obeys robots.txt rules and crawl delay", async () => {
  robots("User-agent: *\nCrawl-delay: 10\nDisallow: /private/");
  expect(await checkRobots("https://a.test/news/1")).toEqual({ allowed: true, delayMs: 10_000 });
  expect((await checkRobots("https://a.test/private/1")).allowed).toBe(false);
});

it("does not read a site whose rules can't be fetched", async () => {
  robots("", 403);
  expect((await checkRobots("https://b.test/1")).allowed).toBe(false);
});

it("gives up when the site's gap would pass the deadline", async () => {
  noteVisit("c.test");
  expect(await waitTurn("c.test", 10_000, Date.now() + 1_000)).toBe(false);
  expect(await waitTurn("d.test", 10_000, Date.now() + 1_000)).toBe(true);
});
