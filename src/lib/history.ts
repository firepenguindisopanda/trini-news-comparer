/** Past comparisons, kept in this browser only. */

import type { NewsComparisonResult } from "../types";

export interface HistoryEntry {
  /** Comparison ID, or null for entries made before comparisons had addresses. */
  id: string | null;
  topic: string;
  summary: string;
  /** ISO date, or "" when unknown. */
  at: string;
  /** Kept until the reader removes it. */
  saved?: boolean;
  /** When the link stops working, in milliseconds since 1970. */
  until?: number;
}

const KEY = "news_compare_history";
/** Saved entries come on top of these. */
const MAX_RECENT = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

/** Reads entries, including the older format, and skips anything malformed. */
export function parseHistory(raw: string | null): HistoryEntry[] {
  let items: unknown;
  try {
    items = JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(items)) return [];

  return items.flatMap((item): HistoryEntry[] => {
    if (typeof item?.topic !== "string" || !item.topic) return [];
    const id = typeof item.id === "string" ? item.id : "";
    // Older IDs were the time in milliseconds.
    const oldTime = /^\d{13}$/.test(id) ? new Date(Number(id)).toISOString() : "";
    return [
      {
        id: UUID.test(id) ? id : null,
        topic: item.topic,
        summary: String(item.summary ?? item.summarySnapshot ?? ""),
        at: typeof item.at === "string" ? item.at : oldTime,
        saved: item.saved === true,
        ...(typeof item.until === "number" && { until: item.until }),
      },
    ];
  });
}

const sameTopic = (a: HistoryEntry, b: HistoryEntry) => a.topic.toLowerCase() === b.topic.toLowerCase();
/** Entries without an ID have only their topic to go by. */
const same = (a: HistoryEntry, b: HistoryEntry) => a.id === b.id && (a.id !== null || sameTopic(a, b));

/** Newest first. A new comparison replaces an earlier one on its topic, unless that one was saved. */
export function withEntry(entries: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  const known = entries.find((e) => same(e, entry));
  const others = entries.filter((e) => !same(e, entry) && (e.saved || !sameTopic(e, entry)));
  let recent = 0;
  return [{ ...entry, saved: entry.saved ?? known?.saved ?? false }, ...others].filter(
    (e) => e.saved || ++recent <= MAX_RECENT,
  );
}

export function withoutEntry(entries: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  return entries.filter((e) => !same(e, entry));
}

export function resultEntry(id: string, result: NewsComparisonResult, expiresAt: number | null): HistoryEntry {
  const { topic, summary, lastUpdated } = result;
  return { id, topic, summary, at: lastUpdated, ...(expiresAt && { until: expiresAt }) };
}

// Storage can be blocked by the browser. History is a convenience, so carry on without it.
export function loadHistory(): HistoryEntry[] {
  try {
    return parseHistory(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

/** Applies a change to what is stored now, so another tab's entries survive. Returns null if storage is blocked. */
export function updateHistory(change: (entries: HistoryEntry[]) => HistoryEntry[]): HistoryEntry[] | null {
  const next = change(loadHistory());
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    return next;
  } catch {
    return null;
  }
}
