// @vitest-environment jsdom
/** Opens every screen in every state, and checks each for accessibility problems. */
import { readFileSync } from "node:fs";
import axe from "axe-core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import type { Headlines } from "./lib/api";
import type { NewsComparisonResult } from "./types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const ID = "0b6f1c1e-1111-4222-8333-444455556666";
const LATER = Date.parse("2099-01-21T12:00:00Z");
const headline = (title: string, source: string) => ({ title, source, link: `https://x.test/${title}`, pubDate: "" });
const taps = headline("Taps dry in Arima", "Trinidad Guardian");
const pump = headline("Pump fault leaves Arima dry", "TTT News");

const headlines: Headlines = {
  articles: [taps, pump, headline("Rates to rise", "Trinidad Express")],
  stories: [
    { topic: taps.title, headlines: [taps, pump], more: 1 },
    { topic: "Bridge shut", headlines: [headline("Bridge shut", "CNC3 News"), headline("Closed bridge", "TTT News")], more: 0 },
  ],
  checkedAt: "2026-12-22T20:00:00Z",
  outlets: { expected: 6, notLoaded: ["Wired868"] },
};

const point = { text: "The pump failed", quote: "the pump failed on Monday", sourceName: "TTT News", articleUrl: pump.link, articleTitle: pump.title };
const report = (sourceName: string, basis: "article" | "headline") => ({
  sourceName, headline: "h", publishDate: "", synopsis: "It reports a fault.", toneAngle: "", basis, detailsEmphasized: basis === "article" ? [point] : [],
  articleUrl: pump.link, articlesRead: [{ title: `Report by ${sourceName}`, link: `https://x.test/${sourceName}`, basis }],
});
const fact = (n: number) => ({
  text: `Fact ${n}`,
  cells: [
    { outlet: "TTT News", state: "reported" as const, evidence: point },
    { outlet: "Trinidad Guardian", state: "not_in_article" as const },
    { outlet: "CNC3 News", state: "not_checked" as const },
    { outlet: "Trinidad Express", state: "headline_only" as const },
  ],
});
const result: NewsComparisonResult = {
  topic: "Taps dry in Arima", summary: "Read 2 articles.", lastUpdated: "2026-12-22T20:00:00Z",
  synthesis: { overallAnalysis: "", keyTakeaway: "TTT names the cause.", claims: [{ text: "TTT blames the pump", evidence: [point], unchecked: true }] },
  facts: [1, 2, 3, 4, 5, 6, 7].map(fact),
  sharedArticles: [[{ outlet: "CNC3 News", link: "a" }, { outlet: "Trinidad Guardian", link: "b" }]],
  sourcesFound: [report("TTT News", "article"), report("Trinidad Express", "headline")],
  outletsNotLoaded: ["Wired868"], analysisStatus: "complete", matchedHeadlines: [taps], verificationStatus: "flagged",
  verificationIssues: ["One statement was removed."],
};

const progress = { step: 1, headlines: 210, articles: [{ ...taps, basis: "article" }, pump] };
const running = { topic: result.topic, status: "queued", elapsed: 95_000, expiresAt: null, progress, result: null };
const done = (changes: Partial<NewsComparisonResult> = {}) => ({
  topic: result.topic, status: "completed", elapsed: 0, expiresAt: LATER, progress, result: { ...result, ...changes },
});

let root: Root;
let view: HTMLElement;
/** Replies by the end of the address. A number is an error status, and null never answers. */
let replies: Record<string, unknown>;

beforeEach(() => {
  replies = {};
  localStorage.clear();
  window.scrollTo = () => {};
  document.documentElement.lang = "en";
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    const reply = Object.entries(replies).find(([end]) => url.endsWith(end))?.[1] ?? null;
    if (reply === null) return new Promise(() => {});
    if (typeof reply === "number") return Promise.resolve(new Response("{}", { status: reply }));
    return Promise.resolve(Response.json(reply));
  }));
  view = document.body.appendChild(document.createElement("div"));
  root = createRoot(view);
});
afterEach(() => {
  act(() => root.unmount());
  view.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); });
async function open(path: string) {
  await act(async () => root.render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>));
  await settle();
}
const button = (name: string) => {
  const found = [...view.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent)!.trim() === name);
  if (!found) throw new Error(`No button "${name}"`);
  return found;
};
const press = (name: string) => act(async () => { button(name).focus(); button(name).click(); });
const stored = () => JSON.parse(localStorage.getItem("news_compare_history")!);
const store = (...entries: object[]) => localStorage.setItem("news_compare_history", JSON.stringify(entries));

const LATEST = "/api/news/latest";
const saved = { id: ID, topic: "WASA", summary: "Read 2.", at: "2026-12-22T20:00:00Z", saved: true, until: LATER };
const recent = { ...saved, id: ID.replace("0b", "0c"), topic: "Budget", saved: false };

const SCREENS: [name: string, path: string, replies: Record<string, unknown>, expected: string, history?: object[]][] = [
  ["Today", "/", { [LATEST]: headlines }, "More stories in several outlets"],
  ["Today, loading", "/", {}, "Loading headlines"],
  ["Today, failed", "/", { [LATEST]: 500 }, "couldn't load the headlines"],
  ["Today, nothing shared", "/", { [LATEST]: { ...headlines, stories: [] } }, "No story is in two outlets yet"],
  ["Headlines", "/headlines", { [LATEST]: headlines }, "3 headlines"],
  ["Headlines, no match", "/headlines?q=zzz", { [LATEST]: headlines }, "No headlines match"],
  ["Saved, empty", "/saved", {}, "Nothing here yet"],
  ["Saved", "/saved", {}, "2 comparisons", [saved, recent]],
  ["Saved, from the old interface", "/saved", {}, "Old one", [{ id: "1797973243000", topic: "Old one" }]],
  ["Saved, none saved", "/saved?show=saved", {}, "Nothing saved yet", [recent]],
  ["How it works", "/how-it-works", {}, "Every statement"],
  ["Not found", "/nowhere", {}, ""],
  ["Comparison, loading", `/c/${ID}`, {}, "Loading comparison"],
  ["Comparison, running slowly", `/c/${ID}`, { [ID]: running }, "longer than usual"],
  ["Comparison", `/c/${ID}`, { [ID]: done() }, "Who reported what"],
  ["Comparison, no match", `/c/${ID}`, { [ID]: done({ nothingToCompare: "no_match", sourcesFound: [] }) }, "No recent headlines about"],
  ["Comparison, one outlet", `/c/${ID}`, { [ID]: done({ nothingToCompare: "one_outlet" }) }, "We only found this in"],
  ["Comparison, no AI", `/c/${ID}`, { [ID]: done({ analysisStatus: "unavailable" }) }, "can't compare right now"],
  ["Comparison, failed", `/c/${ID}`, { [ID]: { ...running, status: "failed" } }, "didn't finish"],
  ["Comparison, gone", `/c/${ID}`, { [ID]: 404 }, "no longer available"],
];

it.each(SCREENS)("has no accessibility problems: %s", async (_name, path, answers, expected, history = []) => {
  replies = answers;
  store(...history);
  await open(path);
  expect(view.textContent).toContain(expected);
  expect(view.querySelectorAll("h1")).toHaveLength(1);
  // Closed sections hide their contents from the checks.
  view.querySelectorAll("details").forEach((d) => { d.open = true; });
  const { violations } = await axe.run(document, {
    // jsdom draws nothing. Colours are checked below, from the tokens.
    rules: { "color-contrast": { enabled: false } },
    runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"],
  });
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
}, 20_000);

it("keeps every text colour readable on every background it is used on", () => {
  const css = readFileSync("src/index.css", "utf8");
  const light = (name: string) => {
    const hex = css.match(new RegExp(`--color-${name}: #(\\w{6})`))![1];
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const PAIRS = [
    ["ink", "paper"], ["ink", "field"], ["ink", "marker"], ["muted", "paper"], ["muted", "field"], ["action", "paper"],
    ["action", "field"], ["paper", "action"], ["paper", "action-dark"], ["paper", "ink"], ["paper", "muted"],
  ];
  for (const [text, back] of PAIRS) {
    const [high, low] = [light(text), light(back)].sort((a, b) => b - a);
    expect((high + 0.05) / (low + 0.05), `${text} on ${back}`).toBeGreaterThanOrEqual(4.5);
  }
});

it("saves a comparison and finds it under the saved filter", async () => {
  replies = { [ID]: done() };
  await open(`/c/${ID}`);
  expect(stored()[0]).toMatchObject({ id: ID, saved: false });
  await press("Save");
  expect(stored()[0]).toMatchObject({ id: ID, saved: true, until: LATER });
  expect(view.textContent).toContain("Saved in this browser.");
  expect(document.activeElement).toBe(button("Unsave"));

  act(() => root.unmount());
  root = createRoot(view);
  await open("/saved?show=saved");
  expect(view.textContent).toContain("Link works until 21 January 2099.");
  await press(`Unsave: ${result.topic}`);
  expect(view.textContent).toContain("Nothing saved yet");
  await press("All 1");
  expect(button(`Save: ${result.topic}`)).toBeTruthy();
});

it("says so when the browser blocks saving", async () => {
  replies = { [ID]: done() };
  await open(`/c/${ID}`);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  await press("Save");
  expect(view.textContent).toContain("This browser blocked saving.");
  expect(button("Save")).toBeTruthy();
});

it("keeps the keyboard's place when an entry is removed", async () => {
  store(saved, recent);
  await open("/saved");
  await press("Remove: WASA");
  expect(stored().map((e: { topic: string }) => e.topic)).toEqual(["Budget"]);
  expect(document.activeElement?.textContent).toBe("Removed. 1 comparison.");
});

it("names each box in the grid by its outlet and fact", async () => {
  replies = { [ID]: done() };
  await open(`/c/${ID}`);
  await press("Not in article, Trinidad Guardian: Fact 2");
  expect(button("Not in article, Trinidad Guardian: Fact 2").getAttribute("aria-pressed")).toBe("true");
});

it("keeps the keyboard's place when more facts are shown", async () => {
  replies = { [ID]: done() };
  await open(`/c/${ID}`);
  await press("Show 1 more fact");
  expect(document.activeElement).toBe(button("Show fewer facts"));
});

it("tells a screen reader when the comparison it waited for is ready", async () => {
  replies = { [ID]: running };
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await act(async () => root.render(<MemoryRouter initialEntries={[`/c/${ID}`]}><App /></MemoryRouter>));
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(view.textContent).toContain("Articles we found");
  view.querySelector<HTMLElement>("main ul a")!.focus();
  replies = { [ID]: done() };
  await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
  expect(view.textContent).toContain("The comparison is ready.");
  expect(document.activeElement?.id).toBe("main");
});
