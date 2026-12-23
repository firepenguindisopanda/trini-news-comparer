/**
 * Async comparison runner
 *
 * Runs the full comparison pipeline in the background and publishes
 * real-time progress events via Pusher Channels so the frontend can
 * show the user each stage as it completes.
 *
 * Architecture (tiered):
 *   1. Multi-agent NVIDIA NIMs pipeline (AgentOrchestrator) - primary
 *   2. Matching headlines only, with no analysis - when the LLM is unavailable
 *
 * Called from the Express route handler after returning HTTP 202.
 */

import { fetchHeadlinePool } from "../../scraper.js";
import { publishProgress } from "./pusher.js";
import { childLogger } from "./logger.js";
import type { HeadlinePool } from "./headlinePool.js";
import type { AgentOrchestrator } from "../../src/orchestrator/AgentOrchestrator.js";
import type { ComparisonProgress, NewsComparisonResult } from "../../src/types.js";
import { matchHeadlines } from "./headlineMatcher.js";
import { traceComparison } from "./tracing.js";

const log = childLogger({ module: "comparisonRunner" });

//
// Progress helper
//

async function stage(
  sessionId: string,
  stageName: string,
  message: string,
  progress: number,
): Promise<void> {
  await publishProgress(sessionId, {
    stage: stageName,
    status: "started",
    message,
    progress,
    timestamp: new Date().toISOString(),
  });
}

async function stageDone(
  sessionId: string,
  stageName: string,
  message: string,
  progress: number,
  metadata?: Record<string, unknown>,
): Promise<void> {
  await publishProgress(sessionId, {
    stage: stageName,
    status: "completed",
    message,
    progress,
    timestamp: new Date().toISOString(),
    metadata,
  });
}

//
// Honest fallback
//

/** Result used when no analysis ran. Contains scraped headlines and nothing invented. */
export function buildUnavailableResult(
  topic: string,
  { articles, notLoaded }: HeadlinePool,
  reason: string,
): NewsComparisonResult {
  const matchedHeadlines = matchHeadlines(topic, articles).slice(0, 20);
  const summary =
    articles.length === 0
      ? "None of the news sources could be reached, so there is nothing to compare right now."
      : matchedHeadlines.length === 0
        ? `${reason} No recent headlines matched "${topic}".`
        : `${reason} These are the recent headlines that match "${topic}".`;

  return {
    topic,
    summary,
    lastUpdated: new Date().toISOString(),
    synthesis: { overallAnalysis: "", keyTakeaway: "", claims: [] },
    sourcesFound: [],
    outletsNotLoaded: notLoaded,
    analysisStatus: "unavailable",
    matchedHeadlines,
    verificationStatus: "not_checked",
    verificationIssues: [],
  };
}

//
// Main runner
//

/**
 * Run a news comparison for the given topic.
 *
 * @param topic          The user search term.
 * @param sessionId      The comparison's ID, used for progress events.
 * @param orchestrator   Optional multi-agent orchestrator (NVIDIA NIMs pipeline).
 * @param onProgress     Told what has been done, for the status endpoint.
 * @returns The result, and whether it is good enough to reuse for the same topic.
 */
export async function runComparison(
  topic: string,
  sessionId: string,
  orchestrator?: AgentOrchestrator,
  onProgress: (change: Partial<ComparisonProgress>) => void = () => {},
): Promise<{ result: NewsComparisonResult; complete: boolean }> {
  // 1. Scrape / fetch articles --------------------------------------
  await stage(sessionId, "scraper", "Fetching latest Trinidad news headlines…", 10);

  let pool: HeadlinePool = { articles: [], notLoaded: [] };
  let matchedArticlesCount = 0;

  try {
    pool = await fetchHeadlinePool();
    onProgress({ headlines: pool.articles.length });
    matchedArticlesCount = matchHeadlines(topic, pool.articles).length;
  } catch (scrapErr) {
    log.warn({ err: scrapErr }, "Non-blocking scraper fetch failure");
  }

  await stageDone(
    sessionId,
    "scraper",
    `Scanned ${pool.articles.length} headlines (${matchedArticlesCount} topic matches)`,
    25,
    { total: pool.articles.length, matched: matchedArticlesCount },
  );

  // 2. Multi-agent NVIDIA pipeline ----------------------------------
  let reason = "AI analysis is not configured on this server.";
  if (orchestrator && pool.articles.length > 0) {
    try {
      const { result, cost, complete } = await traceComparison(topic, sessionId, () =>
        orchestrator.compareNews(topic, pool.articles, sessionId, { notLoaded: pool.notLoaded, onProgress }),
      );
      log.info({ topic, cost: Number(cost.toFixed(5)) }, "NVIDIA multi-agent complete");
      return { result, complete };
    } catch (err) {
      log.error({ topic, err: (err as Error).message }, "NVIDIA orchestrator failed");
      reason = "AI analysis is temporarily unavailable.";
    }
  }

  // 3. No analysis: show only what was really scraped, and don't reuse it
  const result = buildUnavailableResult(topic, pool, reason);
  await stageDone(sessionId, "orchestrator", "Analysis unavailable", 100);
  return { result, complete: false };
}
