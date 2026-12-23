import { useId, useState, type FormEvent } from "react";
import { useStartComparison } from "../hooks/useStartComparison";
import { Button } from "./Button";
import StartError from "./StartError";

export default function SearchForm({ initialTopic = "" }: { initialTopic?: string }) {
  const inputId = useId();
  const errorId = useId();
  const [topic, setTopic] = useState(initialTopic);
  const { start, startingTopic, error } = useStartComparison();
  const busy = startingTopic !== null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!busy) start(topic);
  }

  return (
    <form onSubmit={submit} role="search" className="flex flex-wrap gap-2.5">
      <label htmlFor={inputId} className="w-full font-semibold">
        Compare how a story was covered
      </label>
      <input
        id={inputId}
        type="search"
        required
        maxLength={500}
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
        placeholder="Type a topic or paste a headline"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className="min-h-13 min-w-0 flex-[999_1_15rem] rounded border-[1.5px] border-ink bg-paper px-4 text-[17px] placeholder:text-muted"
      />
      {/* aria-disabled keeps focus on the button while it works. */}
      <Button type="submit" aria-disabled={busy} className="min-h-13 flex-[1_0_auto] px-7">
        {busy ? "Starting…" : "Compare"}
      </Button>
      <StartError id={errorId} error={error} />
    </form>
  );
}
