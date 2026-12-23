import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("./cache.js", () => ({ getClient: () => null }));
import { buildPool, keepHeadlines } from "./headlinePool";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const story = (n: number, title = `Story ${n}`) => ({ title, link: `https://c/${n}`, pubDate: "", source: "CNC3 News" });

it("adds headlines that have left the feed, without repeating current ones", async () => {
  await keepHeadlines([story(1), story(2)]);
  vi.advanceTimersByTime(60_000);
  await keepHeadlines([story(2), story(3, "Old title")]);
  const { articles, notLoaded } = await buildPool([story(3, "New title")]);
  expect(articles).toEqual([story(3, "New title"), story(2), story(1)]);
  expect(notLoaded).not.toContain("CNC3 News");
});

it("still says an outlet couldn't be reached when only its older headlines are here", async () => {
  await keepHeadlines([story(1)]);
  const { articles, notLoaded } = await buildPool([]);
  expect(articles).toContainEqual(story(1));
  expect(notLoaded).toContain("CNC3 News");
});
