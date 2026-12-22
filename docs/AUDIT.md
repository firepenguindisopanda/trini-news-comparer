# Audit: Trinidad News Comparer

Date: 2026-12-22. Commit audited: `41bc743`. The audit itself changed no application code.

**Phase 1 update:** C1, C2, C4, H1, H2, H5, H6 and H8 are fixed, along with the retry, model-supplied link and Loop News items. H7 is partly fixed: the verdict is now shown. C1 has since been tested with a real key: comparisons complete with current Nemotron models.

**Article reading update:** C3, H3, H6, H7 and H9 are fixed, along with stale checkpoints. The app now reads articles where allowed (see `SOURCES.md`), searches every headline, checks every quote in code, and removes statements its checker rejects. H4 is partly fixed: TTT and Wired868 headlines load now, Newsday does not, and the page still doesn't list failed sources.

**Correction:** the first version said every comparison fell back to invented results, and that the guardrails were probably allowing everything through. Testing with a key set showed both were wrong. The text below is corrected.

**Evidence labels**

- **Reproduced**: I ran it and saw it happen.
- **Read**: it follows from the code, but I did not run it.

## Verdict

The app builds and its tests pass, but it cannot currently do its job, because the configured AI model has been retired. What users see depends on the setup:

- **NVIDIA key set:** ordinary searches are rejected as "not news", or return an empty analysis blamed on having a single source.
- **No NVIDIA key:** a template invents coverage and labels it "verified".

Even with a working model, the pipeline compares headlines only, so it cannot support its claims about what outlets emphasised or omitted.

## Critical

### C1. The AI model no longer exists (Reproduced)

NVIDIA answers `410 Gone` for `meta/llama-3.1-8b-instruct`, with an end-of-life date of 2026-08-26. All five agents use it. The 70B fallback and the Mistral model used by both guardrails are also missing from NVIDIA's current model list.

The README says models can be changed with `NVIDIA_*_MODEL` variables, but no code reads them.

### C2. Fabricated results are presented as real (Reproduced)

With no NVIDIA key set and no matching articles, a search for "purple elephants landing in Chaguanas" returned three invented headlines, from the Express, Guardian and Newsday. Each came with a tone label, and the result had `verificationStatus: "verified"`.

- Source: `server/services/comparisonRunner.ts:186-321`. When articles do match, tone and omissions are still hard-coded by outlet name.
- The result is cached for 24 hours, so it outlives the outage that caused it.
- This attributes invented coverage to real newsrooms, so it is a reputational risk as well as a bug.

### C3. The analysis has no article content (Read)

`ScrapedArticle` holds only title, link, date and source. RSS excerpts are fetched and then dropped (`scraper.ts:225-252`). The models are still asked for quotes, emphasis and omissions, so they have to guess.

### C4. Invented outlet ratings (Read)

`NewsSourceCard.tsx:123-129` shows a made-up star rating and a random vote count, commented "dummy ratings for realism". The tooltip says it is calculated from "historical fact alignment".

## High

| ID | Problem | Evidence |
|---|---|---|
| H1 | The circuit breaker locks permanently. If the first probe after an outage fails, every later call is rejected until restart (`CircuitBreaker.ts:132-144`). | Reproduced |
| H2 | One unreachable site stalls everything. TTT took 70 s to give up, and `POST /compare` waits for scraping before replying, so it also took 70 s. | Reproduced |
| H3 | The matcher only sees the first 30 articles in source order. Live, that was 13 Express, 17 Guardian and 0 from CNC3, out of 60. The feed's 50-item cut also hid CNC3. | Reproduced |
| H4 | Only 3 of 6 sources returned articles: Express 13, Guardian 37, CNC3 10. Wired868 returned 403, TTT timed out and Newsday did not resolve. The UI doesn't say so. | Reproduced |
| H5 | Cached results can hang the page. The server may publish the result before the browser subscribes, and there is no polling when Pusher is on. | Read |
| H6 | Full results are sent through Pusher, which rejects events over 10 KB. The failure is only logged. | Read; limit confirmed in Pusher's docs |
| H7 | The verifier has no effect. The UI never shows its verdict, its corrections are ignored, and claims are dropped from the result (`AgentOrchestrator.ts:618-622`). | Read |
| H8 | Prompts contain a factual error: they list CNC3 under the Express group and TV6 under Guardian Media. It is the other way round. | Checked against public sources |
| H9 | Prompts give each outlet a fixed stance and ask the model to connect its findings to it, which builds in the bias the tool is meant to measure. | Read |

## Medium

- **Failures reported as success:** the runner swallows its final error, then the server marks the session "completed" (`server.ts:164-167`).
- **Stale checkpoints:** cached synthesis and verification are reused for 24 hours even when the articles have changed.
- **Invalid AI output is never retried:** the parser throws a plain `Error`, but only `SyntaxError` is retryable (Reproduced).
- **Links come from the model:** article titles and URLs are copied from AI output without checking them against the scraped list.
- **Jobs live in memory:** they are lost on restart, never cleaned up, and break with more than one server.
- **Rate limits can be bypassed:** the client-supplied first `X-Forwarded-For` value is trusted. With no Redis, there is no limit at all.
- **Guardrails mistake an outage for a verdict (Reproduced):** an error response from NVIDIA was read as the answer "no", so valid searches were rejected and results were flagged as unsafe.
- **The daily brief can't use AI:** it reuses a classifier capped at 10 output tokens, too short for the JSON it needs. No screen shows the brief either.
- **Dates are wrong:** Express and Guardian articles are stamped with the scrape time and shown as "Published".
- **Cost tracking is wrong:** totals accumulate across all users since startup, and are sent to the browser.

## Engineering practice

- **Tests:** 11 pass, but all are in one file about prompt text, and one is `expect(true).toBe(true)`. The scraper, API, pipeline and UI have none.
- **Types:** strict mode is off and `@types/react` is missing, so UI code is mostly unchecked. Strict mode reports 467 errors, 444 of them from that one missing package.
- **CI:** Jenkins ignores lint failures, never runs tests, then deploys.
- **Dependencies:** 22 known vulnerabilities in production packages (2 critical, 13 high, 7 moderate). Several, such as those in Vite, affect development tooling more than the live server.
- **Structure:** server code is split between the root, `server/` and `src/`, and the orchestrator in `src/` imports from `server/`.
- **Dead code:** the financial brief, `@google/genai` and `uuid` are unused.
- **Docs:** `.env.example` is missing, the README contradicts the code on models, and the UI lists Loop News, which is never scraped.
- **Privacy text:** the About panel says searches aren't stored, but topics are logged, cached and sent to NVIDIA.

## Worth keeping

- The product idea, and the honest limitations section in the README.
- Structured logging, Redis caching, and the "accept, then report progress" API shape.
- Skipping synthesis when only one source has coverage.
- Separate web and worker processes.

## Not covered

- The audit had no real NVIDIA, Redis or Pusher keys, so H5 and H6 were not seen live.
- No accessibility or browser testing.
- Site results are from one machine on one day. TTT, Wired868 and Newsday may behave differently elsewhere.
