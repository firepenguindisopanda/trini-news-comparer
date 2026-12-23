import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchHeadlinePool, publishProgress } = vi.hoisted(() => ({
  fetchHeadlinePool: vi.fn(), publishProgress: vi.fn(),
}));
vi.mock("../../scraper.js", () => ({ fetchHeadlinePool }));
vi.mock("./pusher.js", () => ({ publishProgress }));

import { runComparison } from "./comparisonRunner";

const articles = [
  { title: "WASA water supply cut in Chaguanas", link: "https://e/1", pubDate: "", source: "Trinidad Express" },
  { title: "Carnival bands launch", link: "https://g/1", pubDate: "", source: "Trinidad Guardian" },
];

async function run(topic: string, orchestrator?: unknown) {
  const { result, complete } = await runComparison(topic, "s", orchestrator as never);
  expect(complete).toBe(false);
  return result;
}

describe("runComparison without analysis", () => {
  beforeEach(() => { fetchHeadlinePool.mockResolvedValue({ articles, notLoaded: ["TTT News"] }); });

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
    expect(result.outletsNotLoaded).toEqual(["TTT News"]);
  });

  it("says so when no source could be reached", async () => {
    fetchHeadlinePool.mockResolvedValue({ articles: [], notLoaded: [] });
    expect((await run("WASA water supply")).summary).toContain("None of the news sources could be reached");
  });
});
