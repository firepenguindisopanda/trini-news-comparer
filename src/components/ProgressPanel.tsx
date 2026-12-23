import { describeSteps, type Step } from "../lib/progress";
import type { ComparisonProgress, TextBasis } from "../types";
import ArticleLink from "./ArticleLink";
import { ButtonLink } from "./Button";
import { OutletMark } from "./OutletMark";

const SLOW_MS = 90_000;

function StepIcon({ state }: { state: Step["state"] }) {
  if (state === "done") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 flex-none">
        <circle cx="12" cy="12" r="12" className="fill-ink" />
        <path d="M7 12.5 10.5 16 17 8.5" fill="none" strokeWidth="2.2" className="stroke-paper" />
      </svg>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`size-6 flex-none rounded-full ${state === "now" ? "border-[7px] border-action" : "border-2 border-muted"}`}
    />
  );
}

const STATE_WORDS = { done: "done", now: "in progress", next: "waiting" };

const BASIS_WORDS: Record<TextBasis, string> = {
  article: "Read",
  excerpt: "Read a short excerpt",
  headline: "Headline only",
};

function FoundArticles({ articles }: { articles: ComparisonProgress["articles"] }) {
  if (articles.length === 0) return null;
  return (
    <section className="min-w-0 flex-[1_1_20rem]">
      <h2 className="mb-1 text-[22px] font-bold tracking-tight">Articles we found</h2>
      <p className="mb-3 text-muted">You can start reading while you wait.</p>
      <ul>
        {articles.map(({ title, link, source, basis }) => (
          <li key={link} className="flex gap-3 border-t border-line py-3">
            <OutletMark name={source} />
            <div className="min-w-0 text-lg leading-snug">
              <ArticleLink href={link}>{title}</ArticleLink>
              <p className="font-sans text-[15px] text-muted">
                {source}. {basis ? BASIS_WORDS[basis] : "Waiting to be read"}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function ProgressPanel({
  progress,
  elapsed,
  offline,
}: {
  progress: ComparisonProgress;
  elapsed: number;
  offline: boolean;
}) {
  const steps = describeSteps(progress);
  const slow = elapsed > SLOW_MS;

  return (
    <div className="flex flex-wrap items-start gap-x-12 gap-y-8">
      <section aria-label="Progress" className="min-w-0 flex-[1_1_20rem] rounded-md bg-field p-5 sm:p-7">
        {/* Only the step name is announced, so counts don't interrupt a screen reader. */}
        <p role="status" className="text-xl font-bold">
          {steps[progress.step].title}
        </p>
        <p className="mt-1 text-muted">
          {slow ? "This is taking longer than usual." : "This usually takes about a minute."} You can leave and find it
          later under Saved.
        </p>
        {offline && (
          <p role="alert" className="mt-2 font-semibold text-action">
            We've lost contact with the server. Still trying.
          </p>
        )}
        <ol className="mt-4">
          {steps.map(({ title, detail, state }) => (
            <li key={title} className="flex gap-4 py-3">
              <StepIcon state={state} />
              <div>
                <p className="font-semibold">
                  {title}
                  <span className="sr-only"> ({STATE_WORDS[state]})</span>
                </p>
                <p className="text-[15px] text-muted">{detail}</p>
              </div>
            </li>
          ))}
        </ol>
        {slow && (
          <ButtonLink to="/headlines" variant="outline" className="mt-3">
            Browse headlines
          </ButtonLink>
        )}
      </section>
      <FoundArticles articles={progress.articles} />
    </div>
  );
}
