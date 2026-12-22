/**
 * Polite fetching: identifies the app honestly, obeys robots.txt, and leaves
 * the gap between requests that each site asks for.
 *
 * The gap is tracked per process, so the web server and worker each keep it.
 */

import robotsParser from "robots-parser";

type Robot = ReturnType<typeof robotsParser>;

export const USER_AGENT = "TriniNewsComparer/1.0";
const DEFAULT_DELAY_MS = 2_000;
const ROBOTS_TTL_MS = 24 * 60 * 60_000;

const lastVisit = new Map<string, number>();
const robotsCache = new Map<string, { robots: Robot; expires: number }>();

/** Record a request made elsewhere (such as a headline scrape) to this host. */
export function noteVisit(host: string, at = Date.now()): void {
  lastVisit.set(host, Math.max(at, lastVisit.get(host) ?? 0));
}

/** Wait for this host's next free slot. Returns false if that is after the deadline. */
export async function waitTurn(host: string, delayMs: number, deadline: number): Promise<boolean> {
  const now = Date.now();
  const slot = Math.max(now, (lastVisit.get(host) ?? 0) + delayMs);
  if (slot > deadline) return false;
  lastVisit.set(host, slot);
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
  return true;
}

/** Whether robots.txt allows this URL, and the delay it asks for. Unreadable rules mean no. */
export async function checkRobots(url: string): Promise<{ allowed: boolean; delayMs: number }> {
  const { origin } = new URL(url);
  let entry = robotsCache.get(origin);
  if (!entry || entry.expires < Date.now()) {
    const robotsUrl = `${origin}/robots.txt`;
    const response = await fetch(robotsUrl, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(8_000),
    });
    // A missing file means no rules; any other failure means we don't know.
    if (!response.ok && response.status !== 404) return { allowed: false, delayMs: DEFAULT_DELAY_MS };
    const body = response.ok ? await response.text() : "";
    entry = { robots: robotsParser(robotsUrl, body), expires: Date.now() + ROBOTS_TTL_MS };
    robotsCache.set(origin, entry);
  }
  return {
    allowed: entry.robots.isAllowed(url, USER_AGENT) !== false,
    delayMs: (entry.robots.getCrawlDelay(USER_AGENT) ?? DEFAULT_DELAY_MS / 1000) * 1000,
  };
}
