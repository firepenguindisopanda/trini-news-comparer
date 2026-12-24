import type { ComparisonProgress, NewsComparisonResult, ScrapedArticle, Story } from "../types";
import { plural } from "./format";

// Set through Vite env when the API lives under a sub-path, e.g. /news-comparer
const API_BASE = import.meta.env.VITE_API_BASE_URL || "";

export interface ComparisonStatus {
  topic: string;
  status: "queued" | "completed" | "failed";
  /** Milliseconds since the comparison was requested. */
  elapsed: number;
  /** Milliseconds since 1970, or null when the link may stop working sooner than planned. */
  expiresAt: number | null;
  /** Only meaningful while the status is "queued". */
  progress: ComparisonProgress;
  result: NewsComparisonResult | null;
}

export interface Headlines {
  articles: ScrapedArticle[];
  /** Found in two or more outlets over the last two days, widest coverage first. */
  stories: Story[];
  /** ISO date. */
  checkedAt: string;
  outlets: { expected: number; notLoaded: string[] };
}

/** An error whose message is written for the reader. */
export class ApiError extends Error {
  /** Set when the headlines are a good place to go next. */
  constructor(message: string, readonly offerHeadlines = false) {
    super(message);
  }
}

export async function fetchHeadlines(signal?: AbortSignal): Promise<Headlines> {
  const res = await fetch(`${API_BASE}/api/news/latest`, { signal });
  if (!res.ok) throw new ApiError("The headlines couldn't be loaded.");
  return res.json();
}

/**
 * Starts a comparison and returns its ID. This may be a recent one of the same
 * topic. With `rerun`, only one from the last hour is reused.
 */
export async function startComparison(topic: string, rerun = false): Promise<string> {
  const res = await fetch(`${API_BASE}/api/news/compare`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic, rerun }),
  }).catch(() => {
    throw new ApiError("We couldn't reach the server. Check your connection and try again.");
  });

  if (res.status === 429) {
    const body = await res.json().catch(() => null);
    if (body?.dailyLimit) {
      throw new ApiError("We've reached today's limit for new comparisons. You can start one after midnight, Trinidad time.", true);
    }
    const seconds = Number(body?.retryAfterSeconds);
    const wait = seconds > 0 ? plural(seconds, "second") : "a minute";
    throw new ApiError(`That's a lot of comparisons in a short time. You can start another in ${wait}.`, true);
  }
  if (!res.ok) throw new ApiError("The comparison couldn't be started. Try again.");

  const data = await res.json();
  if (data.status === "rejected") {
    throw new ApiError(data.message || "We couldn't match that to a news topic.", true);
  }
  return data.sessionId;
}

/** Returns null when the server no longer has this comparison. */
export async function fetchComparison(id: string, signal?: AbortSignal): Promise<ComparisonStatus | null> {
  const res = await fetch(`${API_BASE}/api/news/compare/status/${encodeURIComponent(id)}`, { signal });
  if (res.status === 404) return null;
  if (!res.ok) throw new ApiError("The comparison couldn't be loaded.");
  return res.json();
}
