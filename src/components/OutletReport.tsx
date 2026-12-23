import { formatDate } from "../lib/format";
import type { NewsSourceReport, TextBasis } from "../types";
import ArticleLink from "./ArticleLink";
import { AiText, EvidenceList, Unchecked } from "./Evidence";
import { OutletName } from "./OutletMark";

const BASIS: Record<TextBasis, string> = {
  article: "Article read",
  excerpt: "Short excerpt read",
  headline: "Headline only",
};

export default function OutletReport({ report }: { report: NewsSourceReport }) {
  const sections = [
    { title: "What it emphasised", points: report.detailsEmphasized },
    { title: "Not mentioned in the articles we read", points: report.detailsOmittedOrDownplayed ?? [] },
  ];

  return (
    <article className="flex flex-wrap gap-x-12 gap-y-5 border-t border-line py-6">
      <div className="min-w-0 flex-[1_1_18rem]">
        <h3 className="text-lg">
          <OutletName name={report.sourceName} />
        </h3>
        <p className="mt-1 text-[15px] text-muted">Latest: {formatDate(report.publishDate)}</p>
        <ul className="mt-3 space-y-3">
          {report.articlesRead.map((article) => (
            <li key={article.link} className="text-lg leading-snug">
              <ArticleLink href={article.link}>{article.title}</ArticleLink>
              <p className="font-sans text-[15px] text-muted">{BASIS[article.basis]}</p>
            </li>
          ))}
        </ul>
      </div>
      <div className="min-w-0 flex-[2_1_26rem]">
        <p className="max-w-[68ch]">
          {report.basis === "headline"
            ? "We can't read this outlet's articles, so only its headlines are listed."
            : <AiText text={report.synopsis} aiWording={report.synopsisAiWording} />}
          {report.synopsisUnchecked && <Unchecked />}
        </p>
        {sections.map(
          ({ title, points }) =>
            points.length > 0 && (
              <div key={title} className="mt-5">
                <h4 className="mb-2 font-bold">{title}</h4>
                <EvidenceList items={points.map((point) => ({ text: point.text, evidence: [point], aiWording: point.aiWording, unchecked: point.unchecked }))} />
              </div>
            ),
        )}
      </div>
    </article>
  );
}
