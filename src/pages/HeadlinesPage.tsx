import { useId } from "react";
import { useSearchParams } from "react-router";
import { Button } from "../components/Button";
import FilterButtons from "../components/FilterButtons";
import HeadlineList from "../components/HeadlineList";
import HeadlinesState from "../components/HeadlinesState";
import Notice from "../components/Notice";
import Page from "../components/Page";
import SourceStatus from "../components/SourceStatus";
import { useHeadlines } from "../hooks/useHeadlines";
import { plural } from "../lib/format";
import { countByOutlet, filterHeadlines } from "../lib/headlines";
import { findOutlet } from "../lib/outlets";

export default function HeadlinesPage() {
  const { state, retry } = useHeadlines();
  const [params, setParams] = useSearchParams();
  const searchId = useId();
  const outlet = params.get("outlet") ?? "";
  const query = params.get("q") ?? "";

  // Filters live in the address, so a refresh or shared link keeps them.
  function setFilter(name: "outlet" | "q", value: string) {
    setParams(
      (prev) => {
        if (value) prev.set(name, value);
        else prev.delete(name);
        return prev;
      },
      { replace: true },
    );
  }

  return (
    <Page title="Latest headlines" intro="The newest stories we found from each outlet.">
      <HeadlinesState state={state} retry={retry}>
        {(headlines) => {
          const { articles } = headlines;
          const shown = filterHeadlines(articles, { outlet, query });
          const options = [
            { value: "", label: "All", count: articles.length },
            ...[...countByOutlet(articles)].map(([name, count]) => ({
              value: name,
              label: findOutlet(name).shortName,
              count,
            })),
          ];
          return (
            <>
              <SourceStatus headlines={headlines} />
              <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
                <div className="w-full max-w-[420px]">
                  <label htmlFor={searchId} className="mb-1.5 block font-semibold">
                    Find a headline
                  </label>
                  <input
                    id={searchId}
                    type="search"
                    value={query}
                    onChange={(e) => setFilter("q", e.target.value)}
                    className="min-h-11 w-full rounded border-[1.5px] border-ink bg-paper px-3.5"
                  />
                </div>
                <FilterButtons
                  label="Filter by outlet"
                  options={options}
                  value={outlet}
                  onChange={(value) => setFilter("outlet", value)}
                />
              </div>
              <p role="status" className="mb-3 text-muted">
                {plural(shown.length, "headline")}
              </p>
              {shown.length > 0 ? (
                <HeadlineList articles={shown} />
              ) : (
                <Notice
                  title="No headlines match"
                  actions={<Button onClick={() => setParams({}, { replace: true })}>Clear filters</Button>}
                >
                  We only see recent stories, so older ones may be missing.
                </Notice>
              )}
            </>
          );
        }}
      </HeadlinesState>
    </Page>
  );
}
