import { useCallback, useEffect, useState } from "react";
import { fetchHeadlines, type Headlines } from "../lib/api";

type State =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; headlines: Headlines };

export function useHeadlines() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    fetchHeadlines(controller.signal)
      .then((headlines) => setState({ status: "ready", headlines }))
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: "failed" });
      });
    return () => controller.abort();
  }, [attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, retry };
}
