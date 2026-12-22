# Spec: Trinidad News Comparer v2

Status: **draft, awaiting approval**. Based on [AUDIT.md](AUDIT.md).

## Goal

Show how Trinidad and Tobago newsrooms covered the same story, where every statement can be traced to a real article. When there isn't enough evidence, say so.

## Rules the system must never break

1. Never show a headline, quote, link or date that isn't in a stored article.
2. Never show template text as analysis. If the AI is down, show the matching headlines and say analysis is unavailable.
3. Never call a result "verified" unless its checks ran and passed.
4. Say which sources were checked and which failed.

## Agent design

This is a fixed workflow with AI at specific steps, not free-roaming agents. The steps are known in advance, so a fixed order is cheaper, testable and easier to debug.

| Step | Done by | Output |
|---|---|---|
| 1. Check input | Code | Clean topic, or a rejection |
| 2. Expand topic | AI (small) | Search terms |
| 3. Find articles | Code | Ranked articles, balanced across sources |
| 4. Build evidence | Code | Numbered passages, e.g. `E12` |
| 5. Analyse each source | AI, in parallel | Findings that cite evidence IDs |
| 6. Compare sources | AI (larger) | Agreements and differences that cite IDs |
| 7. Check citations | Code | Drops claims whose ID or quote doesn't match |
| 8. Check support | AI (different prompt) | Does the evidence support each claim? |
| 9. Repair | AI, once at most | Fixes rejected claims, otherwise they are removed |

Design rules:

- **Code before AI:** matching, links, dates and quote checks are never left to a model.
- **Omissions are relative:** "not mentioned in the passages we have", never a claim about the whole newsroom.
- **No preset stances:** outlet reputations are removed from the prompts.
- **Untrusted text:** article text is passed as data, clearly separated from instructions.
- **Replaceable provider:** one `LlmProvider` interface, with model names in config and checked at startup.
- **Limits per job:** maximum calls, tokens and time.
- **Traceable:** each step logs its model, prompt version, tokens, time and outcome.

## System design

```
apps/web        React UI
apps/server     HTTP API
apps/worker     scraping and comparison jobs
packages/core   domain types, pipeline and interfaces (no I/O)
packages/adapters  LLM, news sources, Redis, Pusher
```

- Jobs and results are stored in Redis, not server memory.
- `POST /compare` returns at once and never waits for scraping.
- Pusher carries progress only. The browser fetches results from the API, and polls if no event arrives.
- Each source has its own adapter, a hard timeout and a health status.
- Settings are validated at startup, with clear errors.

## Quality bar

- Strict TypeScript everywhere, including React types.
- Unit tests for the pipeline with a fake AI provider, saved-page tests for each source, API tests, and one browser test of the main flow.
- An evaluation set of about 20 real topics, scored on citation accuracy and unsupported claims, run whenever a prompt or model changes.
- CI blocks deployment if types, lint, tests or build fail.

## Phases

Each phase is reviewed separately and leaves the app working.

1. **Stop the harm:** remove invented results and ratings, correct the ownership facts, fix the circuit breaker and source timeouts, restore `.env.example`.
2. **Foundations:** strict types, real tests, CI, dependency updates, new folder structure.
3. **Reliable jobs:** Redis jobs, progress-only Pusher, polling backup, safe rate limits.
4. **Evidence:** source adapters, article text and dates, balanced search.
5. **New pipeline:** provider interface, cited analysis, checks, evaluation set.
6. **Interface:** citations, source status, honest empty and failed states, accessibility.

## Out of scope for now

User accounts, the financial brief, and new outlets beyond the current six.

## Decisions needed

1. **AI provider.** Recommended: stay on NVIDIA with a current model, chosen by the evaluation set. The key setup stays the same, and the interface makes switching easy later.
2. **Article text.** Recommended: read public article pages for analysis, show only short quotes with links, and respect each site's `robots.txt` and terms. The alternative is headlines and RSS excerpts only, which means dropping the emphasis and omission features.
3. **Hosting.** The repo has setups for both Render and a self-hosted machine using Jenkins. Recommended: keep only the one you use.
4. **Daily brief.** Recommended: remove it now and rebuild it on the new pipeline later.
