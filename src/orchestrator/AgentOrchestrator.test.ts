import { beforeEach, describe, expect, it, vi } from "vitest";

const { chat, setCachedComparison, setCheckpoint, readArticles } = vi.hoisted(() => ({
  readArticles: vi.fn(),
  chat: vi.fn(), setCachedComparison: vi.fn(), setCheckpoint: vi.fn(),
}));
vi.mock("./NvidiaNimsClient.js", () => ({
  NvidiaNimsClient: class {
    chat = chat;
    getTotalCost() { return 0; }
    getCostBreakdown() { return {}; }
    getCircuitState() { return "CLOSED"; }
  },
}));
vi.mock("../../server/services/cache.js", () => ({
  getCheckpoint: async () => null, setCheckpoint, setCachedComparison,
}));
vi.mock("../../server/services/pusher.js", () => ({ publishProgress: vi.fn() }));
vi.mock("../../server/services/nimClassifier.js", () => ({ createNimClassifier: () => async () => "safe" }));

vi.mock("../../server/services/articleReader.js", () => ({ readArticles }));

import { AgentOrchestrator, AnalysisUnavailableError } from "./AgentOrchestrator";
import { resolveModels } from "./models";

const articles = [
  { title: "WASA water supply cut", link: "https://express/1", pubDate: "2026-12-02", source: "Trinidad Express" },
  { title: "Water supply restored", link: "https://guardian/1", pubDate: "2026-12-01", source: "Trinidad Guardian" },
];
const body: Record<string, string> = {
  "https://express/1": "Residents of Chaguanas complained about dry taps for a week.",
  "https://guardian/1": "WASA said the pump had been repaired by Tuesday morning.",
};
const withText = (list: typeof articles) =>
  list.map((a) => ({ ...a, basis: "article", paragraphs: [body[a.link]] }));
const finding = (passageId: string, quote: string, text = "Point") => ({ text, passageId, quote });

const make = () => new AgentOrchestrator({ nvidiaApiKey: "k", ...resolveModels({}) });

const claim = (text: string, ...cites: [string, string][]) =>
  ({ text, citations: cites.map(([passageId, quote]) => ({ passageId, quote })) });

/** A verifier that approves every item except those with this text. */
const approveExcept = (...rejected: string[]) => (userContent: string) => ({
  checks: JSON.parse(userContent).items.map((i: { id: string; text: string }) => ({
    id: i.id, reason: "", supported: !rejected.includes(i.text),
  })),
});

/** Reply per agent, keyed by the start of its requestId. */
function reply(overrides: Record<string, unknown> = {}) {
  const defaults: Record<string, unknown> = {
    "topic-expand": { expandedTopic: "water", searchTerms: ["water"], entities: [] },
    match: { matchedArticles: articles.map((_, id) => ({ id, relevanceScore: 1 })) },
    analyst: { synopsis: "x", toneAngle: "t", emphasized: [], notMentioned: [] },
    synthesize: { claims: [claim("The Express reports dry taps", ["E2", "complained about dry taps"])] },
    verify: approveExcept(),
  };
  chat.mockImplementation(async ({ requestId, userContent }: { requestId: string; userContent: string }) => {
    const key = Object.keys(defaults).find((k) => requestId.startsWith(k))!;
    const data = key in overrides ? overrides[key] : defaults[key];
    if (data instanceof Error) throw data;
    return { data: typeof data === "function" ? data(userContent) : data };
  });
}

describe("AgentOrchestrator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readArticles.mockImplementation(async (list) => withText(list));
  });

  it("reports analysis as unavailable when the AI is down, and stores nothing", async () => {
    chat.mockRejectedValue(new Error("410 Gone"));
    await expect(make().compareNews("water supply", articles, "s")).rejects.toBeInstanceOf(AnalysisUnavailableError);
    expect(setCachedComparison).not.toHaveBeenCalled();
    expect(setCheckpoint).not.toHaveBeenCalled();
  });

  it("does not invent a synthesis when that step fails", async () => {
    reply({ synthesize: new Error("down") });
    await expect(make().compareNews("water", articles, "s")).rejects.toBeInstanceOf(AnalysisUnavailableError);
  });

  it("uses scraped headlines and links, not the model's", async () => {
    reply();
    const { result } = await make().compareNews("water", articles, "s");
    expect(result.sourcesFound.map((s) => [s.headline, s.articleUrl])).toEqual(articles.map((a) => [a.title, a.link]));
    expect(result.verificationStatus).toBe("verified");
    expect(setCachedComparison).toHaveBeenCalledOnce();
  });

  it("drops matched articles that were never scraped", async () => {
    reply({ match: { matchedArticles: [{ id: 0, relevanceScore: 1 }, { id: 99, relevanceScore: 1 }] } });
    const { result } = await make().compareNews("water", articles, "s");
    expect(result.sourcesFound.map((s) => s.sourceName)).toEqual(["Trinidad Express"]);
    expect(result.verificationStatus).toBe("not_checked");
  });

  it("flags the result when the verifier gives no verdict", async () => {
    reply({ verify: {} });
    const { result } = await make().compareNews("water", articles, "s");
    expect(result.verificationStatus).toBe("flagged");
  });

  it("keeps only findings whose quote is in the passage, from the right outlet", async () => {
    // E1-E2 are the Express headline and text; E3-E4 are the Guardian's.
    reply({ analyst: {
      synopsis: "x", toneAngle: "t",
      emphasized: [finding("E2", "complained about dry taps"), finding("E2", "rioted in the streets")],
      notMentioned: [finding("E4", "pump had been repaired"), finding("E2", "complained about dry taps")],
    } });
    const { result } = await make().compareNews("water", articles, "s");
    const express = result.sourcesFound[0];
    expect(express.detailsEmphasized.map((d) => d.quote)).toEqual(["complained about dry taps"]);
    expect(express.detailsOmittedOrDownplayed.map((d) => d.articleUrl)).toEqual(["https://guardian/1"]);
  });

  it("removes sentences, claims and takeaways the verifier rejects", async () => {
    const taps: [string, string] = ["E2", "complained about dry taps"];
    reply({
      analyst: { synopsis: "True thing. False thing. Mr. Hinds spoke.", toneAngle: "t" },
      synthesize: { claims: [claim("Express: good", taps), claim("Express: bad", taps)], takeaway: claim("Express: wrong", taps) },
      verify: approveExcept("Express: bad", "False thing.", "Express: wrong"),
    });
    const { result } = await make().compareNews("water", articles, "s");
    expect(result.synthesis).toMatchObject({ overallAnalysis: "Express: good", keyTakeaway: "" });
    expect(result.sourcesFound[0].synopsis).toBe("True thing. Mr. Hinds spoke.");
    expect(result.verificationStatus).toBe("verified");
  });

  it("does not ask the AI to describe an outlet whose article wasn't read", async () => {
    reply();
    readArticles.mockImplementation(async (list) =>
      withText(list).map((a) => (a.source === "Trinidad Express" ? { ...a, basis: "headline", paragraphs: [] } : a)));
    const { result } = await make().compareNews("water", articles, "s");
    expect(result.sourcesFound[0]).toMatchObject({ basis: "headline", toneAngle: "Not assessed", detailsEmphasized: [] });
    expect(chat.mock.calls.filter(([r]) => r.agent === "SourceAnalyst")).toHaveLength(1);
  });

  it("does not cache a result when some articles had to wait", async () => {
    reply();
    readArticles.mockImplementation(async (list) => withText(list).map((a) => ({ ...a, deferred: true })));
    await make().compareNews("water", articles, "s");
    expect(setCachedComparison).not.toHaveBeenCalled();
  });
});
