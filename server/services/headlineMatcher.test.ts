import { expect, it } from "vitest";
import { balanceBySource } from "./headlineMatcher";

it("gives every source a share of the limit", () => {
  const make = (source: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({ title: `${source}${i}`, link: `${source}${i}`, pubDate: "", source }));
  const picked = balanceBySource([...make("A", 50), ...make("B", 2), ...make("C", 1)], 6);
  expect(picked.map((a) => a.title)).toEqual(["A0", "B0", "C0", "A1", "B1", "A2"]);
});
