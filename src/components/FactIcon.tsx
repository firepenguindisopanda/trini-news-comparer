import type { FactState } from "../types";

const PATHS: Record<FactState, string> = {
  reported: "M5.5 10.5l3 3 6-7",
  not_in_article: "M6 10h8",
  published_before: "M10 5.5V10l3 2",
  headline_only: "M6 7.5h8M6 11h5",
  not_checked: "M8 8a2 2 0 1 1 2.8 1.8c-.5.3-.8.7-.8 1.4M10 13.8v.1",
};

/** Decorative: always sits beside the state in words. */
export default function FactIcon({ state }: { state: FactState }) {
  const solid = state === "reported";
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5 flex-none" fill="none" strokeLinecap="round" strokeLinejoin="round">
      {state === "headline_only" ? (
        <rect x="2.5" y="3.5" width="15" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
      ) : (
        <circle cx="10" cy="10" r="8.5" fill={solid ? "var(--color-ink)" : "none"} stroke="currentColor" strokeWidth="1.5" />
      )}
      <path d={PATHS[state]} stroke={solid ? "var(--color-paper)" : "currentColor"} strokeWidth="1.75" />
    </svg>
  );
}
