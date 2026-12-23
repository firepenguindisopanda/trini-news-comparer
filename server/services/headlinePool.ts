/** The headlines comparisons search: the latest check, plus the last two days. */

import { outletsNotLoaded } from "../../src/lib/outlets.js";
import type { ScrapedArticle } from "../../src/types.js";
import { KeptEntries } from "./keepForDays.js";

type KeptHeadline = ScrapedArticle & { seenAt: number };

export interface HeadlinePool {
  /** Latest check first, then older headlines, newest first. */
  articles: ScrapedArticle[];
  /** Outlets that gave nothing in the latest check, even if older headlines were kept. */
  notLoaded: string[];
}

const kept = new KeptEntries<KeptHeadline>("headlines:kept:v1");

export async function keepHeadlines(articles: ScrapedArticle[]): Promise<void> {
  const seenAt = Date.now();
  await kept.keep(Object.fromEntries(articles.map((a) => [a.link, { ...a, seenAt }])));
}

export async function buildPool(current: ScrapedArticle[]): Promise<HeadlinePool> {
  const links = new Set(current.map((a) => a.link));
  const older = Object.values(await kept.all())
    .filter((a) => !links.has(a.link))
    .sort((a, b) => b.seenAt - a.seenAt)
    .map(({ seenAt: _, ...article }) => article);
  return { articles: [...current, ...older], notLoaded: outletsNotLoaded(current) };
}
