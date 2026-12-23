import type { ScrapedArticle } from "../types";

export function countByOutlet(articles: ScrapedArticle[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { source } of articles) counts.set(source, (counts.get(source) ?? 0) + 1);
  return counts;
}

export function filterHeadlines(
  articles: ScrapedArticle[],
  { outlet, query }: { outlet: string; query: string },
): ScrapedArticle[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return articles.filter((article) => {
    const title = article.title.toLowerCase();
    return (!outlet || article.source === outlet) && words.every((word) => title.includes(word));
  });
}
