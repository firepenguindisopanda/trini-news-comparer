import { expect, it } from "vitest";
import { withSourceTimeout } from "./scraper";

const article = { title: "t", link: "l", pubDate: "", source: "s" };

it("gives up on a source that hangs", async () => {
  expect(await withSourceTimeout("slow", new Promise(() => {}), 10)).toEqual([]);
});

it("returns articles from a source that answers in time", async () => {
  expect(await withSourceTimeout("fast", Promise.resolve([article]), 1000)).toEqual([article]);
});
