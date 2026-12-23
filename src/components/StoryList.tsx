import { useStartComparison } from "../hooks/useStartComparison";
import { formatDate, plural } from "../lib/format";
import type { Story } from "../types";
import ArticleLink from "./ArticleLink";
import { Button } from "./Button";
import { OutletName } from "./OutletMark";
import StartError from "./StartError";

type Compare = { story: Story; label: string; starting: string | null; onCompare: (topic: string) => void };

function CompareButton({ story: { topic }, label, starting, onCompare, primary }: Compare & { primary?: boolean }) {
  return (
    <Button
      variant={primary ? "primary" : "outline"}
      aria-disabled={starting !== null}
      aria-label={`${label}: ${topic}`}
      onClick={() => starting === null && onCompare(topic)}
    >
      {starting === topic ? "Starting…" : label}
    </Button>
  );
}

/** The headlines side by side, which is the point of the site in one glance. */
function LeadStory({ story, ...compare }: Omit<Compare, "label">) {
  return (
    <article className="overflow-hidden rounded-md border-[1.5px] border-ink">
      {/* The gap shows the background as thin rules, however the columns wrap. */}
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-px bg-line">
        {story.headlines.map(({ source, title, link, pubDate }) => (
          <li key={source} className="bg-paper p-5 sm:p-6">
            <OutletName name={source} />
            <p className="mt-3 text-[25px] leading-[1.22] wrap-break-word">
              <ArticleLink href={link}>{title}</ArticleLink>
            </p>
            <p className="mt-2 text-[15px] text-muted">{formatDate(pubDate)}</p>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 bg-ink px-5 py-4 text-paper sm:px-6">
        <p>
          One story, {plural(story.headlines.length, "outlet")}.
          {story.more > 0 && ` We found ${plural(story.more, "more headline")} on it.`}
        </p>
        <CompareButton story={story} label="Compare the coverage" primary {...compare} />
      </div>
    </article>
  );
}

function StoryRow({ story, ...compare }: Omit<Compare, "label">) {
  const [first] = story.headlines;
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line py-4">
      <div className="min-w-0 flex-[1_1_18rem]">
        <h3 className="text-xl leading-snug wrap-break-word">
          <ArticleLink href={first.link}>{first.title}</ArticleLink>
        </h3>
        <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-[15px]">
          {story.headlines.map(({ source }) => (
            <OutletName key={source} name={source} />
          ))}
        </p>
      </div>
      <CompareButton story={story} label="Compare" {...compare} />
    </li>
  );
}

/** Stories that several outlets covered. Expects at least one. */
export default function StoryList({ stories }: { stories: Story[] }) {
  const { start, startingTopic, error } = useStartComparison();
  const [lead, ...others] = stories;
  const compare = { starting: startingTopic, onCompare: (topic: string) => void start(topic) };

  return (
    <>
      <div className="mb-3 empty:hidden has-[p:empty]:hidden">
        <StartError error={error} />
      </div>
      <h2 className="mb-4 text-[26px] leading-tight font-bold tracking-tight">In the most outlets</h2>
      <LeadStory story={lead} {...compare} />
      {others.length > 0 && (
        <section className="mt-11">
          <h2 className="text-[26px] leading-tight font-bold tracking-tight">More stories in several outlets</h2>
          <p className="mt-1 mb-4 text-muted">
            Grouped by matching words in the headlines. An article that two outlets both ran counts once.
          </p>
          <ul className="border-b border-line">
            {others.map((story) => (
              <StoryRow key={story.topic} story={story} {...compare} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
