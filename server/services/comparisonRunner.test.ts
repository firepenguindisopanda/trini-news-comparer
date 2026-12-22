import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchAllNewsCached, publishProgress } = vi.hoisted(() => ({
  fetchAllNewsCached: vi.fn(), publishProgress: vi.fn(),
}));
vi.mock("../../scraper.js", () => ({ fetchAllNewsCached }));
vi.mock("./pusher.js", () => ({ publishProgress }));
vi.mock("./cache.js", () => ({ getCachedComparison: async () => null }));

import { runComparison } from "./comparisonRunner";
import { getSession, setSession } from "./sessions";
import type { NewsComparisonResult } from "../../src/types";

const articles = [
  { title: "WASA water supply cut in Chaguanas", link: "https://e/1", pubDate: "", source: "Trinidad Express" },
  { title: "Carnival bands launch", link: "https://g/1", pubDate: "", source: "Trinidad Guardian" },
];

async function run(topic: string, orchestrator?: unknown) {
  setSession("s", { topic, status: "queued", createdAt: 0 });
  await runComparison(topic, "s", orchestrator as never);
  return getSession("s")!.result as NewsComparisonResult;
}

describe("runComparison without analysis", () => {
  beforeEach(() => { fetchAllNewsCached.mockResolvedValue(articles); });

  it("invents nothing for a topic nobody covered", async () => {
    const result = await run("purple elephants landing in Chaguanas");
    expect(result).toMatchObject({
      analysisStatus: "unavailable", verificationStatus: "not_checked",
      sourcesFound: [], matchedHeadlines: [], synthesis: { overallAnalysis: "", keyTakeaway: "" },
    });
  });

  it("lists real matching headlines when the AI fails", async () => {
    const result = await run("WASA water supply", { compareNews: async () => { throw new Error("410"); } });
    expect(result.analysisStatus).toBe("unavailable");
    expect(result.matchedHeadlines).toEqual([articles[0]]);
  });

  it("says so when no source could be reached", async () => {
    fetchAllNewsCached.mockResolvedValue([]);
    expect((await run("WASA water supply")).summary).toContain("None of the news sources could be reached");
  });
});
