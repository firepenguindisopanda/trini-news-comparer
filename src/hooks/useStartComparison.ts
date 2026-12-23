import { useCallback, useState } from "react";
import { useNavigate } from "react-router";
import { ApiError, startComparison } from "../lib/api";

/** Starts a comparison and opens its page. */
export function useStartComparison() {
  const navigate = useNavigate();
  const [startingTopic, setStartingTopic] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const start = useCallback(
    async (rawTopic: string, rerun = false) => {
      const topic = rawTopic.trim();
      if (!topic) return;
      setStartingTopic(topic);
      setError(null);
      try {
        const id = await startComparison(topic, rerun);
        navigate(`/c/${id}`);
      } catch (err) {
        setError(err instanceof ApiError ? err : new ApiError("Something went wrong. Try again."));
      } finally {
        setStartingTopic(null);
      }
    },
    [navigate],
  );

  return { start, startingTopic, error };
}
