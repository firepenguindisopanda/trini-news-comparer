import { expect, it } from "vitest";
import { buildPassages, checkClaims, checkFindings, claimsAbsence, findQuote, withoutAbsence } from "./evidence";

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
    { text: "CNC3 News names the magistrate, while the Trinidad Guardian names the magistrate.", citations: [cnc3, guardian] },
  ], all);
  expect(kept.map((c) => c.text)).toEqual(["CNC3 reports the leave, while the Guardian reports the visa"]);
  expect(kept[0].evidence.map((e) => e.sourceName)).toEqual(["CNC3 News", "Trinidad Guardian"]);
});

it.each([
  "CNC3 News and TTT News do not report any denial.",
  "Only the Guardian mentions the embassy.",
  "CNC3 News and TTT News report only the leave directive.",
  "TTT doesn\u2019t mention Hinds.",
  "The Express makes no mention of the visa.",
  "TV6 did not mention the visa.",
  "The Guardian's coverage omits the leave.",
  "The denial was not mentioned by CNC3.",
  "The outlet failed to name the source.",
  "TTT News says nothing about the embassy.",
  "The Trinidad Express provides only a headline.",
  "TTT News relies on a press release without quoting US officials.",
  "The Express says Hosein backs it, a view not present in the Trinidad Guardian or CNC3 News articles.",
  "TTT News attributes the announcement solely to the US.",
])("spots a claim that an outlet left something out: %s", (text) => {
  expect(claimsAbsence(text)).toBe(true);
  expect(withoutAbsence(text)).toBeNull();
});

it.each([
  "The Guardian reports that police did not respond.",
  "TTT News reports no injuries.",
  "The Express reports Hinds did not mention the visa in Parliament.",
  "CNC3 says he is the only magistrate named, while TTT names two men.",
])("leaves reported facts alone: %s", (text) => {
  expect(withoutAbsence(text)).toBe(text);
});

it("keeps the reported fact when only half the claim is about an absence", () => {
  const denial = "The Guardian reports that his attorneys denied any wrongdoing.";
  expect(withoutAbsence("The Guardian reports that his attorneys denied any wrongdoing, while CNC3 News and TTT News do not report any denial.")).toBe(denial);
  expect(withoutAbsence("While CNC3 and TTT do not mention it, the Guardian reports that his attorneys denied any wrongdoing.")).toBe(denial);
});

it("drops the quotes that came with the removed half", () => {
  const article = (source: string, text: string) =>
    ({ title: "Headline here now", link: source, source, pubDate: "", basis: "article" as const, paragraphs: [text] });
  const all = buildPassages([
    article("CNC3 News", "He was sent on leave today."), article("Trinidad Guardian", "He denies any wrongdoing."),
  ]);
  const [claim] = checkClaims([{
    text: "The Guardian reports a denial, while CNC3 does not mention one.",
    citations: [{ passageId: "E4", quote: "denies any wrongdoing" }, { passageId: "E2", quote: "sent on leave" }],
  }], all);
  expect(claim.text).toBe("The Guardian reports a denial.");
  expect(claim.evidence.map((e) => e.sourceName)).toEqual(["Trinidad Guardian"]);
});

it("keeps the whole of an article that arrives as one long paragraph", () => {
  const text = Array.from({ length: 90 }, (_, i) => `Sentence number ${i} says something new about it.`).join(" ");
  const article = { title: "Long", link: "https://c/1", source: "CNC3 News", pubDate: "", basis: "article" as const, paragraphs: [text] };
  const body = (max?: number) => buildPassages([article], max).filter((p) => p.kind === "text").map((p) => p.text);
  expect(body(Infinity).join(" ")).toBe(text);
  expect(Math.max(...body(Infinity).map((t) => t.length))).toBeLessThanOrEqual(800);
  expect(body().join(" ").length).toBeGreaterThan(3000);
});
