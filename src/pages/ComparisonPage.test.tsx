import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import type { ComparisonState } from "../lib/followComparison";
import type { ComparisonProgress } from "../types";
import { ComparisonView } from "./ComparisonPage";

const render = (state: ComparisonState) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ComparisonView id="id" state={state} />
    </MemoryRouter>,
  ).replaceAll("&#x27;", "'");

const progress: ComparisonProgress = {
  step: 1,
  headlines: 210,
  articles: [
    { title: "Taps dry", link: "https://e/1", source: "Trinidad Express", basis: "headline" },
    { title: "Pump fixed", link: "https://g/1", source: "Trinidad Guardian", basis: "article" },
    { title: "WASA replies", link: "https://g/2", source: "Trinidad Guardian" },
  ],
};
const running = (change = {}) =>
  render({ status: "running", topic: "WASA", elapsed: 5_000, offline: false, progress, ...change });

it("shows real counts and links to each article while it runs", () => {
  const html = running();
  for (const text of ["Found 3 articles from 2 outlets", "2 of 3 done", 'href="https://g/1"', "Headline only", "Waiting to be read"]) {
    expect(html).toContain(text);
  }
  expect(html).not.toContain("%");
});

it("shows the first step before anything is found", () => {
  const html = running({ progress: { step: 0, headlines: 210, articles: [] } });
  expect(html).toContain("Searching 210 headlines");
  expect(html).not.toContain("Articles we found");
});

it("offers the headlines only after 90 seconds", () => {
  expect(running({ elapsed: 90_000 })).not.toContain("longer than usual");
  const slow = running({ elapsed: 90_001 });
  expect(slow).toContain("longer than usual");
  expect(slow).toContain('href="/headlines"');
});

it("says when contact is lost", () => {
  expect(running({ offline: true })).toContain("lost contact with the server");
});

it("explains a comparison that failed, is gone, or can't be reached", () => {
  const failed = render({ status: "failed", topic: "WASA" });
  expect(failed).toContain("This comparison didn't finish");
  expect(failed).toContain("Run it again");
  expect(render({ status: "missing" })).toContain("no longer available");
  expect(render({ status: "unreachable" })).toContain("We can't reach the server");
});
