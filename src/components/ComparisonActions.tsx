import { useState } from "react";
import { RERUN_AFTER_MS } from "../lib/comparisonRules";
import { formatDate, formatDay } from "../lib/format";
import { loadHistory, updateHistory, withEntry, type HistoryEntry } from "../lib/history";
import { Button } from "./Button";
import RunButton from "./RunButton";

/** When this was made, how long its link lasts, and what to do with it. */
export default function ComparisonActions({ entry }: { entry: HistoryEntry }) {
  const { topic, at, until } = entry;
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState(() => loadHistory().some((e) => e.id === entry.id && e.saved));
  const canRerun = Date.now() - Date.parse(at) > RERUN_AFTER_MS;

  function toggleSaved() {
    if (!updateHistory((entries) => withEntry(entries, { ...entry, saved: !saved }))) {
      setMessage("This browser blocked saving. Copy the link instead.");
      return;
    }
    setSaved(!saved);
    setMessage(saved ? "No longer saved." : "Saved in this browser.");
  }

  async function copyLink() {
    try {
      // Missing altogether on pages served without HTTPS.
      await navigator.clipboard.writeText(window.location.origin + window.location.pathname);
      setMessage("Link copied.");
    } catch {
      setMessage("The link couldn't be copied. Copy it from your browser's address bar.");
    }
  }

  return (
    <div className="mb-8">
      <p>
        <strong>Compared {formatDate(at)}.</strong> The story may have moved on since.
      </p>
      <p className="text-muted">
        {until
          ? `Anyone with the link can open this until ${formatDay(until)}.`
          : "This link is temporary and may stop working at any time."}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <Button variant="outline" onClick={toggleSaved}>
          {saved ? "Unsave" : "Save"}
        </Button>
        <Button variant="outline" onClick={copyLink}>
          Copy link
        </Button>
        {canRerun && (
          <RunButton topic={topic} label="Run again" variant="outline" />
        )}
        <p role="status">{message}</p>
      </div>
    </div>
  );
}
