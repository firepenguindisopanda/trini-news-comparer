import { useStartComparison } from "../hooks/useStartComparison";
import { formatDate } from "../lib/format";
import type { ScrapedArticle } from "../types";
import ArticleLink from "./ArticleLink";
import { Button } from "./Button";
import { OutletMark } from "./OutletMark";

/** Real headlines, each with a link to its article and, optionally, a compare button. */
export default function HeadlineList({
  articles,
  canCompare = true,
}: {
  articles: ScrapedArticle[];
  canCompare?: boolean;
}) {
  const { start, startingTopic, error } = useStartComparison();

  return (
    <>
      <p role="alert" className="mb-3 font-semibold text-action empty:hidden">
        {error?.message}
      </p>
      <ul>
        {articles.map((article) => {
          const starting = startingTopic === article.title;
          return (
            <li
              key={`${article.source} ${article.link}`}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line py-3"
            >
              <OutletMark name={article.source} />
              <div className="min-w-0 flex-[1_1_15rem] text-xl leading-snug">
                <ArticleLink href={article.link}>{article.title}</ArticleLink>
                <p className="font-sans text-[15px] text-muted">
                  {article.source}, {formatDate(article.pubDate)}
                </p>
              </div>
              {canCompare && (
                <Button
                  variant="outline"
                  aria-disabled={startingTopic !== null}
                  aria-label={`Compare: ${article.title}`}
                  onClick={() => startingTopic === null && start(article.title)}
                >
                  {starting ? "Starting…" : "Compare"}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
