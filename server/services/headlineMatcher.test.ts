import { expect, it } from "vitest";
import { balanceBySource, similarTitles } from "./headlineMatcher";

it("gives every source a share of the limit", () => {
  const make = (source: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({ title: `${source}${i}`, link: `${source}${i}`, pubDate: "", source }));
  const picked = balanceBySource([...make("A", 50), ...make("B", 2), ...make("C", 1)], 6);
  expect(picked.map((a) => a.title)).toEqual(["A0", "B0", "C0", "A1", "B1", "A2"]);
});

it.each([
  ["Santa and statistics", "Santa And Statistics", true],
  ["Marijuana worth $22,000 seized in Pinto", "Cannabis Valued At $22,000 Seized In Pinto District", true],
  ["Santa and statistics", "Homeowners deliver Christmas cheer", false],
  ["Hinds challenges Rubio to prove Chinese crime links", "Chinese Embassy rejects US claims", false],
])("compares headlines by their words: %s / %s", (a, b, expected) => {
  expect(similarTitles(a, b)).toBe(expected);
});
