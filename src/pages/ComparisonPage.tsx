import { useEffect, useRef } from "react";
import { useParams } from "react-router";
import { ButtonLink } from "../components/Button";
import ComparisonResult from "../components/ComparisonResult";
import Notice from "../components/Notice";
import Page from "../components/Page";
import ProgressPanel from "../components/ProgressPanel";
import RunButton from "../components/RunButton";
import { useComparison } from "../hooks/useComparison";
import type { ComparisonState } from "../lib/followComparison";
import { loadHistory, resultEntry, updateHistory, withEntry, type HistoryEntry } from "../lib/history";

/** For comparisons that ended without a result. Offers a rerun when the topic is known. */
function Ended({ title, message, topic }: { title: string; message: string; topic?: string }) {
  return (
    <Page title={title}>
      <Notice
        title={topic ?? "What you can do"}
        actions={
          <>
            {topic && <RunButton topic={topic} label="Run it again" />}
            <ButtonLink to="/" variant="outline">
              Choose another story
            </ButtonLink>
          </>
        }
      >
        {message}
      </Notice>
    </Page>
  );
}

/** What to list under Saved, so a reader can leave while it runs. */
function historyEntry(id: string, state: ComparisonState): HistoryEntry | null {
  if (state.status === "done") {
    return resultEntry(id, state.result, state.expiresAt);
  }
  if (state.status === "running" && !loadHistory().some((entry) => entry.id === id)) {
    return { id, topic: state.topic, summary: "Not finished when you last looked.", at: new Date().toISOString() };
  }
  return null;
}

export default function ComparisonPage() {
  const { id = "" } = useParams();
  const state = useComparison(id);

  useEffect(() => {
    const entry = historyEntry(id, state);
    if (entry) updateHistory((entries) => withEntry(entries, entry));
  }, [id, state]);

  // The page swaps itself when a running comparison ends, which a screen reader can't see.
  const waitedFor = useRef("");
  if (state.status === "running") waitedFor.current = id;
  const ended = waitedFor.current === id && (state.status === "done" || state.status === "failed");

  useEffect(() => {
    // Whatever had focus, such as an article link, went with the progress page.
    if (ended && document.activeElement === document.body) {
      document.getElementById("main")?.focus({ preventScroll: true });
    }
  }, [ended]);

  return (
    <>
      <p role="status" className="sr-only">
        {ended && (state.status === "done" ? "The comparison is ready." : "The comparison didn't finish.")}
      </p>
      <ComparisonView id={id} state={state} />
    </>
  );
}

export function ComparisonView({ id, state }: { id: string; state: ComparisonState }) {
  switch (state.status) {
    case "loading":
      return <Page title="Loading comparison" />;
    case "running":
      return (
        <Page title={state.topic} intro="Comparing coverage">
          <ProgressPanel progress={state.progress} elapsed={state.elapsed} offline={state.offline} />
        </Page>
      );
    case "done":
      return <ComparisonResult id={id} result={state.result} expiresAt={state.expiresAt} />;
    case "failed":
      return (
        <Ended
          title="This comparison didn't finish"
          message="Something went wrong on our side. Running it again often works."
          topic={state.topic}
        />
      );
    case "missing":
      return (
        <Ended
          title="This comparison is no longer available"
          message="Comparisons are kept for 30 days, and some are removed sooner. A new one will use the latest articles."
          topic={loadHistory().find((entry) => entry.id === id)?.topic}
        />
      );
    case "unreachable":
      return (
        <Page title="We can't reach the server">
          <p role="status">Check your connection. This page keeps trying.</p>
        </Page>
      );
  }
}
