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

import { fetchAllNewsCached } from "../../scraper.js";
import { getCachedComparison } from "./cache.js";
import { publishProgress } from "./pusher.js";
import { childLogger } from "./logger.js";
import { setSessionResult } from "./sessions.js";
import type { AgentOrchestrator } from "../../src/orchestrator/AgentOrchestrator.js";
import type { NewsComparisonResult, ScrapedArticle } from "../../src/types.js";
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
  articles: ScrapedArticle[],
  reason: string,
): NewsComparisonResult {
  const matchedHeadlines = matchHeadlines(topic, articles).slice(0, 20);
  const summary =
    articles.length === 0
      ? "None of the news sources could be reached, so there is nothing to compare right now."
      : matchedHeadlines.length === 0
        ? `${reason} No current headlines matched "${topic}".`
        : `${reason} These are the current headlines that match "${topic}".`;

  return {
    topic,
    summary,
    lastUpdated: new Date().toISOString(),
    synthesis: { overallAnalysis: "", keyTakeaway: "", claims: [] },
    sourcesFound: [],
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
 * @param sessionId      Unique session ID for Pusher progress events.
 * @param orchestrator   Optional multi-agent orchestrator (NVIDIA NIMs pipeline).
 */
export async function runComparison(
  topic: string,
  sessionId: string,
  orchestrator?: AgentOrchestrator,
): Promise<void> {
  // 1. Check cache first --------------------------------------------
  await stage(sessionId, "scraper", "Checking for cached comparison…", 0);

  const cached = await getCachedComparison(topic);
  if (cached) {
    const label = cached.stale ? "stale" : "fresh";
    log.info({ topic, label }, "Cache hit - returning cached result");
    setSessionResult(sessionId, cached.data);
    await stageDone(sessionId, "scraper", `Found ${label} cached result`, 20);
    await stageDone(sessionId, "orchestrator", "Returning cached result", 100, {
      result: cached.data,
    });
    return;
  }

  // 2. Scrape / fetch articles --------------------------------------
  await stage(sessionId, "scraper", "Fetching latest Trinidad news headlines…", 10);

  let allScraped: ScrapedArticle[] = [];
  let matchedArticlesCount = 0;

  try {
    allScraped = await fetchAllNewsCached();
    matchedArticlesCount = matchHeadlines(topic, allScraped).length;
  } catch (scrapErr) {
    log.warn({ err: scrapErr }, "Non-blocking scraper fetch failure");
  }

  await stageDone(
    sessionId,
    "scraper",
    `Scanned ${allScraped.length} headlines (${matchedArticlesCount} topic matches)`,
    25,
    { total: allScraped.length, matched: matchedArticlesCount },
  );

  // 3. Multi-agent NVIDIA pipeline ----------------------------------
  let reason = "AI analysis is not configured on this server.";
  if (orchestrator && allScraped.length > 0) {
    try {
      const { result, cost } = await traceComparison(topic, sessionId, () =>
        orchestrator.compareNews(topic, allScraped, sessionId),
      );
      setSessionResult(sessionId, result);
      log.info({ topic, cost: Number(cost.toFixed(5)) }, "NVIDIA multi-agent complete");
      return;
    } catch (err) {
      log.error({ topic, err: (err as Error).message }, "NVIDIA orchestrator failed");
      reason = "AI analysis is temporarily unavailable.";
    }
  }

  // 4. No analysis: show only what was really scraped, and don't cache it
  const result = buildUnavailableResult(topic, allScraped, reason);
  setSessionResult(sessionId, result);
  await stageDone(sessionId, "orchestrator", "Analysis unavailable", 100, { result });
}
