import { describe, expect, it } from "vitest";
import { formatDate, formatDay, listWords, plural } from "./format";
import { countByOutlet, filterHeadlines } from "./headlines";
import { parseHistory, withEntry, withoutEntry } from "./history";
import { findOutlet, outletsNotLoaded } from "./outlets";

const ID = "0b6f1c1e-1111-4222-8333-444455556666";
const article = (title: string, source: string) => ({ title, source, link: title, pubDate: "" });

describe("formatDate", () => {
  it("shows Trinidad time whatever the reader's zone", () => {
    expect(formatDate("2026-12-22T00:45:26.000Z")).toBe("21 December, 8:45 pm");
  });
  it("says so when there is no usable date", () => {
    expect(formatDate("")).toBe("Date not given");
    expect(formatDate(undefined)).toBe("Date not given");
    expect(formatDate("soon")).toBe("Date not given");
  });
  it("writes days and lists for reading", () => {
    expect(formatDay(Date.parse("2027-01-22T01:00:00Z"))).toBe("21 January 2027");
    expect([[], ["A"], ["A", "B"], ["A", "B", "C"]].map(listWords)).toEqual(["", "A", "A and B", "A, B and C"]);
  });
  it("counts in words", () => {
    expect([plural(1, "headline"), plural(0, "headline")]).toEqual(["1 headline", "0 headlines"]);
  });
});

describe("history", () => {
  it("keeps entries saved by the old interface, without a link", () => {
    const old = [{ id: "1797973243000", topic: "WASA", timestamp: "4:00 PM Dec 22", summarySnapshot: "Found 2" }];
    const [entry] = parseHistory(JSON.stringify(old));
    expect(entry).toMatchObject({ id: null, topic: "WASA", summary: "Found 2" });
    expect(formatDate(entry.at)).not.toBe("Date not given");
  });
  it("survives damaged storage", () => {
    expect(parseHistory("{oops")).toEqual([]);
    expect(parseHistory('{"a":1}')).toEqual([]);
    expect(parseHistory('[null, 3, {"id":"x"}]')).toEqual([]);
    expect(parseHistory(null)).toEqual([]);
  });
  it("keeps one entry per topic, newest first, and a limited number", () => {
    const entry = (topic: string) => ({ id: null, topic, summary: "", at: "" });
    const list = withEntry([entry("a"), entry("Budget")], entry("budget"));
    expect(list.map((e) => e.topic)).toEqual(["budget", "a"]);
    const many = Array.from({ length: 30 }, (_, i) => entry(`t${i}`));
    expect(withEntry(many, entry("new"))).toHaveLength(20);
    expect(withoutEntry(list, entry("A")).map((e) => e.topic)).toEqual(["budget"]);
  });
  it("keeps saved entries past the limit, and beside a newer one on the same topic", () => {
    const entry = (n: number, topic: string, saved?: boolean) => ({ id: ID.slice(0, -2) + (n + 10), topic, summary: "", at: "", saved });
    let list = withEntry([], entry(0, "Budget", true));
    for (let i = 1; i <= 25; i++) list = withEntry(list, entry(i, i === 1 ? "budget" : `t${i}`));
    expect(list).toHaveLength(21);
    expect(list.at(-1)).toMatchObject({ topic: "Budget", saved: true });
    // Opening it again keeps it saved.
    expect(withEntry(list, entry(0, "Budget"))[0]).toMatchObject({ topic: "Budget", saved: true });
    expect(withEntry(list, entry(0, "Budget", false))[0].saved).toBe(false);
    expect(parseHistory(JSON.stringify(list))).toEqual(list);
  });
});

describe("headline filters", () => {
  const articles = [article("Water supply restored", "TTT News"), article("Water rates rise", "Wired868")];
  it("counts every outlet present", () => {
    expect([...countByOutlet(articles)]).toEqual([["TTT News", 1], ["Wired868", 1]]);
  });
  it("matches all words and the outlet", () => {
    expect(filterHeadlines(articles, { outlet: "", query: "RISE water" })).toEqual([articles[1]]);
    expect(filterHeadlines(articles, { outlet: "TTT News", query: "water" })).toEqual([articles[0]]);
    expect(filterHeadlines(articles, { outlet: "", query: "  " })).toHaveLength(2);
  });
});

it("names outlets that gave nothing, but not the one that closed", () => {
  expect(outletsNotLoaded([article("a", "Trinidad Express"), article("b", "TTT News")])).toEqual([
    "Trinidad Guardian", "CNC3 News", "TV6 News", "Wired868",
  ]);
});

it("gives unknown outlets a mark instead of failing", () => {
  expect(findOutlet("Loop News").code).toBe("LO");
});
