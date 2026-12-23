import type { ReactNode } from "react";
import type { useHeadlines } from "../hooks/useHeadlines";
import type { Headlines } from "../lib/api";
import { Button } from "./Button";
import Notice from "./Notice";

/** Handles loading, failed and empty, then hands over the headlines. */
export default function HeadlinesState({
  state,
  retry,
  children,
}: ReturnType<typeof useHeadlines> & { children: (headlines: Headlines) => ReactNode }) {
  if (state.status === "loading") {
    return (
      <div role="status">
        <span className="sr-only">Loading headlines</span>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="border-t border-line py-3">
            <div className="h-13 animate-pulse rounded bg-field" />
          </div>
        ))}
      </div>
    );
  }
  if (state.status === "failed" || state.headlines.articles.length === 0) {
    return (
      <Notice role="alert" title="We couldn't load the headlines" actions={<Button onClick={retry}>Try again</Button>}>
        The outlets or our server may not be responding.
      </Notice>
    );
  }
  return children(state.headlines);
}
