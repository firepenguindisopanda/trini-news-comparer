# Trinidad News Comparer

**Deconstruct slant, framing, and omissions across major Trinidadian news sources.**

An open platform that reveals how different newsrooms cover the same story - powered by a multi-agent NVIDIA NIMs LLM pipeline.

> "When someone shares misinformation that confirms their world view, they are not just passing along bad information - they are participating in a system that rewards intellectual shortcuts over careful analysis, emotional reaction over thoughtful consideration, and tribal loyalty over independent judgement. The algorithm feeds them more of the curated content. This is what researchers call **filter bubbles**."

This tool is not a replacement for reading articles. It is a lens to help you see the editorial choices each newsroom makes - so you can read more critically and compare coverage before forming an opinion.

---

## See it work

![A search for "T&TEC surcharge" runs, then shows which outlets reported each fact. Choosing a box shows the quote behind it.](docs/images/demo.gif)

A live comparison from 23 December 2026. The wait, about 45 seconds, is sped up.

**How they differ.** Each statement opens to the quotes behind it.

![A list of differences between outlets, with one opened to show a highlighted quote from Wired868 and one from CNC3](docs/images/differ.png)

**Headlines.** Search the latest stories, filter them by outlet, and compare any of them.

![The headlines page filtered to five stories about the surcharge](docs/images/headlines.png)

**On a phone.** Each fact opens to every outlet's answer.

<img src="docs/images/mobile.png" width="300" alt="The phone layout, with one fact open to show quotes from the Guardian and CNC3">

---

## Architecture

```
User -> Express API (202 Accepted)
         │
         ├─ Compared in the last 24 h? -> Open that comparison
         │
         └─ Otherwise -> Start a new comparison in the background
                          │
                          ├─ AgentOrchestrator (NVIDIA NIMs, primary)
                          │   ├─ 1. TopicExpander
                          │   ├─ 2. ArticleMatcher    (all headlines, shared evenly by source)
                          │   ├─    Read articles     (code: up to 3 per outlet)
                          │   ├─ 3. SourceAnalyst (parallel per source)
                          │   ├─    FactFinder, then FactChecker per outlet (the grid; code decides each box)
                          │   ├─ 4. CrossSourceSynthesizer
                          │   ├─    Check quotes      (code: every outlet named must be quoted)
                          │   └─ 5. Verifier          (each sentence; failures are labelled)
                          │
                          └─ No AI available: list matching headlines, with no analysis
```

### Where the evidence comes from

The app reads article text only where the outlet's rules allow it, and every quote links to its article. See [docs/SOURCES.md](docs/SOURCES.md) for what is read from each outlet and why.

### Choosing AI models

Fast steps use `nvidia/nemotron-3.5-lightning-30b-a3b`. Matching, the comparison and the check on it use `nvidia/nemotron-3.5-super-vl-120b-a12b`. A second model for the check would be stronger, so set `NVIDIA_VERIFIER_MODEL` if your account can call another large one. Set `NVIDIA_MODEL` to use one model for everything, or use a per-role variable from the [configuration reference](#configuration-reference).

NVIDIA retires hosted models from time to time. Its list also includes some models your account may not be able to call. If the logs show HTTP 404 or 410, choose a current model from [build.nvidia.com](https://build.nvidia.com/models).

### Key Components

| Component | Role |
|-----------|------|
| **AI pipeline** | Topic expansion -> article matching -> per-source analysis and fact checks -> cross-source synthesis -> verification |
| **Circuit Breaker** | After 3 consecutive failures the NVIDIA calls fail-fast for 30s, protecting downstream costs |
| **Redis Cache** | Upstash Redis for scraped articles (5 minutes), headlines to compare (two days after they were last listed) and finished comparisons (30 days, reused for repeat searches for 24 hours), plus the request limits and the daily comparison limit |
| **Pusher Channels** | Optional. Tells the page to refresh its progress at once, instead of at its next 3-second check |
| **Background Worker** | Separate process that scrapes all sources every 5 minutes to keep the cache warm |

### Tech Stack

- **Backend:** Express.js, TypeScript, esbuild
- **Frontend:** React 19, Vite, Tailwind CSS, React Router
- **LLM:** NVIDIA NIMs API, models set by environment variables
- **Cache:** Upstash Redis (REST-based, no TCP needed)
- **Real-Time:** Pusher Channels
- **Deployment:** Render, with checks on GitHub Actions

---

## Prerequisites

- **Node.js** 18+ (tested on 22)
- **NVIDIA NIMs API key** - get one from [build.nvidia.com](https://build.nvidia.com)
- **Upstash Redis** account - [upstash.com](https://upstash.com) (free tier works)
- **Pusher Channels** account - [pusher.com](https://pusher.com) (free tier: 200K messages/day)

---

## Local Setup

### 1. Clone and install

```bash
git clone <your-repo-url>
cd trinidad-news-comparer
npm install
```

### 2. Configure environment

Copy the example env and fill in your keys:

```bash
cp .env.example .env
```

Required variables:

```env
# NVIDIA NIMs - primary LLM provider for the 5-agent pipeline
NVIDIA_NIM_API_KEY="nvapi-your-key-here"

# Upstash Redis - caching and rate limiting
UPSTASH_REDIS_REST_URL="https://your-endpoint.upstash.io"
UPSTASH_REDIS_REST_TOKEN="your-token"

# Pusher Channels - real-time progress events
PUSHER_APP_ID="your-app-id"
PUSHER_KEY="your-key"
PUSHER_SECRET="your-secret"
PUSHER_CLUSTER="us2"
VITE_PUSHER_KEY="your-key"           # Same as PUSHER_KEY (public, bundled in frontend)
VITE_PUSHER_CLUSTER="us2"
```

### 3. Run in development

Start the web server (with Vite dev middleware):

```bash
npm run dev
```

Visit **http://localhost:3000**

Optionally start the background worker in a separate terminal:

```bash
npm run dev:worker
```

The worker checks every outlet each 5 minutes. CNC3 and TTT list only their newest 10 stories, so without it comparisons miss any story that came and went while nobody was using the app.

### 4. Verify it works

- Open the browser -> you should see the Trinidad News Comparer UI
- Click a preset topic or type a custom search
- The 202 Accepted response starts the 5-agent pipeline
- The page shows four steps and the articles as they are found
- After ~15–30s the comparison result renders with source cards

### Building for production

```bash
npm run build
```

Produces three outputs in `dist/`:

| File | Purpose |
|------|---------|
| `dist/index.html` + `assets/` | Frontend SPA (Vite build) |
| `dist/server.cjs` | Express web server |
| `dist/worker.cjs` | Background scrape worker |

---

## Deployment (Render)

[`render.yaml`](render.yaml) sets up the site on Render's free plan, using the [Dockerfile](Dockerfile).

### Before you start

You need a free [Upstash Redis](https://console.upstash.com) database and an [NVIDIA API key](https://build.nvidia.com). [Pusher Channels](https://pusher.com/channels) is optional.

### Steps

1. Push the repo to GitHub and wait for **Checks** to pass on the Actions tab.
2. In the Render dashboard, choose **New > Blueprint** and connect the repo.
3. Enter the values Render asks for. `VITE_PUSHER_KEY` is the same as `PUSHER_KEY`. If you don't use Pusher, delete its lines from `render.yaml` before step 1.
4. When the deploy finishes, open the `onrender.com` address and run a comparison.
5. If you want to delete comparisons early, copy the `ADMIN_KEY` Render made, under **Environment**.

After that, every push to `main` goes live once its checks pass.

### What to expect on the free plan

- The site sleeps after 15 minutes without visitors. The next visitor waits while it starts and collects headlines.
- A deploy or restart stops any comparison that is running. Finished ones are kept in Redis.
- There is no background worker. The site collects headlines when someone needs them, so a quiet day may leave gaps in the two-day headline store.
- The health check is `/api/live`. Don't point it, or an uptime monitor, at `/api/health` or `/api/cache/health`. Those contact Redis every time and could use up Upstash's free allowance.

---

## Configuration Reference

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `NVIDIA_NIM_API_KEY` | Yes | - | NVIDIA NIMs API key |
| `NVIDIA_BASE_URL` | No | `https://integrate.api.nvidia.com/v1` | NVIDIA API address |
| `NVIDIA_MODEL` | No | - | One model for every role below |
| `NVIDIA_EXPANDER_MODEL` | No | `nvidia/nemotron-3.5-lightning-30b-a3b` | Topic expander |
| `NVIDIA_MATCHER_MODEL` | No | `nvidia/nemotron-3.5-super-vl-120b-a12b` | Article matcher |
| `NVIDIA_ANALYST_MODEL` | No | `nvidia/nemotron-3.5-lightning-30b-a3b` | Per-source analyst |
| `NVIDIA_SYNTHESIZER_MODEL` | No | `nvidia/nemotron-3.5-super-vl-120b-a12b` | Cross-source synthesizer |
| `NVIDIA_VERIFIER_MODEL` | No | `nvidia/nemotron-3.5-super-vl-120b-a12b` | Verifier |
| `NVIDIA_GUARDRAIL_MODEL` | No | `nvidia/nemotron-3.5-lightning-30b-a3b` | Input and output safety checks |
| `NVIDIA_FALLBACK_SYNTHESIZER_MODEL` | No | `nvidia/nemotron-3.5-lightning-30b-a3b` | Used when the first synthesis fails |
| `LANGSMITH_TRACING` | No | `false` | Set to `true` to trace AI calls. Sends topics, article text, prompts and replies to LangSmith |
| `LANGSMITH_API_KEY` | No | - | LangSmith key |
| `LANGSMITH_ENDPOINT` | No | `https://api.smith.langchain.com` | LangSmith API address |
| `LANGSMITH_PROJECT` | No | `default` | LangSmith project that receives the traces |
| `UPSTASH_REDIS_REST_URL` | Yes | - | Upstash Redis REST endpoint |
| `UPSTASH_REDIS_REST_TOKEN` | Yes | - | Upstash Redis auth token |
| `PUSHER_APP_ID` | No | - | Pusher Channels app ID |
| `PUSHER_KEY` | No | - | Pusher Channels key (public) |
| `PUSHER_SECRET` | No | - | Pusher Channels secret |
| `PUSHER_CLUSTER` | No | `us2` | Pusher cluster region |
| `VITE_PUSHER_KEY` | No | - | Must match `PUSHER_KEY` (inlined into frontend bundle) |
| `VITE_PUSHER_CLUSTER` | No | `us2` | Must match `PUSHER_CLUSTER` |
| `PORT` | No | `3000` | Port the server listens on. Render sets it |
| `CLIENT_IP_HEADER` | No | - | Header holding the visitor's address, for the request limits. Only use one your host overwrites: `cf-connecting-ip` on Render, `x-real-ip` behind the example Nginx. Without it, everyone behind a proxy shares one limit |
| `DAILY_COMPARISON_LIMIT` | No | `100` | New comparisons allowed each day for all visitors together, counted from midnight in Trinidad. Reused comparisons and rejected topics don't count. `0` stops new ones |
| `WORKER_SCRAPE_INTERVAL_MINUTES` | No | `5` | Background scrape interval |

---

## Limitations & Disclaimer

- **This is NOT a replacement for reading full articles.** AI summaries provide a starting point - always click through to the original source.
- **We do not determine which source is "right."** Every newsroom has an editorial perspective. This tool surfaces differences so you can judge for yourself.
- **We do not display full article text.** Copyright belongs to the respective news organisations.
- **AI analysis quality varies.** LLMs can hallucinate, miss nuance, or mischaracterise tone. Treat the analysis as a suggestive lens, not definitive truth.
- **Caveat lector** - let the reader beware. Cross-reference what you see here with the actual reporting.

---

## Comparison links

Each comparison has its own address, `/c/<id>`, which works for 30 days for anyone who has it. Search engines are asked not to list these pages. Without Redis, links stop working when the server restarts.

To delete one early, set `ADMIN_KEY` on the server, then run:

```
curl -X DELETE -H "Authorization: Bearer <ADMIN_KEY>" https://<your-site>/api/admin/comparisons/<id>
```

A `204` reply means it is gone.

---

## Project Structure

```
├── server.ts                  # Express web server entry point
├── worker.ts                  # Background scrape worker
├── scraper.ts                 # RSS/DOM scraping engine
├── server/
│   └── services/
│       ├── cache.ts           # Upstash Redis cache service
│       ├── comparisonStore.ts # Keeps each comparison for 30 days
│       ├── storyGroups.ts     # Finds stories in several outlets, without AI
│       ├── pusher.ts          # Pusher Channels real-time events
│       └── comparisonRunner.ts # Async comparison runner (orchestrator + fallback)
├── src/
│   ├── App.tsx                # Routes
│   ├── types.ts               # Shared TypeScript types
│   ├── pages/                 # One file per address
│   ├── components/            # Shared interface parts
│   ├── hooks/                 # Data loading and live progress
│   ├── lib/                   # API client, history and formatting
│   └── orchestrator/
│       ├── AgentOrchestrator.ts  # 5-agent NVIDIA pipeline manager
│       ├── CircuitBreaker.ts     # Circuit breaker pattern
│       ├── NvidiaNimsClient.ts   # NVIDIA NIMs API client
│       └── prompts.ts            # Agent system prompts
├── render.yaml                # Render deployment blueprint
├── .env.example               # Environment template
├── package.json
└── tsconfig.json
```

---

## License

MIT - use freely, attribute kindly.
