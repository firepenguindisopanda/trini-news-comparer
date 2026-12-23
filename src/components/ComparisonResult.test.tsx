import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { NewsComparisonResult } from "../types";
import ComparisonResult from "./ComparisonResult";

const point = {
  text: "Leave started at once",
  quote: "with immediate effect",
  sourceName: "TTT News",
  articleUrl: "https://example.test/a",
  articleTitle: "Sent on leave",
};

const base: NewsComparisonResult = {
  topic: "Magistrate on leave",
  summary: "Read 1 article.",
  lastUpdated: "2026-12-22T20:44:34Z",
  synthesis: { overallAnalysis: "", keyTakeaway: "", claims: [{ text: "TTT reports leave", evidence: [point] }] },
  sourcesFound: [
    {
      sourceName: "Trinidad Express",
      headline: "Alleged ties",
      publishDate: "",
      synopsis: "raw synopsis",
      toneAngle: "Not assessed",
      detailsEmphasized: [],
      detailsOmittedOrDownplayed: [],
      basis: "headline",
      articlesRead: [{ title: "Alleged ties", link: "https://example.test/b", basis: "headline" }],
    },
  ],
  outletsNotLoaded: [],
  analysisStatus: "complete",
  matchedHeadlines: [],
  verificationStatus: "verified",
  verificationIssues: [],
};

const render = (changes: Partial<NewsComparisonResult> = {}) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ComparisonResult id="id" result={{ ...base, ...changes }} expiresAt={null} />
    </MemoryRouter>,
  );

describe("ComparisonResult", () => {
  it("shows each statement with its quote and article link", () => {
    const html = render();
    expect(html).toContain("TTT reports leave");
    expect(html).toContain("with immediate effect");
    expect(html).toContain('href="https://example.test/a"');
  });
  it("says when only headlines could be used", () => {
    expect(render()).toContain("only its headlines are listed");
  });
  it("only mentions the second check when it didn't pass", () => {
    expect(render()).not.toContain("second check");
    expect(render({ verificationStatus: "not_checked" })).toContain("haven&#x27;t had a second check");
    expect(render({ verificationStatus: "flagged", verificationIssues: ["Claim 2 is loose"] })).toContain("Claim 2 is loose");
  });
  it("shows headlines and no analysis when the AI is unavailable", () => {
    const html = render({
      analysisStatus: "unavailable",
      summary: "AI analysis is temporarily unavailable.",
      matchedHeadlines: [{ title: "Real headline", link: "https://example.test/c", pubDate: "", source: "CNC3 News" }],
    });
    expect(html).toContain("Real headline");
    expect(html).not.toContain("TTT reports leave");
  });
  it("offers another try when the AI is unavailable", () => {
    expect(render({ analysisStatus: "unavailable" })).toContain("Try again");
  });
  it("lets the reader change a topic nobody covered", () => {
    const html = render({ nothingToCompare: "no_match", sourcesFound: [], topic: "Purple elephants" });
    expect(html).toContain("No recent headlines about “Purple elephants”");
    expect(html).toContain('value="Purple elephants"');
    expect(html).toContain('href="/headlines"');
  });
  it("names the only outlet, with a link to read it", () => {
    const [report] = base.sourcesFound;
    const html = render({ nothingToCompare: "one_outlet", sourcesFound: [{ ...report, articleUrl: "https://example.test/b" }] });
    expect(html).toContain("We only found this in Express");
    expect(html).toContain("Read it");
    expect(html).toContain("Check again");
    expect(html).not.toContain("AI wrote");
    const read = render({ nothingToCompare: "one_outlet", sourcesFound: [{ ...report, basis: "article" }] });
    expect(read).toContain("With one outlet there is no second check");
  });
  it("marks an unchecked statement beside it", () => {
    expect(render()).not.toContain("second check");
    const [claim] = base.synthesis.claims;
    const html = render({
      verificationStatus: "flagged",
      synthesis: { ...base.synthesis, claims: [{ ...claim, unchecked: true }, { ...claim, text: "Another" }] },
    });
    expect(html.match(/second check/g)).toHaveLength(1);
  });
  it("labels only the wording the articles don't back up", () => {
    expect(render()).not.toContain("AI wording");
    const [claim] = base.synthesis.claims;
    const labelled = (aiWording: string[]) => render({
      synthesis: { ...base.synthesis, claims: [{ ...claim, text: "TTT quotes Senator Walker on it", aiWording }] },
    });
    const html = labelled(["Senator Walker"]);
    expect(html).toMatch(/TTT quotes <span><span class="underline[^>]*>Senator Walker<\/span>/);
    expect(html).toContain("We couldn&#x27;t find support for them");
    // Never lose the label because the wording was changed on the way.
    expect(labelled(["Something else"])).toMatch(/underline[^>]*>TTT quotes Senator Walker on it</);
  });
  it("names outlets whose coverage couldn't be looked for", () => {
    expect(render({ outletsNotLoaded: ["CNC3 News", "Wired868"] })).toContain("CNC3 News and Wired868 couldn&#x27;t be reached");
    expect(render()).not.toContain("be reached");
  });
  it("offers a rerun only once the outlets may have moved on", () => {
    expect(render({ lastUpdated: new Date().toISOString() })).not.toContain("Run again");
    expect(render({ lastUpdated: "2020-01-01T00:00:00Z" })).toContain("Run again");
  });
  it("asks search engines to stay away", () => {
    expect(render()).toContain('name="robots" content="noindex"');
  });
  describe("the grid", () => {
    const fact = (n: number) => ({
      text: `Fact ${n}`,
      cells: [
        { outlet: "TTT News", state: "reported" as const, evidence: point },
        { outlet: "Trinidad Express", state: "headline_only" as const },
        { outlet: "CNC3 News", state: "not_in_article" as const },
      ],
    });
    it("shows each outlet's answer in words, with the first quote open", () => {
      const html = render({ facts: [fact(1)] });
      for (const text of ["Who reported what", "Fact 1", "Headline only", "Not in the articles we read", "with immediate effect"]) {
        expect(html).toContain(text);
      }
    });
    it("keeps the seventh fact and beyond behind a button", () => {
      const html = render({ facts: [1, 2, 3, 4, 5, 6, 7, 8].map(fact) });
      expect(html).toContain("Show 2 more facts");
      expect(html).not.toContain("Fact 7");
    });
    it("counts a copied article as one report", () => {
      const copy = { ...point, sourceName: "CNC3 News", articleUrl: "https://example.test/copy" };
      const html = render({
        facts: [{ text: "Leave", cells: [point, copy].map((e) => ({ outlet: e.sourceName, state: "reported" as const, evidence: e })) }],
        sharedArticles: [[{ outlet: "TTT News", link: point.articleUrl }, { outlet: "CNC3 News", link: copy.articleUrl }]],
      });
      expect(html).toContain("TTT News and CNC3 News published the same article");
      expect(html).toContain("Same text as CNC3 News, so count these as one report.");
    });
    it("still opens results stored before it existed", () => {
      expect(render()).toContain("What the outlets reported");
      expect(render()).not.toContain("Who reported what");
    });
  });
  it("explains itself when there are no statements", () => {
    const html = render({ synthesis: { overallAnalysis: "Only one outlet found.", keyTakeaway: "", claims: [] } });
    expect(html).toContain("Only one outlet found.");
  });
});
