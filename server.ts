import express from "express";
import compression from "compression";
import path from "path";
import dotenv from "dotenv";
import crypto from "crypto";
import pinoHttp from "pino-http";
import { fetchHeadlinePool, fetchNewsSnapshot, refreshAllNews } from "./scraper.js";
import { cacheHealth, getClient, getRecentComparisonId, normaliseTopic, setRecentComparisonId, TTL } from "./server/services/cache.js";
import { rateLimiter } from "./server/middleware/rateLimiter.js";
import { runComparison } from "./server/services/comparisonRunner.js";
import { AgentOrchestrator } from "./src/orchestrator/AgentOrchestrator.js";
import { resolveModels } from "./src/orchestrator/models.js";
import { createNimClassifier } from "./server/services/nimClassifier.js";
import { balanceBySource } from "./server/services/headlineMatcher.js";
import { buildPool } from "./server/services/headlinePool.js";
import { groupStories } from "./server/services/storyGroups.js";
import logger, { childLogger } from "./server/services/logger.js";
import { ComparisonStore, START } from "./server/services/comparisonStore.js";
import { DailyLimit, dailyLimit, secondsUntilReset } from "./server/services/dailyLimit.js";
import { requireAdmin } from "./server/middleware/requireAdmin.js";
import { RERUN_AFTER_MS } from "./src/lib/comparisonRules.js";
import { OUTLETS } from "./src/lib/outlets.js";
import { checkInput } from "./server/services/inputGuardrail.js";
import { getOrGenerateBrief, generateBrief } from "./server/services/briefComposer.js";

// Load environment variables
dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const log = childLogger({ module: "server" });

// Initialize NVIDIA NIMs multi-agent orchestrator
const nvidiaApiKey = process.env.NVIDIA_NIM_API_KEY || "";
if (!nvidiaApiKey) {
  log.warn("NVIDIA_NIM_API_KEY not set - multi-agent pipeline disabled");
}

const orchestrator: AgentOrchestrator | undefined = nvidiaApiKey
  ? new AgentOrchestrator({ nvidiaApiKey, ...resolveModels(process.env) })
  : undefined;

if (orchestrator) {
  log.info({ models: orchestrator.getModels() }, "NVIDIA orchestrator initialised");
}

const comparisons = new ComparisonStore(getClient());
const dailyComparisons = new DailyLimit(dailyLimit());

// Input guardrail classifier (layer 3: NIM topic check)
const inputClassifier = nvidiaApiKey
  ? createNimClassifier(nvidiaApiKey, resolveModels(process.env).guardrailModel)
  : undefined;

// For the host's health checks. They come every few seconds, so this must not use Redis or be logged.
app.get("/api/live", (_req, res) => {
  res.json({ status: "ok" });
});

// Regular Express middleware
app.use(compression());
app.use(express.json());

// Request logging via pino-http
app.use(
  pinoHttp({
    logger: logger as any,
    autoLogging: {
      ignore: (req) => req.url === "/api/cache/health",
    },
  }),
);

// Comparisons can repeat allegations about real people, so keep them out of search engines.
app.use((req, res, next) => {
  if (/\/c\/[^/]+\/?$/.test(req.path)) res.setHeader("X-Robots-Tag", "noindex");
  next();
});

// These pages are mostly headlines, so have the browser fetch them alongside the script instead of after it.
// The address is relative, so it also works under a sub-path. It must match fetchHeadlines in src/lib/api.ts.
app.get(["/", "/headlines"], (_req, res, next) => {
  res.setHeader("Link", '<api/news/latest>; rel="preload"; as="fetch"; crossorigin="anonymous"');
  next();
});

// General health check -------------------------------------------------
app.get("/api/health", async (_req, res) => {
  const redis = await cacheHealth();
  res.json({
    status: "ok",
    uptime: process.uptime(),
    redis,
    nim: { configured: Boolean(nvidiaApiKey) },
    timestamp: new Date().toISOString(),
  });
});

// Cache health check --------------------------------------------------
app.get("/api/cache/health", async (_req, res) => {
  const health = await cacheHealth();
  res.json(health);
});

/** Stories on the Today page. */
const MAX_STORIES = 8;

// Latest scraped articles (cached) -----------------------------------
app.get("/api/news/latest", rateLimiter({ max: 30, windowSec: 60, prefix: "rate:news" }), async (req, res) => {
  const force = req.query.force === "true";

  try {
    const { articles: allArticles, checkedAt } = force ? await refreshAllNews() : await fetchNewsSnapshot();

    const pool = await buildPool(allArticles);

    // Tell the client whether this is cached data
    res.setHeader("X-Cache", force ? "MISS" : "HIT");

    res.json({
      count: allArticles.length,
      articles: balanceBySource(allArticles, 60),
      stories: groupStories(pool.articles).slice(0, MAX_STORIES),
      cached: !force,
      checkedAt,
      outlets: { expected: OUTLETS.filter((o) => !o.closed).length, notLoaded: pool.notLoaded },
    });
  } catch (error: any) {
    log.error({ err: error }, "Error fetching latest scraped news");
    res.status(500).json({ error: "Failed to fetch live scraped headlines", details: error.message });
  }
});

//
// Compare coverage (cached + async with Pusher progress) ---------------
app.post(
  "/api/news/compare",
  rateLimiter({ max: 10, windowSec: 60, prefix: "rate:compare" }),
  async (req, res) => {
    const { topic } = req.body;

    if (!topic || typeof topic !== "string") {
      res.status(400).json({ error: "A valid 'topic' string is required." });
      return;
    }

    // Send the reader to a recent comparison of the same topic, if there is one.
    // Asking for a rerun only skips results that are old enough to have changed.
    const maxAge = req.body.rerun === true ? RERUN_AFTER_MS : TTL.COMPARISON * 1000;
    const recentId = await findRecentComparison(topic, maxAge);
    if (recentId) {
      res.status(202).json({ sessionId: recentId, status: "completed" });
      return;
    }

    // Only the AI needs rationing. Taken before the topic check, which uses the AI too.
    const slot = orchestrator ? await dailyComparisons.take() : undefined;
    if (slot === null) {
      res.status(429).json({
        error: "Today's limit for new comparisons has been reached.",
        dailyLimit: true,
        retryAfterSeconds: secondsUntilReset(),
      });
      return;
    }

    // Fetch cached articles to check if the topic matches a known headline
    let knownHeadlines: string[] = [];
    try {
      knownHeadlines = (await fetchHeadlinePool()).articles.map((a) => a.title);
    } catch {
      // Non-blocking - headlines from the feed just won't auto-pass Layer 3
    }

    // Input guardrail (3 layers: structural -> regex -> NIM classifier)
    const guardrailResult = await checkInput(topic, inputClassifier, knownHeadlines);
    if (!guardrailResult.allowed) {
      await slot?.giveBack();
      res.status(202).json({ status: "rejected", message: guardrailResult.reason });
      return;
    }

    const sessionId = crypto.randomUUID();
    await comparisons.create(sessionId, topic);

    // Runs in the background. The page follows it through the status endpoint.
    runComparison(topic, sessionId, orchestrator, (change) => comparisons.progress(sessionId, change))
      .then(async ({ result, complete }) => {
        await comparisons.finish(sessionId, result);
        if (complete) await setRecentComparisonId(topic, sessionId);
      })
      .catch(async (err) => {
        log.error({ err, topic }, "Background comparison runner failed");
        await comparisons.fail(sessionId);
      });

    res.status(202).json({ sessionId, status: "queued" });
  },
);

async function findRecentComparison(topic: string, maxAgeMs: number): Promise<string | null> {
  const id = await getRecentComparisonId(topic, maxAgeMs);
  if (!id) return null;
  try {
    // It may have been deleted, or belong to another topic with the same hash.
    const record = await comparisons.get(id);
    return record?.status === "completed" && sameTopic(record.topic, topic) ? id : null;
  } catch {
    return null;
  }
}

const sameTopic = (a: string, b: string) => normaliseTopic(a) === normaliseTopic(b);

// One comparison: still running, or finished within the last 30 days -------
app.get("/api/news/compare/status/:sessionId", async (req, res) => {
  const { sessionId } = req.params;
  res.setHeader("Cache-Control", "no-store");

  try {
    const record = await comparisons.get(sessionId);
    if (!record) {
      res.status(404).json({ error: "Comparison not found" });
      return;
    }
    res.json({
      sessionId,
      topic: record.topic,
      status: record.status,
      elapsed: Date.now() - record.createdAt,
      expiresAt: record.expiresAt,
      progress: record.progress ?? START,
      result: record.result,
    });
  } catch (err) {
    // Not a 404: the comparison may well exist.
    log.error({ err: (err as Error).message }, "Could not look up a comparison");
    res.status(503).json({ error: "Comparisons are temporarily unavailable" });
  }
});

// Admin: delete a comparison before its 30 days are up (gated by ADMIN_KEY)
app.delete(
  "/api/admin/comparisons/:sessionId",
  rateLimiter({ max: 10, windowSec: 60, prefix: "rate:admin-delete" }),
  requireAdmin,
  async (req, res) => {
    try {
      const existed = await comparisons.remove(req.params.sessionId);
      log.info({ sessionId: req.params.sessionId, existed }, "Admin comparison delete");
      if (existed) res.status(204).end();
      else res.status(404).json({ error: "Comparison not found" });
    } catch (err) {
      log.error({ err: (err as Error).message }, "Could not delete a comparison");
      res.status(503).json({ error: "Could not confirm the delete. Try again." });
    }
  },
);

// Daily brief -----------------------------------------------
app.get("/api/brief/latest", rateLimiter({ max: 10, windowSec: 60, prefix: "rate:brief" }), async (_req, res) => {
  try {
    const brief = await getOrGenerateBrief(inputClassifier);
    if (!brief) {
      res.status(404).json({ error: "No brief available yet." });
      return;
    }
    res.json(brief);
  } catch (error: any) {
    log.error({ err: error }, "Failed to get brief");
    res.status(500).json({ error: "Failed to generate brief." });
  }
});

// Admin: force brief refresh (gated by ADMIN_KEY)
app.post("/api/admin/brief/refresh", rateLimiter({ max: 3, windowSec: 60, prefix: "rate:admin-brief" }), requireAdmin, (_req, res) => {
  generateBrief(inputClassifier)
    .then((brief) => log.info({ stories: brief.topStories.length }, "Admin brief refresh complete"))
    .catch((err) => log.error({ err }, "Admin brief refresh failed"));
  res.status(202).json({ status: "queued", message: "Brief refresh started. The outcome is in the server log." });
});

// Configure Vite middleware for development or Static Asset serving for production
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    // Loaded only here. It is slow to load and not installed in production.
    const { createServer } = await import("vite");
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");

    // Static assets (JS/CSS bundles are hashed - safe to cache forever)
    app.use(
      express.static(distPath, {
        maxAge: "1y",
        immutable: true,
        setHeaders(res, filePath) {
          // HTML must never be cached (it contains the SPA shell)
          if (filePath.endsWith(".html")) {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
          }
        },
      }),
    );

    // SPA fallback - serve index.html for all non-asset routes
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"), {
        headers: { "Cache-Control": "no-cache, no-store, must-revalidate" },
      });
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    log.info({ port: PORT }, "Server started");
  });
}

startServer();
