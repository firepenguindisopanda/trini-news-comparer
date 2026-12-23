import type { ComparisonProgress, NewsComparisonResult } from "../types";
import { fetchComparison } from "./api";
import { listenForProgress } from "./pushEvents";

const POLL_MS = 3000;
/** About 15 seconds of failed checks before telling the reader. */
const FAILURES_BEFORE_NOTICE = 5;

export type ComparisonState =
  | { status: "loading" }
  | { status: "running"; topic: string; elapsed: number; progress: ComparisonProgress; offline: boolean }
  | { status: "done"; result: NewsComparisonResult; expiresAt: number | null }
  | { status: "failed"; topic: string }
  | { status: "missing" }
  | { status: "unreachable" };

/**
 * Follows one comparison until it ends. Returns a function that stops.
 *
 * Everything shown comes from the status address. Push events only say "look
 * now", so missing them, or having no Pusher at all, costs a few seconds.
 */
export function followComparison(
  id: string,
  onState: (state: ComparisonState) => void,
  { fetch = fetchComparison, listen = listenForProgress } = {},
): () => void {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopListening: (() => void) | undefined;
  let running: Extract<ComparisonState, { status: "running" }> | null = null;
  let failures = 0;
  let checking = false;
  let checkAgain = false;

  function stop() {
    controller.abort();
    clearTimeout(timer);
    stopListening?.();
  }

  function end(state: ComparisonState) {
    stop();
    onState(state);
  }

  async function check() {
    if (controller.signal.aborted) return;
    if (checking) {
      checkAgain = true;
      return;
    }
    clearTimeout(timer);
    checking = true;
    checkAgain = false;
    try {
      const data = await fetch(id, controller.signal);
      if (controller.signal.aborted) return;
      failures = 0;
      if (!data) return end({ status: "missing" });
      if (data.result) return end({ status: "done", result: data.result, expiresAt: data.expiresAt });
      if (data.status !== "queued") return end({ status: "failed", topic: data.topic });
      running = { status: "running", topic: data.topic, elapsed: data.elapsed, progress: data.progress, offline: false };
      onState(running);
      stopListening ??= listen(id, check);
    } catch {
      if (controller.signal.aborted) return;
      failures += 1;
      if (failures >= FAILURES_BEFORE_NOTICE) onState(running ? { ...running, offline: true } : { status: "unreachable" });
    } finally {
      checking = false;
    }
    timer = setTimeout(check, checkAgain && failures === 0 ? 0 : POLL_MS);
  }

  void check();
  return stop;
}
