import { describe, expect, it } from "vitest";
import type { ReadArticle } from "../../server/services/articleReader";
import type { Fact } from "../types";
import { buildPassages } from "./evidence";
import { checkFacts, decideCells, findSharedArticles, rankFacts, readVerdict, type Verdict } from "./facts";

const NOON = "2026-12-22T12:00:00Z";
const article = (source: string, changes: Partial<ReadArticle> = {}): ReadArticle => ({
  title: `${source} headline`, link: `https://${source}/1`, source, pubDate: NOON, basis: "article",
  paragraphs: ["He denied every claim."], ...changes,
});
const evidence = (source: string) =>
  ({ text: "He denied it", quote: "denied every claim", sourceName: source, articleUrl: `https://${source}/1`, articleTitle: "" });
const reported = (source: string): Verdict => ({ kind: "reported", evidence: evidence(source) });
const absent: Verdict = { kind: "absent" };

/** The box for outlet B when outlet A reported the fact at noon. */
function boxFor(b: Partial<ReadArticle>, verdict: Verdict | undefined, options: { a?: Partial<ReadArticle>; quotedB?: boolean } = {}) {
  const verdicts = new Map([["A", reported("A")]]);
  if (verdict) verdicts.set("B", verdict);
  const fact = { text: "He denied it", evidence: [evidence(options.quotedB ? "B" : "A")] };
  return decideCells(fact, verdicts, [article("A", options.a), article("B", b)])[1];
}

describe("what a box may say", () => {
  it("reported, with its quote", () => {
    expect(boxFor({}, reported("B"))).toEqual({ outlet: "B", state: "reported", evidence: evidence("B") });
  });
  it("reported from a headline alone", () => {
    expect(boxFor({ basis: "headline", paragraphs: [] }, reported("B")).state).toBe("reported");
  });
  it.each([
    ["a second before the first report", "2026-12-22T11:59:59Z", "published_before"],
    ["at the same moment", NOON, "not_in_article"],
    ["a second after", "2026-12-22T12:00:01Z", "not_in_article"],
    ["at the same moment in another time zone", "2026-12-22T08:00:00-04:00", "not_in_article"],
    ["at an unknown time", "", "not_checked"],
  ])("absent from an article published %s", (_when, pubDate, state) => {
    expect(boxFor({ pubDate }, absent).state).toBe(state);
  });
  it("not checked when the only report has no date", () => {
    expect(boxFor({}, absent, { a: { pubDate: "" } }).state).toBe("not_checked");
  });
  it("headline only", () => {
    expect(boxFor({ basis: "headline", paragraphs: [] }, absent).state).toBe("headline_only");
  });
  it.each([
    ["only an excerpt was read", boxFor({ basis: "excerpt" }, absent)],
    ["the check was unsure", boxFor({}, { kind: "unsure" })],
    ["the check didn't answer", boxFor({}, undefined)],
    ["the first pass had quoted this outlet", boxFor({}, absent, { quotedB: true })],
  ])("not checked when %s", (_why, cell) => {
    expect(cell).toEqual({ outlet: "B", state: "not_checked" });
  });

  const two = (extra: Partial<ReadArticle>) =>
    decideCells({ text: "x", evidence: [] }, new Map([["A", reported("A")], ["B", absent]]), [
      article("A"), article("B", { pubDate: "2026-12-21T12:00:00Z" }), article("B", { link: "https://B/2", ...extra }),
    ])[1].state;
  it("claims nothing when an unread headline may report it", () => {
    const box = (title: string) => decideCells(
      { text: "Hinds challenged Rubio to produce evidence", evidence: [] }, new Map([["A", reported("A")], ["B", absent]]),
      [article("A"), article("B")], [{ title, link: "https://B/unread", source: "B", pubDate: NOON }],
    )[1].state;
    expect(box("Hinds challenges Rubio to prove Chinese crime links")).toBe("not_checked");
    expect(box("Carnival bands launch")).toBe("not_in_article");
  });
  it("goes by the outlet's latest article", () => {
    expect(two({})).toBe("not_in_article");
  });
  it("claims nothing when one of its articles couldn't be read", () => {
    expect(two({ basis: "headline", paragraphs: [] })).toBe("not_checked");
  });
  it("claims nothing on timing when an undated report may have been first", () => {
    const cells = decideCells({ text: "x", evidence: [] }, new Map([["A", reported("A")], ["B", absent], ["C", reported("C")]]), [
      article("A"), article("B", { pubDate: "2026-12-21T12:00:00Z" }), article("C", { pubDate: "" }),
    ]);
    expect(cells[1].state).toBe("not_checked");
  });
});

it("believes a report only when its quote is in the article", () => {
  const own = buildPassages([article("B")]);
  const raw = { id: "F1", passageId: "E2", quote: "denied every claim", verdict: "reported" };
  expect(readVerdict(raw, "He denied it", own).kind).toBe("reported");
  expect(readVerdict({ ...raw, quote: "admitted every claim" }, "He denied it", own).kind).toBe("unsure");
  expect(readVerdict({ ...raw, verdict: "partly" }, "He denied it", own).kind).toBe("unsure");
  expect(readVerdict(undefined, "He denied it", own).kind).toBe("unsure");
});

it("drops facts that repeat, name an outlet or have no real quote", () => {
  const citations = [{ passageId: "E2", quote: "denied every claim" }];
  const facts = checkFacts([
    { text: "He denied it", citations }, { text: "He denied it", citations },
    { text: "The Guardian says he denied it", citations },
    { text: "He confessed", citations: [{ passageId: "E2", quote: "confessed to everything" }] }, null,
  ], buildPassages([article("B")]));
  expect(facts.map((f) => f.text)).toEqual(["He denied it"]);
});

describe("shared text", () => {
  const words = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `word${from + i}`).join(" ");
  const a = article("A", { paragraphs: [words(0, 200)] });

  it("spots a copy despite a new opening, case and punctuation", () => {
    const copy = article("B", { paragraphs: ["Our reporter writes:", words(0, 200).replace(/ /g, ", ").toUpperCase()] });
    expect(findSharedArticles([a, copy, article("C", { paragraphs: [words(500, 700)] })])).toEqual([
      [{ outlet: "A", link: "https://A/1" }, { outlet: "B", link: "https://B/1" }],
    ]);
  });
  it("joins three copies into one group", () => {
    const copies = ["B", "C"].map((s) => article(s, { paragraphs: a.paragraphs }));
    expect(findSharedArticles([a, ...copies]).map((g) => g.map((x) => x.outlet))).toEqual([["A", "B", "C"]]);
  });
  it("ignores a shared statement, short items and one outlet's own repeats", () => {
    const quoting = article("B", { paragraphs: [words(0, 60), words(300, 450)] });
    expect(findSharedArticles([a, quoting])).toEqual([]);
    expect(findSharedArticles([article("A"), article("B")])).toEqual([]);
    expect(findSharedArticles([a, { ...a, link: "https://A/2" }])).toEqual([]);
  });
  it("counts copies once when ranking, and drops facts nobody reported", () => {
    const fact = (text: string, ...sources: string[]): Fact =>
      ({ text, cells: sources.map((s) => ({ outlet: s, state: "reported", evidence: evidence(s) })) });
    const none: Fact = { text: "none", cells: [{ outlet: "A", state: "not_checked" }] };
    const shared = [[{ outlet: "A", link: "https://A/1" }, { outlet: "B", link: "https://B/1" }]];
    expect(rankFacts([fact("copied", "A", "B"), none, fact("separate", "A", "C")], shared).map((f) => f.text)).toEqual(["separate", "copied"]);
  });
});
