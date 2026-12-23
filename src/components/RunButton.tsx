import { useStartComparison } from "../hooks/useStartComparison";
import { Button } from "./Button";
import StartError from "./StartError";

/** Runs a topic again and opens the new comparison. Place it in a wrapping row, so an error gets its own line. */
export default function RunButton({
  topic,
  label,
  variant,
}: {
  topic: string;
  label: string;
  variant?: "primary" | "outline";
}) {
  const { start, startingTopic, error } = useStartComparison();
  const busy = startingTopic !== null;
  return (
    <>
      <Button variant={variant} aria-disabled={busy} onClick={() => !busy && start(topic, true)}>
        {busy ? "Starting…" : label}
      </Button>
      <StartError error={error} />
    </>
  );
}
