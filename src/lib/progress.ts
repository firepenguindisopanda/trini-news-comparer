import type { ComparisonProgress } from "../types";
import { plural } from "./format";

const STEPS = [
  { title: "Find related headlines", detail: "From the last two days of headlines" },
  { title: "Read the articles", detail: "Up to three per outlet, at the pace each site asks for" },
  { title: "Compare what they say", detail: "Every statement needs a quote from each outlet it names" },
  { title: "Check each statement", detail: "A second look for claims the articles don't support" },
];

export interface Step {
  title: string;
  detail: string;
  state: "done" | "now" | "next";
}

/** The four steps, with counts from the server in place of the description once it has them. */
export function describeSteps({ step, headlines, articles }: ComparisonProgress): Step[] {
  const outlets = new Set(articles.map((a) => a.source)).size;
  const finished = articles.filter((a) => a.basis).length;
  const read = articles.filter((a) => a.basis && a.basis !== "headline").length;

  const counts = [
    step > 0
      ? `Found ${plural(articles.length, "article")} from ${plural(outlets, "outlet")}`
      : headlines !== null && `Searching ${plural(headlines, "headline")}`,
    step > 1 ? `Read ${read} of ${plural(articles.length, "article")}` : step === 1 && `${finished} of ${articles.length} done`,
  ];
  return STEPS.map(({ title, detail }, i) => ({
    title,
    detail: counts[i] || detail,
    state: i < step ? "done" : i === step ? "now" : "next",
  }));
}
