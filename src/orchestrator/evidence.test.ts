import { expect, it } from "vitest";
import { buildPassages, checkClaims, checkFindings, findQuote, omissionCandidates } from "./evidence";

const passages = buildPassages([{
  title: "Visas revoked", link: "https://g/1", source: "Trinidad Guardian", pubDate: "", basis: "article",
  paragraphs: ["Hinds said: \u201CI did nothing wrong\u201D \u2014 and denied every claim."],
}]);

it("accepts a real quote despite different quote marks or case, and returns the original text", () => {
  expect(findQuote('"I DID nothing wrong" - and denied', passages[1].text)).toBe("I did nothing wrong\u201D \u2014 and denied");
});

it("drops findings with invented quotes, unknown passages or no quote", () => {
  const finding = (passageId: string, quote?: string) => ({ text: "Point", passageId, quote });
  expect(checkFindings([
    finding("E2", "denied every claim"), finding("E2", "confessed to everything"),
    finding("E9", "denied every claim"), finding("E1", "denied every claim"), finding("E2"), null,
  ], passages)).toEqual([
    { text: "Point", quote: "denied every claim", sourceName: "Trinidad Guardian", articleUrl: "https://g/1", articleTitle: "Visas revoked" },
  ]);
});

it("shortens long quotes", () => {
  const text = Array.from({ length: 40 }, (_, i) => `w${i}`).join(" ");
  expect(findQuote(text, text)!.split(" ")).toHaveLength(25);
});

it("does not blame an outlet for missing something published after its own articles", () => {
  const article = (source: string, pubDate: string) =>
    ({ title: source, link: source, source, pubDate, basis: "article" as const, paragraphs: [`${source} text`] });
  const all = buildPassages([
    article("Early", "2026-12-21T12:00:00Z"), article("Late", "2026-12-22T12:00:00Z"), article("Undated", ""),
  ]);
  expect(omissionCandidates(all, "Early")).toEqual([]);
  expect(omissionCandidates(all, "Late").map((p) => p.source)).toEqual(["Early"]);
  expect(omissionCandidates(all, "Undated")).toEqual([]);
});

it("drops claims that don't quote every outlet they speak for", () => {
  const article = (source: string, text: string) =>
    ({ title: "Headline here now", link: source, source, pubDate: "", basis: "article" as const, paragraphs: [text] });
  const all = buildPassages([
    article("CNC3 News", "He was sent on leave today."), article("Trinidad Guardian", "His visa was revoked on Monday."),
  ]);
  const cnc3 = { passageId: "E2", quote: "sent on leave" };
  const guardian = { passageId: "E4", quote: "visa was revoked" };
  const kept = checkClaims([
    { text: "CNC3 reports the leave, while the Guardian reports the visa", citations: [cnc3, guardian] },
    { text: "CNC3 and the Guardian report the leave", citations: [cnc3] },
    { text: "All three outlets agree he was sent on leave", citations: [cnc3, guardian] },
    { text: "The CNC3 article and other outlets report it", citations: [cnc3] },
    { text: "He was sent on leave", citations: [cnc3] },
  ], all);
  expect(kept.map((c) => c.text)).toEqual(["CNC3 reports the leave, while the Guardian reports the visa"]);
  expect(kept[0].evidence.map((e) => e.sourceName)).toEqual(["CNC3 News", "Trinidad Guardian"]);
});
