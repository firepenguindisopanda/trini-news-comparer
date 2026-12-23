import { Link } from "react-router";
import HeadlineList from "../components/HeadlineList";
import HeadlinesState from "../components/HeadlinesState";
import SearchForm from "../components/SearchForm";
import SourceStatus from "../components/SourceStatus";
import StoryList from "../components/StoryList";
import { useHeadlines } from "../hooks/useHeadlines";
import { usePageTitle } from "../hooks/usePageTitle";

const SHOWN = 8;

export default function TodayPage() {
  usePageTitle();
  const { state, retry } = useHeadlines();

  return (
    <>
      <div className="bg-field">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-end gap-x-16 gap-y-6 px-4 py-8 sm:px-6 sm:py-11">
          <h1 className="min-w-0 flex-[1_1_20rem] text-[31px] leading-[1.07] font-bold tracking-tight sm:text-[46px]">
            Same story, different newsrooms. See what each one told you.
          </h1>
          <div className="min-w-0 flex-[1_1_20rem]">
            <SearchForm />
          </div>
        </div>
      </div>
      <section className="mx-auto max-w-[1160px] px-4 py-9 sm:px-6">
        <HeadlinesState state={state} retry={retry}>
          {(headlines) => (
            <>
              {headlines.stories.length > 0 ? (
                <StoryList stories={headlines.stories} />
              ) : (
                <>
                  <h2 className="mb-1 text-[26px] leading-tight font-bold tracking-tight">Latest headlines</h2>
                  <p className="mb-4 text-muted">No story is in two outlets yet, so here is the newest from each.</p>
                  <HeadlineList articles={headlines.articles.slice(0, SHOWN)} />
                </>
              )}
              <div className="mt-6 flex flex-wrap items-baseline justify-between gap-x-6">
                <SourceStatus headlines={headlines} />
                <Link to="/headlines" className="inline-flex min-h-11 items-center font-semibold underline hover:text-action">
                  Browse all headlines
                </Link>
              </div>
            </>
          )}
        </HeadlinesState>
      </section>
    </>
  );
}
