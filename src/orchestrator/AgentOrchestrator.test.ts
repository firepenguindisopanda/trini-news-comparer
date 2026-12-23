import { beforeEach, describe, expect, it, vi } from "vitest";

const { chat, setCheckpoint, readArticles } = vi.hoisted(() => ({
  readArticles: vi.fn(),
  chat: vi.fn(), setCheckpoint: vi.fn(),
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
  getCheckpoint: async () => null, setCheckpoint,
}));
vi.mock("../../server/services/pusher.js", () => ({ publishProgress: vi.fn() }));
vi.mock("../../server/services/nimClassifier.js", () => ({ createNimClassifier: () => async () => "safe" }));

vi.mock("../../server/services/articleReader.js", () => ({ readArticles }));

import { AgentOrchestrator, AnalysisUnavailableError, pickCandidates } from "./AgentOrchestrator";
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
    analyst: { synopsis: "x", toneAngle: "t", emphasized: [] },
    synthesize: { claims: [claim("The Express reports dry taps", ["E2", "complained about dry taps"])] },
    verify: approveExcept(),
    facts: { facts: [claim("Residents complained of dry taps", ["E2", "complained about dry taps"])] },
    "check-facts-Trinidad-Express": { sameStory: true, checks: [{ id: "F1", passageId: "E2", quote: "complained about dry taps", verdict: "reported" }] },
    "check-facts-Trinidad-Guardian": { sameStory: true, checks: [{ id: "F1", passageId: "", quote: "", verdict: "absent" }] },
  };
  chat.mockImplementation(async ({ requestId, userContent }: { requestId: string; userContent: string }) => {
    const key = Object.keys(defaults).find((k) => requestId.startsWith(k))!;
    const data = key in overrides ? overrides[key] : defaults[key];
    if (data instanceof Error) throw data;
    return { data: typeof data === "function" ? data(userContent) : data };
  });
}

it("never cuts a headline that shares words with the topic", () => {
  const story = (i: number, title = `Other story ${i}`) => ({ title, link: `https://g/${i}`, pubDate: "", source: "Trinidad Guardian" });
  const many = [...Array.from({ length: 200 }, (_, i) => story(i)), story(200, "Pinto detained over water contract")];
  const picked = pickCandidates(many, ["Pinto water contract"]);
  expect(picked).toHaveLength(150);
  expect(picked[0].link).toBe("https://g/200");
  expect(new Set(picked).size).toBe(150);
});

describe("AgentOrchestrator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readArticles.mockImplementation(async (list) => withText(list));
  });

  it("reports analysis as unavailable when the AI is down, and stores nothing", async () => {
    chat.mockRejectedValue(new Error("410 Gone"));
    await expect(make().compareNews("water supply", articles, "s")).rejects.toBeInstanceOf(AnalysisUnavailableError);
    expect(setCheckpoint).not.toHaveBeenCalled();
  });

  it("does not invent a synthesis when that step fails", async () => {
    reply({ synthesize: new Error("down"), facts: new Error("down") });
    await expect(make().compareNews("water", articles, "s")).rejects.toBeInstanceOf(AnalysisUnavailableError);
  });

  it("uses scraped headlines and links, not the model's", async () => {
    reply();
    const { result, complete } = await make().compareNews("water", articles, "s");
    expect(result.sourcesFound.map((s) => [s.headline, s.articleUrl])).toEqual(articles.map((a) => [a.title, a.link]));
    expect(result.verificationStatus).toBe("verified");
    expect(complete).toBe(true);
    expect(result.outletsNotLoaded).toEqual(["CNC3 News", "TTT News", "TV6 News", "Wired868"]);
  });

  it("drops matched articles that were never scraped", async () => {
    reply({ match: { matchedArticles: [{ id: 0, relevanceScore: 1 }, { id: 99, relevanceScore: 1 }] } });
    const unrelated = { ...articles[1], title: "Cricket team named" };
    const { result } = await make().compareNews("water", [articles[0], unrelated], "s");
    expect(result.sourcesFound.map((s) => s.sourceName)).toEqual(["Trinidad Express"]);
    expect(result.verificationStatus).toBe("not_checked");
  });

  it("says there was no second check when the verifier fails or gives no verdicts", async () => {
    for (const verify of [{}, new Error("down")]) {
      reply({ verify });
      const { result, complete } = await make().compareNews("water", articles, "s");
      expect(result.verificationStatus).toBe("not_checked");
      expect(complete).toBe(false);
    }
  });

  it("marks only the statements the verifier skipped", async () => {
    const taps: [string, string] = ["E2", "complained about dry taps"];
    reply({
      synthesize: { claims: [claim("Express: checked", taps), claim("Express: skipped", taps)] },
      verify: (content: string) => ({ checks: approveExcept()(content).checks.filter((_: unknown, i: number) => i !== 1) }),
    });
    const { result } = await make().compareNews("water", articles, "s");
    expect(result.synthesis.claims.map((c) => c.unchecked)).toEqual([undefined, true]);
    expect(result.verificationStatus).toBe("flagged");
    expect(result.verificationIssues).toEqual([]);
  });

  it("reports each step and article as it happens", async () => {
    reply();
    readArticles.mockImplementation(async (list, onRead) => {
      const read = withText(list);
      onRead(read[0]);
      expect(steps.at(-1).articles.map((a: { basis?: string }) => a.basis)).toEqual(["article", undefined]);
      return read;
    });
    const steps: any[] = [];
    await make().compareNews("water", articles, "s", { onProgress: (change) => steps.push(change) });
    expect(steps.map((s) => s.step)).toEqual([1, 2, 3]);
  });

  it("says why there is nothing to compare, and looks again next time", async () => {
    reply({ match: { matchedArticles: [] } });
    expect((await make().compareNews("cricket", articles, "s")).result.nothingToCompare).toBe("no_match");
    reply({ match: { matchedArticles: [{ id: 0, relevanceScore: 1 }] } });
    const one = await make().compareNews("water", [articles[0]], "s");
    expect(one.result.nothingToCompare).toBe("one_outlet");
    expect(one.complete).toBe(false);
    reply();
    expect((await make().compareNews("water", articles, "s")).result.nothingToCompare).toBeUndefined();
  });

  it("keeps only findings whose quote is in the passage, from the right outlet", async () => {
    // E1-E2 are the Express headline and text; E3-E4 are the Guardian's.
    reply({ analyst: {
      synopsis: "x", toneAngle: "t",
      emphasized: [finding("E2", "complained about dry taps"), finding("E2", "rioted in the streets")],
    } });
    const { result } = await make().compareNews("water", articles, "s");
    expect(result.sourcesFound[0].detailsEmphasized.map((d) => d.quote)).toEqual(["complained about dry taps"]);
  });

  it("checks each fact in every outlet's own text", async () => {
    reply();
    const { result, complete } = await make().compareNews("water", articles, "s");
    expect(complete).toBe(true);
    expect(result.facts).toMatchObject([{
      text: "Residents complained of dry taps",
      cells: [
        { outlet: "Trinidad Express", state: "reported", evidence: { quote: "complained about dry taps" } },
        // The Guardian's article came out a day earlier.
        { outlet: "Trinidad Guardian", state: "published_before" },
      ],
    }]);
  });

  it("claims no omission when the outlet was covering another story", async () => {
    reply({ "check-facts-Trinidad-Guardian": { sameStory: false, checks: [{ id: "F1", passageId: "", quote: "", verdict: "absent" }] } });
    const { result } = await make().compareNews("water", articles, "s");
    expect(result.facts![0].cells[1]).toEqual({ outlet: "Trinidad Guardian", state: "not_checked" });
  });

  it("adds an outlet's near-identical headline when the matcher misses it, and doesn't guess at a real one", async () => {
    reply({ match: { matchedArticles: [{ id: 0, relevanceScore: 1 }] } });
    const twin = { ...articles[1], title: "WASA water supply cut again" };
    const { result } = await make().compareNews(articles[0].title, [articles[0], twin], "s");
    expect(result.sourcesFound.map((s) => s.sourceName)).toEqual(["Trinidad Express", "Trinidad Guardian"]);
    expect(chat.mock.calls.some(([r]) => r.agent === "TopicExpander")).toBe(false);
  });

  it("drops claims that outlets differ when they ran the same article", async () => {
    const same = Array.from({ length: 60 }, (_, i) => `word${i}`).join(" ");
    readArticles.mockImplementation(async (list) => withText(list).map((a) => ({ ...a, paragraphs: [same] })));
    reply({ synthesize: { claims: [claim("The Express is upbeat, while the Guardian is grim", ["E2", "word1 word2 word3"], ["E4", "word1 word2 word3"])] } });
    const { result } = await make().compareNews("water", articles, "s");
    expect(result.sharedArticles).toHaveLength(1);
    expect(result.synthesis.claims).toEqual([]);
  });

  it("still shows the grid when the written comparison fails, but retries next time", async () => {
    reply({ synthesize: new Error("down") });
    const { result, complete } = await make().compareNews("water", articles, "s");
    expect(result.facts).toHaveLength(1);
    expect(result.synthesis.claims).toEqual([]);
    expect(complete).toBe(false);
  });

  it("still compares when the grid fails, but retries next time", async () => {
    reply({ facts: new Error("down") });
    const { result, complete } = await make().compareNews("water", articles, "s");
    expect(result.facts).toEqual([]);
    expect(result.synthesis.claims).toHaveLength(1);
    expect(complete).toBe(false);
  });

  it("labels sentences and claims the verifier rejects, and drops a rejected takeaway", async () => {
    const taps: [string, string] = ["E2", "complained about dry taps"];
    reply({
      analyst: { synopsis: "True thing. False thing. Mr. Hinds spoke.", toneAngle: "t" },
      synthesize: { claims: [claim("Express: bad", taps), claim("Express: good", taps)], takeaway: claim("Express: wrong", taps) },
      verify: approveExcept("Express: bad", "False thing.", "Express: wrong"),
    });
    const { result } = await make().compareNews("water", articles, "s");
    expect(result.synthesis.keyTakeaway).toBe("");
    expect(result.synthesis.claims.map((c) => [c.text, c.aiWording])).toEqual([["Express: good", undefined], ["Express: bad", ["Express: bad"]]]);
    expect(result.sourcesFound[0]).toMatchObject({ synopsis: "True thing. False thing. Mr. Hinds spoke.", synopsisAiWording: ["False thing."] });
    expect(result.verificationStatus).toBe("verified");
  });

  it("removes descriptions of what an outlet left out", async () => {
    reply({ analyst: { synopsis: "It led with the taps. The outlet does not mention WASA.", toneAngle: "t" } });
    const { result } = await make().compareNews("water", articles, "s");
    expect(result.sourcesFound[0].synopsis).toBe("It led with the taps.");
  });

  it("does not ask the AI to describe an outlet whose article wasn't read", async () => {
    reply();
    readArticles.mockImplementation(async (list) =>
      withText(list).map((a) => (a.source === "Trinidad Express" ? { ...a, basis: "headline", paragraphs: [] } : a)));
    const { result } = await make().compareNews("water", articles, "s");
    expect(result.sourcesFound[0]).toMatchObject({ basis: "headline", toneAngle: "Not assessed", detailsEmphasized: [] });
    expect(chat.mock.calls.filter(([r]) => r.agent === "SourceAnalyst")).toHaveLength(1);
  });

  it("does not offer a result for reuse when some articles had to wait", async () => {
    reply();
    readArticles.mockImplementation(async (list) => withText(list).map((a) => ({ ...a, deferred: true })));
    expect((await make().compareNews("water", articles, "s")).complete).toBe(false);
  });
});
