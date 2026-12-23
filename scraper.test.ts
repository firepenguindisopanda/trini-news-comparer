import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { get, saveFeedTexts } = vi.hoisted(() => ({ get: vi.fn(), saveFeedTexts: vi.fn() }));
vi.mock("axios", () => ({ default: { create: () => ({ get }) } }));
vi.mock("./server/services/articleReader.js", async (original) => ({
  ...(await original<typeof import("./server/services/articleReader.js")>()), saveFeedTexts,
}));

import { fetchExpress, fetchTV6, withSourceTimeout } from "./scraper";

const article = { title: "t", link: "l", pubDate: "", source: "s" };

const DATE = "Tue, 22 Dec 2026 05:45:00 -0400";
function feedOf(...titles: string[]) {
  const items = titles.map((title, i) =>
    `<item><title>${title}</title><link>https://x/${i}</link><pubDate>${DATE}</pubDate><description>A summary.</description></item>`);
  get.mockResolvedValue({ data: `<rss version="2.0"><channel><title>Feed</title>${items.join("")}</channel></rss>` });
}

beforeEach(() => void vi.resetAllMocks());

it("takes dated headlines from the Express feed and leaves its summaries", async () => {
  feedOf("Hinds  responds");
  expect(await fetchExpress()).toEqual([
    { title: "Hinds responds", link: "https://x/0", pubDate: DATE, source: "Trinidad Express" },
  ]);
  expect(saveFeedTexts).not.toHaveBeenCalled();
});

it("skips TV6's forecasts and full programmes, but not news about the weather", async () => {
  feedOf("WEATHER 22ND DEC 2026", "Morning Edition: 22nd December 2026", "WEATHER ALERT EXTENDED", "SLOW SALES");
  expect((await fetchTV6()).map((a) => a.title)).toEqual(["WEATHER ALERT EXTENDED", "SLOW SALES"]);
});

const refusal = (status: number) => Object.assign(new Error(`status ${status}`), { response: { status } });

it("reads the Express page when its feed is refused", async () => {
  get.mockRejectedValueOnce(refusal(429)).mockResolvedValueOnce({
    data: `<article><a href="/news/local/a/article_1.html">Professor backs surcharge</a><time datetime="${DATE}"></time></article>`,
  });
  expect(await fetchExpress()).toEqual([{
    title: "Professor backs surcharge", link: "https://trinidadexpress.com/news/local/a/article_1.html",
    pubDate: DATE, source: "Trinidad Express",
  }]);
});

describe("when TV6 refuses", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("waits and tries again", async () => {
    feedOf("SLOW SALES");
    get.mockRejectedValueOnce(refusal(429));
    const articles = fetchTV6();
    await vi.advanceTimersByTimeAsync(2_900);
    expect(get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(await articles).toHaveLength(1);
  });

  it("gives up after three tries", async () => {
    get.mockRejectedValue(refusal(429));
    const articles = fetchTV6();
    await vi.runAllTimersAsync();
    expect(await articles).toEqual([]);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("doesn't try again if the site says we're not allowed", async () => {
    get.mockRejectedValue(refusal(403));
    expect(await fetchTV6()).toEqual([]);
    expect(get).toHaveBeenCalledTimes(1);
  });
});

it("gives up on a source that hangs", async () => {
  expect(await withSourceTimeout("slow", new Promise(() => {}), 10)).toEqual([]);
});

it("returns articles from a source that answers in time", async () => {
  expect(await withSourceTimeout("fast", Promise.resolve([article]), 1000)).toEqual([article]);
});
