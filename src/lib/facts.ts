import type { EvidencePoint, FactState, SharedArticle } from "../types";

/** `short` fits a box in the grid. `label` and `detail` are the full story. */
export const FACT_STATES: Record<FactState, { short: string; label: string; detail: string }> = {
  reported: { short: "Reported", label: "Reported", detail: "We found these words in its article." },
  not_in_article: {
    short: "Not in article",
    label: "Not in the articles we read",
    detail: "We read its articles in full and didn't find this. It may have covered it elsewhere.",
  },
  published_before: {
    short: "Published before",
    label: "Published before this",
    detail: "Its articles came out before the earliest report of this we found, so nothing was left out.",
  },
  headline_only: {
    short: "Headline only",
    label: "Headline only",
    detail: "We can't read this outlet's articles, and its headlines don't say.",
  },
  not_checked: {
    short: "Not checked",
    label: "Not checked",
    detail: "We couldn't be sure either way. Open its articles to check.",
  },
};

/** Other outlets that published the same text as this article. */
export function sameTextAs(articleUrl: string, outlet: string, shared: SharedArticle[][] = []): string[] {
  const group = shared.find((articles) => articles.some((a) => a.link === articleUrl)) ?? [];
  return [...new Set(group.map((a) => a.outlet))].filter((name) => name !== outlet);
}

/** Every outlet quoted here published the same text, so this is one report and not several agreeing. */
export function isOneText(evidence: EvidencePoint[], shared: SharedArticle[][] = []): boolean {
  if (new Set(evidence.map((e) => e.sourceName)).size < 2) return false;
  return shared.some((group) => evidence.every((e) => group.some((a) => a.link === e.articleUrl)));
}
