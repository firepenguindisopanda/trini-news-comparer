import axios from "axios";
import * as cheerio from "cheerio";
import Parser from "rss-parser";
import {
  getCachedArticles,
  setCachedArticles,
  getCachedAllArticles,
  setCachedAllArticles,
  invalidateArticleCaches,
  type NewsSnapshot,
} from "./server/services/cache.js";
import { childLogger } from "./server/services/logger.js";
import { cleanText, htmlToParagraphs, saveFeedTexts, type StoredText } from "./server/services/articleReader.js";
import { buildPool, keepHeadlines, type HeadlinePool } from "./server/services/headlinePool.js";
import { noteVisit, USER_AGENT } from "./server/services/politeness.js";

const log = childLogger({ module: "scraper" });

export interface ScrapedArticle {
  title: string;
  link: string;
  pubDate: string;
  source: string;
}

const parser = new Parser({ timeout: 5000, headers: { "User-Agent": USER_AGENT } });

/** Longest any single source may hold up a scrape. */
const SOURCE_TIMEOUT_MS = 18_000;

/** Resolve to an empty list if a source takes too long, so one site can't stall the rest. */
export async function withSourceTimeout(
  source: string,
  work: Promise<ScrapedArticle[]>,
  ms = SOURCE_TIMEOUT_MS,
): Promise<ScrapedArticle[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ScrapedArticle[]>((resolve) => {
    timer = setTimeout(() => {
      log.warn({ source, timeoutMs: ms }, "Source timed out");
      resolve([]);
    }, ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const axiosInstance = axios.create({
  // TTT's feed can take 10 seconds.
  timeout: 16_000,
  // Far above any real page. Stops a broken or hostile one from tying up the server.
  maxContentLength: 5_000_000,
  headers: {
    "User-Agent": USER_AGENT,
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.5",
    "Cache-Control": "no-cache",
    "Pragma": "no-cache",
    "Connection": "keep-alive"
  }
});

interface FeedItem {
  title: string;
  link: string;
  pubDate: string;
  /** Full article HTML, if the feed carries it. */
  html: string;
  excerpt: string;
}

/** Get a page, waiting this long before each further try if the site says "too many requests". */
async function getPatiently(url: string, [wait, ...laterWaits]: number[]) {
  try {
    return await axiosInstance.get(url);
  } catch (err) {
    if (wait === undefined || (err as { response?: { status?: number } }).response?.status !== 429) throw err;
    await new Promise((resolve) => setTimeout(resolve, wait));
    return getPatiently(url, laterWaits);
  }
}

export async function fetchRssFeed(url: string, waitsMs: number[] = []): Promise<FeedItem[]> {
  try {
    const response = await getPatiently(url, waitsMs);
    const feed = await parser.parseString(response.data);
    return (feed.items || []).map((item) => ({
      title: item.title?.trim() || "No Title",
      link: item.link?.trim() || url,
      pubDate: item.pubDate || item.isoDate || "",
      html: (item as Record<string, string>)["content:encoded"] || "",
      excerpt: item.contentSnippet || "",
    }));
  } catch (err) {
    log.warn({ err: (err as Error).message, url }, "Failed to fetch feed");
    return [];
  }
}

/** Headlines from a feed. Any article text it carries is kept for the article reader. */
async function fetchFeedArticles(url: string, source: string): Promise<ScrapedArticle[]> {
  const items = await fetchRssFeed(url);
  const texts: Record<string, StoredText> = {};
  for (const item of items) {
    const full = htmlToParagraphs(item.html, "p").filter((p) => !/^The post .* (?:appeared first|first appeared) on/.test(p));
    const excerpt = cleanText(item.excerpt.split(/The post .* (?:appeared first|first appeared) on/)[0]);
    if (full.length > 0) texts[item.link] = { paragraphs: full, basis: "article" };
    else if (excerpt) texts[item.link] = { paragraphs: [excerpt], basis: "excerpt" };
  }
  await saveFeedTexts(texts);
  return items.map(({ title, link, pubDate }) => ({ title: cleanText(title), link, pubDate, source }));
}

/**
 * Headlines alone, for outlets whose text we don't use. Neither the Express nor
 * TV6 puts whole articles in its feed, and the summaries it does include are left there.
 */
async function fetchFeedHeadlines(url: string, source: string, waitsMs?: number[]): Promise<ScrapedArticle[]> {
  const items = await fetchRssFeed(url, waitsMs);
  return items.map(({ title, link, pubDate }) => ({ title: cleanText(title), link, pubDate, source }));
}

const newestFrom = (site: string, section = "") =>
  `${site}/search/?f=rss&t=article${section && `&c=${section}`}&l=25&s=start_time&sd=desc`;

// 1. Trinidad Express Feed (RSS), or its page when the feed is refused
export async function fetchExpress(): Promise<ScrapedArticle[]> {
  const articles = await fetchFeedHeadlines(newestFrom("https://trinidadexpress.com", "news/local"), "Trinidad Express");
  return articles.length > 0 ? articles : fetchExpressPage();
}

async function fetchExpressPage(): Promise<ScrapedArticle[]> {
  try {
    const url = "https://trinidadexpress.com/news/local/";
    const response = await axiosInstance.get(url);
    const $ = cheerio.load(response.data);
    const articles: ScrapedArticle[] = [];
    const seen = new Set<string>();

    $("a").each((i, el) => {
      const href = $(el).attr("href");
      if (!href) return;

      // Filter local news articles
      if (href.includes("/article_") && href.endsWith(".html")) {
        // Exclude social sharing links (e.g., wa.me, facebook, twitter)
        if (href.includes("sharer.php") || href.includes("twitter.com/intent") || href.includes("wa.me")) {
          return;
        }

        const fullUrl = href.startsWith("http") ? href : `https://trinidadexpress.com${href}`;
        const title = cleanText($(el).text());

        if (title && title.length > 10 && !seen.has(fullUrl)) {
          seen.add(fullUrl);
          articles.push({
            title,
            link: fullUrl,
            pubDate: $(el).closest("article").find("time[datetime]").attr("datetime") || "",
            source: "Trinidad Express"
          });
        }
      }
    });

    return articles;
  } catch (err: any) {
    log.warn({ err: err.message, source: "Trinidad Express" }, "Failed to scrape source");
    return [];
  }
}

/** TV6's feed often answers 429, then works within 10 seconds. Must fit in SOURCE_TIMEOUT_MS. */
const TV6_WAITS_MS = [3_000, 6_000];

/** TV6's daily forecast and whole-programme videos, such as "WEATHER 22ND DEC 2026". */
const TV6_PROGRAMME = /^(?:weather \d|morning edition\b)/i;

// TV6 News Feed (RSS)
export async function fetchTV6(): Promise<ScrapedArticle[]> {
  const articles = await fetchFeedHeadlines(newestFrom("https://www.tv6tnt.com"), "TV6 News", TV6_WAITS_MS);
  return articles.filter(({ title }) => !TV6_PROGRAMME.test(title));
}

// 2. Trinidad Guardian Scraper
export async function fetchGuardian(): Promise<ScrapedArticle[]> {
  try {
    const url = "https://www.guardian.co.tt/";
    noteVisit(new URL(url).hostname);
    const response = await axiosInstance.get(url);
    const $ = cheerio.load(response.data);
    const articles: ScrapedArticle[] = [];
    const seen = new Set<string>();

    $("a").each((i, el) => {
      const href = $(el).attr("href");
      if (!href) return;

      // Filter relative news, business, sports, opinion, article links
      const isArticleUrl = (
        href.startsWith("/news/") || 
        href.startsWith("/article/") || 
        href.startsWith("/business/") || 
        href.startsWith("/sports/") || 
        href.startsWith("/opinion/")
      ) && href.includes("-6.2.");

      if (isArticleUrl) {
        const fullUrl = `https://www.guardian.co.tt${href}`;
        
        let title = "";
        // Look for internal heading classes or tags
        const headlineEl = $(el).find(".headline, .textelement-headline, .title, h1, h2, h3, h4");
        if (headlineEl.length > 0) {
          title = $(headlineEl[0]).text().trim().replace(/\s+/g, " ");
        } else {
          title = $(el).text().trim().replace(/\s+/g, " ");
        }

        // Clean up title from common noise (e.g. if it concatenated author name or "by ...")
        title = cleanText(title);

        if (title && title.length > 12 && !seen.has(fullUrl)) {
          seen.add(fullUrl);
          articles.push({
            title,
            link: fullUrl,
            pubDate: "", // Not on the front page; the article reader finds it
            source: "Trinidad Guardian"
          });
        }
      }
    });

    return articles;
  } catch (err: any) {
    log.warn({ err: err.message, source: "Trinidad Guardian" }, "Failed to scrape source");
    return [];
  }
}

// 3. Newsday Scraper (Historical Archive - ceased January 2026)
export async function fetchNewsday(): Promise<ScrapedArticle[]> {
  try {
    const url = "https://newsday.co.tt/";
    const response = await axiosInstance.get(url);
    const $ = cheerio.load(response.data);
    const articles: ScrapedArticle[] = [];
    const seen = new Set<string>();

    $("a").each((i, el) => {
      const href = $(el).attr("href");
      if (!href) return;

      // Match newsday date articles (e.g. https://newsday.co.tt/2026/01/31/slug/)
      const match = href.match(/^https:\/\/newsday\.co\.tt\/(\d{4})\/(\d{2})\/(\d{2})\/([^\/]+)\/?$/);
      if (match) {
        const titleText = $(el).text().trim().replace(/\s+/g, " ");
        let title = titleText;

        const headingEl = $(el).find("h1, h2, h3, h4, h5, h6, .headline, .title");
        if (headingEl.length > 0) {
          title = $(headingEl[0]).text().trim().replace(/\s+/g, " ");
        }

        if (title && title.length > 10 && !seen.has(href)) {
          seen.add(href);
          
          // Formulate the date from URL match
          const year = match[1];
          const month = match[2];
          const day = match[3];
          const pubDate = new Date(`${year}-${month}-${day}T12:00:00Z`).toISOString();

          articles.push({
            title,
            link: href,
            pubDate,
            source: "Newsday"
          });
        }
      }
    });

    return articles;
  } catch (err: any) {
    log.warn({ err: err.message, source: "Newsday" }, "Failed to scrape source");
    return [];
  }
}

// 4. CNC3 News Feed (RSS)
export async function fetchCNC3(): Promise<ScrapedArticle[]> {
  return fetchFeedArticles("https://www.cnc3.co.tt/feed/", "CNC3 News");
}

// 5. TTT News Feed (RSS)
export async function fetchTTT(): Promise<ScrapedArticle[]> {
  return fetchFeedArticles("https://www.ttt.live/feed/", "TTT News");
}

// 6. Wired868 Feed (RSS)
export async function fetchWired868(): Promise<ScrapedArticle[]> {
  return fetchFeedArticles("https://wired868.com/feed/", "Wired868");
}

// Aggregates all news from all sources in parallel, and keeps the headlines for later comparisons
export async function fetchAllNews(): Promise<ScrapedArticle[]> {
  const [express, guardian, cnc3, ttt, tv6, wired868, newsday] = await Promise.all([
    withSourceTimeout("Trinidad Express", fetchExpress()),
    withSourceTimeout("Trinidad Guardian", fetchGuardian()),
    withSourceTimeout("CNC3 News", fetchCNC3()),
    withSourceTimeout("TTT News", fetchTTT()),
    withSourceTimeout("TV6 News", fetchTV6()),
    withSourceTimeout("Wired868", fetchWired868()),
    withSourceTimeout("Newsday", fetchNewsday())
  ]);

  const articles = [
    ...express,
    ...guardian,
    ...cnc3,
    ...ttt,
    ...tv6,
    ...wired868,
    ...newsday
  ];
  await keepHeadlines(articles);
  return articles;
}

//
// Cached variants
//

/**
 * Like `fetchAllNews()` but checks the Upstash Redis cache first.
 *
 * Cache HIT  to returns cached data immediately (< 10 ms)
 * Cache MISS to runs the live scraper, seeds the cache, returns fresh data
 *
 * Accepts an optional `force` flag to bypass the cache (e.g. user clicked refresh).
 */
export async function fetchNewsSnapshot(force = false): Promise<NewsSnapshot> {
  if (!force) {
    const cached = await getCachedAllArticles();
    if (cached) {
      log.debug("Cache HIT for aggregated articles");
      return cached;
    }
  }

  log.info("Cache MISS - scraping live");
  const fresh = await fetchAllNews();
  const snapshot: NewsSnapshot = { articles: fresh, checkedAt: new Date().toISOString() };

  // Seed the aggregated cache
  await setCachedAllArticles(snapshot);

  // Also seed per‑source caches
  const bySource = new Map<string, ScrapedArticle[]>();
  for (const article of fresh) {
    const arr = bySource.get(article.source) || [];
    arr.push(article);
    bySource.set(article.source, arr);
  }
  for (const [source, articles] of bySource) {
    await setCachedArticles(articles, source);
  }

  return snapshot;
}

/** The articles alone, for callers that don't need to know when they were checked. */
export async function fetchAllNewsCached(): Promise<ScrapedArticle[]> {
  return (await fetchNewsSnapshot()).articles;
}

/** What comparisons search: the latest check plus the last two days. */
export async function fetchHeadlinePool(): Promise<HeadlinePool> {
  return buildPool(await fetchAllNewsCached());
}

/**
 * Force-refresh the cache by re-scraping all sources and re-seeding.
 * Useful for the manual "Recrawl" button in the UI.
 */
export async function refreshAllNews(): Promise<NewsSnapshot> {
  await invalidateArticleCaches();
  return fetchNewsSnapshot(); // will now miss and re-scrape
}

// Simple text-matching search to compare framing across headlines
export function searchHeadlines(articles: ScrapedArticle[], query: string): ScrapedArticle[] {
  if (!query) return articles;
  const lowercaseQuery = query.toLowerCase();
  
  // Custom ranker: Exact match in title gets highest rank, then keyword matches
  return articles
    .filter(article => article.title.toLowerCase().includes(lowercaseQuery))
    .sort((a, b) => {
      const aExact = a.title.toLowerCase() === lowercaseQuery;
      const bExact = b.title.toLowerCase() === lowercaseQuery;
      if (aExact && !bExact) return -1;
      if (!aExact && bExact) return 1;
      return 0;
    });
}
