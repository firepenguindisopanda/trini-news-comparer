import type { EvidencePoint } from "../types";
import ArticleLink from "./ArticleLink";
import { OutletMark } from "./OutletMark";

/** An outlet's exact words, linked to the article they came from. */
export function Quote({ point }: { point: EvidencePoint }) {
  return (
    <div className="flex gap-2.5">
      <OutletMark name={point.sourceName} />
      <div className="min-w-0">
        <span className="sr-only">{point.sourceName}: </span>
        <q className="box-decoration-clone bg-marker px-0.5 font-outlet text-lg leading-relaxed">{point.quote}</q>
        <p className="text-[15px]">
          <ArticleLink href={point.articleUrl}>{point.articleTitle}</ArticleLink>
        </p>
      </div>
    </div>
  );
}

/** Sits with the wording it is about, never as a warning for the whole page. */
export function Unchecked() {
  return (
    <span className="mt-1 block text-[15px] font-normal">
      This hasn't had a second check. Read the outlet's own words before relying on it.
    </span>
  );
}

/** Statements that open to show the quotes behind them. */
export function EvidenceList({ items }: { items: { text: string; evidence: EvidencePoint[]; unchecked?: boolean }[] }) {
  return (
    <ul className="border-b border-line">
      {items.map(({ text, evidence, unchecked }) => (
        <li key={text} className="border-t border-line">
          <details>
            <summary className="py-3.5 text-[17px] font-semibold">
              {text}
              <span className="mt-1 block text-[15px] font-normal text-muted">
                {[...new Set(evidence.map((e) => e.sourceName))].join(", ")}
              </span>
              {unchecked && <Unchecked />}
            </summary>
            <div className="space-y-4 pb-5">
              {evidence.map((point) => (
                <Quote key={`${point.sourceName} ${point.quote}`} point={point} />
              ))}
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}
