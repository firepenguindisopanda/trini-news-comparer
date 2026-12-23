import { useState } from "react";
import { FACT_STATES, sameTextAs } from "../lib/facts";
import { plural } from "../lib/format";
import { findOutlet } from "../lib/outlets";
import type { Fact, FactCell, NewsSourceReport, SharedArticle } from "../types";
import ArticleLink from "./ArticleLink";
import { Button } from "./Button";
import { AiText, Quote } from "./Evidence";
import FactIcon from "./FactIcon";
import { OutletMark, OutletName } from "./OutletMark";

const SHOWN_FIRST = 6;

interface GridProps {
  facts: Fact[];
  shared: SharedArticle[][];
  reports: NewsSourceReport[];
}

/** Everything behind one box: the quote, or why there isn't one. */
function CellDetail({ cell, shared, reports }: { cell: FactCell } & Omit<GridProps, "facts">) {
  if (cell.evidence) {
    const copies = sameTextAs(cell.evidence.articleUrl, cell.outlet, shared);
    return (
      <>
        <Quote point={cell.evidence} />
        {copies.length > 0 && (
          <p className="mt-2 text-[15px]">Same text as {copies.join(" and ")}, so count these as one report.</p>
        )}
      </>
    );
  }
  const articles = reports.find((r) => r.sourceName === cell.outlet)?.articlesRead ?? [];
  return (
    <>
      <p>{FACT_STATES[cell.state].detail}</p>
      <ul className="mt-2 space-y-1.5">
        {articles.map((article) => (
          <li key={article.link}>
            <ArticleLink href={article.link}>{article.title}</ArticleLink>
          </li>
        ))}
      </ul>
    </>
  );
}

function StateLabel({ cell, short = false }: { cell: FactCell; short?: boolean }) {
  const { short: shortLabel, label } = FACT_STATES[cell.state];
  return (
    <>
      <FactIcon state={cell.state} />
      <span>{short ? shortLabel : label}</span>
    </>
  );
}

/** Phones and tablets: one fact per line, opening to every outlet's answer. */
function FactList({ facts, shared, reports }: GridProps) {
  return (
    <ul className="border-b border-line lg:hidden">
      {facts.map((fact) => {
        const reportedBy = fact.cells.filter((cell) => cell.state === "reported");
        return (
          <li key={fact.text} className="border-t border-line">
            <details>
              <summary className="py-3.5 text-[17px] font-semibold">
                <AiText text={fact.text} aiWording={fact.aiWording} />
                <span className="mt-1 block text-[15px] font-normal text-muted">
                  Reported by {reportedBy.map((cell) => findOutlet(cell.outlet).shortName).join(", ")}
                </span>
              </summary>
              <ul className="space-y-5 pt-1 pb-5">
                {fact.cells.map((cell) => (
                  <li key={cell.outlet}>
                    <p className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                      {/* The quote below carries the outlet's mark. */}
                      {cell.evidence ? <strong>{cell.outlet}</strong> : <OutletName name={cell.outlet} />}
                      <span className="inline-flex items-center gap-1.5 text-[15px]">
                        <StateLabel cell={cell} />
                      </span>
                    </p>
                    <CellDetail cell={cell} shared={shared} reports={reports} />
                  </li>
                ))}
              </ul>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

/** Desktop: facts down the side, outlets across the top, the chosen box explained beside it. */
function FactTable({ facts, shared, reports }: GridProps) {
  const [chosen, setChosen] = useState({ row: 0, outlet: facts[0].cells.find((c) => c.evidence)?.outlet });
  // The chosen row may have been hidden again.
  const row = chosen.row < facts.length ? chosen.row : 0;
  const fact = facts[row];
  const cell = fact.cells.find((c) => c.outlet === chosen.outlet) ?? fact.cells[0];

  return (
    <div className="hidden items-start gap-8 lg:grid lg:grid-cols-[minmax(0,1fr)_18rem]">
      <table className="w-full table-fixed border-b border-line text-left">
        <caption className="sr-only">Which outlet reported which fact</caption>
        <thead>
          <tr className="align-bottom">
            <th scope="col" className="w-[36%] pr-4 pb-3">
              Fact
            </th>
            {fact.cells.map(({ outlet }) => (
              <th key={outlet} scope="col" className="px-1 pb-3 text-[15px]">
                <span className="flex flex-col items-center gap-1.5">
                  <OutletMark name={outlet} />
                  {findOutlet(outlet).shortName}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {facts.map((item, i) => (
            <tr key={item.text} className="border-t border-line">
              <th scope="row" className="py-3.5 pr-4 align-middle leading-snug font-semibold">
                <AiText text={item.text} aiWording={item.aiWording} />
              </th>
              {item.cells.map((c) => {
                const pressed = i === row && c.outlet === cell.outlet;
                return (
                  <td key={c.outlet} className="h-px p-1">
                    <button
                      type="button"
                      aria-pressed={pressed}
                      aria-label={`${FACT_STATES[c.state].short}, ${c.outlet}: ${item.text}`}
                      onClick={() => setChosen({ row: i, outlet: c.outlet })}
                      className={`flex h-full min-h-16 w-full flex-col items-center justify-center gap-1 rounded px-1 py-2 text-center text-sm leading-tight ${
                        pressed ? "bg-field outline-2 outline-ink" : "hover:bg-field"
                      } ${c.state === "reported" ? "font-semibold" : "text-muted"}`}
                    >
                      <StateLabel cell={c} short />
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <aside aria-live="polite" aria-label="Behind the chosen box" className="sticky top-6 rounded bg-field p-5">
        <p className="font-semibold">{fact.text}</p>
        <p className="mt-3 mb-2 flex items-center gap-1.5 text-[15px]">
          <StateLabel cell={cell} />
        </p>
        {!cell.evidence && (
          <p className="mb-2">
            <OutletName name={cell.outlet} />
          </p>
        )}
        <CellDetail cell={cell} shared={shared} reports={reports} />
      </aside>
    </div>
  );
}

export default function FactGrid({ facts, shared, reports }: GridProps) {
  const [showAll, setShowAll] = useState(false);
  const hidden = facts.length - SHOWN_FIRST;
  const props = { facts: showAll ? facts : facts.slice(0, SHOWN_FIRST), shared, reports };

  return (
    <>
      <FactTable {...props} />
      <FactList {...props} />
      {/* Stays after it's used, so a keyboard doesn't lose its place. */}
      {hidden > 0 && (
        <Button variant="outline" className="mt-4" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show fewer facts" : `Show ${plural(hidden, "more fact", "more facts")}`}
        </Button>
      )}
    </>
  );
}
