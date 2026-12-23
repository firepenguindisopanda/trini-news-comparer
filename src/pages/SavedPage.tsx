import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Button, ButtonLink } from "../components/Button";
import FilterButtons from "../components/FilterButtons";
import Notice from "../components/Notice";
import Page from "../components/Page";
import StartError from "../components/StartError";
import { useStartComparison } from "../hooks/useStartComparison";
import { formatDate, formatDay, plural } from "../lib/format";
import { loadHistory, updateHistory, withoutEntry, type HistoryEntry } from "../lib/history";

const keyOf = ({ id, topic }: HistoryEntry) => id ?? topic;

function linkNote({ until }: HistoryEntry): string {
  if (!until) return "";
  return until > Date.now() ? ` Link works until ${formatDay(until)}.` : " Its link has expired.";
}

export default function SavedPage() {
  const [entries, setEntries] = useState(loadHistory);
  const [params, setParams] = useSearchParams();
  const [message, setMessage] = useState("");
  const status = useRef<HTMLParagraphElement>(null);
  const { start, startingTopic, error } = useStartComparison();

  const onlySaved = params.get("show") === "saved";
  const saved = entries.filter((entry) => entry.saved);
  const shown = onlySaved ? saved : entries;

  function change(update: (entries: HistoryEntry[]) => HistoryEntry[], done: string, leavesList: boolean) {
    const next = updateHistory(update);
    setMessage(next ? done : "This browser blocked the change.");
    if (!next) return;
    setEntries(next);
    // The button that was pressed is about to go, so give the keyboard somewhere to stand.
    if (leavesList) status.current?.focus();
  }

  return (
    <Page title="Your comparisons" intro="Kept in this browser only. No account needed.">
      <StartError error={error} />
      {entries.length > 0 && (
        <FilterButtons
          label="Filter comparisons"
          value={onlySaved ? "saved" : ""}
          onChange={(value) => {
            setMessage("");
            setParams(value ? { show: value } : {}, { replace: true });
          }}
          options={[
            { value: "", label: "All", count: entries.length },
            { value: "saved", label: "Saved", count: saved.length },
          ]}
        />
      )}
      <p ref={status} role="status" tabIndex={-1} className="my-3 text-muted">
        {message} {entries.length > 0 && `${plural(shown.length, "comparison")}.`}
      </p>
      {shown.length === 0 ? (
        <Notice
          title={onlySaved ? "Nothing saved yet" : "Nothing here yet"}
          actions={<ButtonLink to="/">Find a story</ButtonLink>}
        >
          {onlySaved
            ? "Choose Save on a comparison to keep it in this list."
            : "Comparisons you run appear here. We list the last 20, plus any you save."}
        </Notice>
      ) : (
        <ul>
          {shown.map((entry) => {
            const { id, topic, summary, at } = entry;
            return (
              <li key={keyOf(entry)} className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line py-4">
                <div className="min-w-0 flex-[1_1_18rem]">
                  <h2 className="text-[19px] leading-snug font-semibold wrap-break-word">
                    {id ? (
                      <Link to={`/c/${id}`} className="underline underline-offset-3 hover:text-action">
                        {topic}
                      </Link>
                    ) : (
                      topic
                    )}
                  </h2>
                  <p className="mt-1 text-[15px] text-muted">
                    {formatDate(at)}.{linkNote(entry)}
                  </p>
                  <p className="line-clamp-2 text-[15px] text-muted">{summary}</p>
                </div>
                {id && (
                  <Button
                    variant="outline"
                    aria-label={`${entry.saved ? "Unsave" : "Save"}: ${topic}`}
                    onClick={() =>
                      change(
                        (list) => list.map((e) => (e.id === id ? { ...e, saved: !entry.saved } : e)),
                        entry.saved ? "No longer saved." : "Saved.",
                        onlySaved,
                      )
                    }
                  >
                    {entry.saved ? "Unsave" : "Save"}
                  </Button>
                )}
                <Button
                  variant="outline"
                  aria-label={`Run again: ${topic}`}
                  aria-disabled={startingTopic !== null}
                  onClick={() => startingTopic === null && start(topic, true)}
                >
                  {startingTopic === topic.trim() ? "Starting…" : "Run again"}
                </Button>
                <Button
                  variant="quiet"
                  aria-label={`Remove: ${topic}`}
                  onClick={() => change((list) => withoutEntry(list, entry), "Removed.", true)}
                >
                  Remove
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}
