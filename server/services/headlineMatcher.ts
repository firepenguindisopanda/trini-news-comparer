/** Matching headlines by their words, with no AI. */

import type { ScrapedArticle } from "../../src/types.js";

const IGNORED = new Set([
  "the", "and", "for", "with", "from", "about", "into", "that", "this",
  "are", "was", "were", "has", "have", "news", "trinidad", "tobago",
]);

function keywords(text: string): Set<string> {
  const words: string[] = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return new Set(words.filter((w) => w.length > 2 && !IGNORED.has(w)));
}

export function groupBySource<T extends { source: string }>(articles: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const article of articles) groups.set(article.source, [...(groups.get(article.source) ?? []), article]);
  return groups;
}

/** Take articles from each source in turn, so no outlet crowds out the others. */
export function balanceBySource(articles: ScrapedArticle[], limit: number): ScrapedArticle[] {
  const queues = [...groupBySource(articles).values()];
  const picked: ScrapedArticle[] = [];
  for (let i = 0; picked.length < Math.min(limit, articles.length); i++) {
    for (const queue of queues) if (queue[i] && picked.length < limit) picked.push(queue[i]);
  }
  return picked;
}

/** Do two headlines share most of their words? Finds the same story, or the same article in two outlets. */
export function similarTitles(a: string, b: string): boolean {
  const [first, second] = [keywords(a), keywords(b)];
  const common = [...first].filter((word) => second.has(word)).length;
  return common >= 2 && common / Math.min(first.size, second.size) >= 0.6;
}

/** Headlines sharing at least two keywords with the topic (or its only one). */
export function matchHeadlines(topic: string, articles: ScrapedArticle[]): ScrapedArticle[] {
  const wanted = keywords(topic);
  if (wanted.size === 0) return [];
  const required = Math.min(2, wanted.size);

  return articles
    .map((article) => {
      const title = keywords(article.title);
      return { article, hits: [...wanted].filter((w) => title.has(w)).length };
    })
    .filter(({ hits }) => hits >= required)
    .sort((a, b) => b.hits - a.hits)
    .map(({ article }) => article);
}
