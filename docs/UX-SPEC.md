# UX and interface spec

Status: approved 2026-12-22. Build progress is in [UX-PLAN.md](UX-PLAN.md).
Mockups: https://claude.ai/artifact/3R6c3gkHTQkxoTksww8oPn (private to the owner until shared)

This expands Phase 6 of [SPEC.md](SPEC.md).

## 1. The idea

The product answers one question: **who reported what?**

Today the answer is spread over long paragraphs and cards. The redesign puts it in one grid: facts down the side, outlets across the top. Every box opens the exact words behind it.

### Principles

1. **Answer first.** The grid comes before any prose.
2. **Evidence one step away.** Every statement leads to a quote, and every quote to its article.
3. **Say what we don't know.** "Not in the article we read" is different from "didn't report it".
4. **No verdicts.** No bias scores, rankings or outlet stereotypes.
5. **Plain words.** No "deconstructed framing", "audit engine" or "grounded API".
6. **Usable by everyone.** Keyboard, screen reader, small phone, slow connection.

## 2. Who it is for

These are assumptions. No users have been interviewed.

| User | Comes to ask | Looks at first | Needs |
|---|---|---|---|
| **Everyday reader**, often on a phone from a shared link | "What happened, and is one outlet telling it differently?" | Headline, then the grid | An answer in under 30 seconds, no jargon |
| **Student or teacher** | "How do outlets frame the same event?" | How they differ, then quotes | Quotes with sources, a link that still works next week |
| **Journalist or researcher** | "Who has what, and what are they citing?" | Outlet by outlet, then original articles | Publish times, original links, clear limits |

The everyday reader decides the layout. The other two scroll further.

## 3. Screens and navigation

Four items in the menu: **Today, Headlines, Saved, How it works**. They sit in the top bar on desktop and the bottom bar on phones.

| Screen | Address | Purpose |
|---|---|---|
| Today | `/` | Find a story worth comparing |
| Comparing | `/c/:id` while running | Show honest progress |
| Comparison | `/c/:id` when finished | Show who reported what |
| Headlines | `/headlines?outlet=&q=` | Browse and filter everything collected |
| Saved | `/saved` | Return to earlier comparisons |
| How it works | `/how-it-works` | Method, sources, limits |

Progress and result share one address, so refreshing or sharing never loses the work.

### Main journeys

- **Browse:** Today → story → Comparing → Comparison → original article
- **Search:** Today → type a topic → Comparing → Comparison
- **From a headline:** Headlines → Compare → Comparing → Comparison
- **Shared link:** Comparison → original article, or Today

## 4. Screen by screen

### Today

Order: search, the story in the most outlets with its headlines side by side, more shared stories, source status.

- Side-by-side headlines show what the product does without explaining it.
- Stories are grouped by matching words in headlines, with no AI cost. Column syndication is a known trap: the same opinion piece in two outlets isn't a comparison.
- The six preset topics go. Their labels didn't match the searches they ran.
- If nothing is shared by two outlets, show the latest headlines instead.

### Comparing

Comparisons took 48 to 67 seconds in recent runs, so the wait needs a design.

- Four steps in plain words, with real counts from the server. No invented percentages.
- Articles appear as they are found and can be opened straight away.
- Leaving is safe. The address keeps working.
- After 90 seconds, say it is taking longer than usual and offer the headlines.

### Comparison

Order: headline and what was read, the grid, how they differ, outlet by outlet, limits.

**Grid boxes**

| Label | Meaning |
|---|---|
| Reported | We have a checked quote |
| Not in the article we read | The article was published late enough to include it, and doesn't |
| Published before this | The article came out before the event, so nothing was left out |
| Headline only | We can't read this outlet's articles |

- Each state has its own icon and words. Colour is never the only signal.
- Desktop shows the quote in a panel beside the grid. Phones replace the grid with a list that opens in place.
- At most 6 facts are shown, those with the most outlets first, then differences. The rest sit behind "Show more".
- The headline comes from an article, not from AI.
- Allegations are always attributed, and a denial is shown as a fact of its own when one was reported.

### Headlines

A list with search and outlet filters that include every outlet (TTT and Wired868 are missing today). The title opens the article; the button starts a comparison. When there is no date, the row says so.

### Saved

Kept in the browser, with no account. The last 20 comparisons are added automatically and can be saved or removed. Saved ones stay until removed, though their links still end after 30 days.

### How it works

Four steps, a table of what is read from each outlet, and what can go wrong. This replaces the drawer and its repeated disclaimers.

### When there is no comparison

| Situation | What the page says | Next step |
|---|---|---|
| Topic isn't news | We couldn't match that to a news topic | Edit topic, browse headlines |
| No matches | No recent headlines about "…" | Another topic, browse headlines |
| One outlet | We only found this in TTT | Read it, check again later |
| AI unavailable | We can't compare right now, but here are the headlines | Try again |
| Checker flagged a problem | Shown beside the affected statement, never as a page-wide alarm | Open the quote |
| Check didn't run | These statements haven't had a second check | Open the quotes |
| A source failed | Named in the source status line | None needed |
| Too many requests | How long to wait | Browse headlines |

## 5. Visual design

The look comes from newsprint and the national colours: black ink, white paper, red for action. Highlighter yellow means one thing only: **quoted evidence**.

| Token | Value | Use |
|---|---|---|
| Ink | `#141414` | Text, outlet marks |
| Paper | `#ffffff` | Background |
| Field | `#f1f1ef` | Quiet sections |
| Line | `#d8d6d2` | Dividers |
| Muted | `#595652` | Secondary text |
| Red | `#c8102e` | Main action, current page, focus |
| Marker | `#ffe37a` | Evidence only |

- **Type:** Schibsted Grotesk for the interface, Newsreader for anything an outlet wrote. The reader can tell our words from theirs at a glance.
- **Sizes:** body 16 px or more. Nothing below 14 px except letters inside outlet marks, which always sit beside the outlet's name.
- **Outlet marks:** the same black square with two letters for every outlet. Today's brand colours suggest a ranking, and red looks like a warning.
- **Shape:** 4 to 6 px corners, thin lines, no shadows or gradients.
- **Motion:** only progress and panels opening, and none when reduced motion is on.
- **Dark theme:** after launch, using the same token names.

## 6. Accessibility and performance

- WCAG 2.2 AA. Text contrast at least 4.5:1, targets at least 44 px, visible focus.
- Every action works by keyboard. The grid is a real table with real buttons.
- Progress is announced politely, once per step.
- Checked at 320, 390, 768, 1024 and 1440 px, with no sideways scrolling of the page.
- Largest content visible within 2.5 seconds on a mid-range phone on 4G. Fonts are served from our own site.

## 7. What the server must add

| Need | Why | Size |
|---|---|---|
| **Facts by outlet** | The grid needs each fact's state for each outlet. Results now hold only claims with quotes, so an empty box can't be explained. | Large |
| **Stored results with an address** | Sharing, refreshing, Saved. Sessions are in memory today. | Medium |
| **Source status** | "5 of 6 loaded" | Small |
| **Story groups** | The Today page | Medium |
| **Article list and counts during a run** | The Comparing page | Small |

"Not in the article we read" is the riskiest label. It must be decided by a check on the full article text plus the publish date, never by AI silence. When unsure, the box says "Not checked".

Shared results store short quotes and links, never article text.

## 8. Build plan

See [UX-PLAN.md](UX-PLAN.md) for phases, tasks and acceptance checks.

## 9. Decisions

Settled 2026-12-22. The owner approved the direction and delegated these four.

### Shared links: anyone with the link, for 30 days

- **For:** students and shared-link readers need a link that still works next week. A sign-in would stop most of them.
- **Against:** pages can repeat allegations about real people, and a frozen page goes out of date as a story develops.
- **Considered:** 7 days is too short for a class assignment. Permanent pages keep old allegations alive with nobody maintaining them.
- **Decision:** 30 days, with conditions: unguessable addresses, hidden from search engines, the date shown at the top, an offer to run it again, and a way for the owner to delete one early.

### Outlet marks: neutral

- **For:** brand colours imply a ranking, red reads as a warning, and colour alone fails some readers.
- **Against:** familiar colours are quicker to spot.
- **Decision:** neutral black marks. The outlet's name always sits beside the mark, which answers the objection.

### Daily brief: not in the redesign

- **For leaving it out:** no screen uses it, and it predates the evidence checks, so showing it would bring back unchecked AI text.
- **Against:** a daily summary could bring readers back.
- **Decision:** leave it out. Today meets the need with real headlines. The server code stays until its removal is agreed separately.

### Name: keep "Trinidad News Comparer"

- **For the shorter name:** friendlier, and fits a phone more easily.
- **Against:** it is slang that students and overseas readers may not know, and it renames a product nobody asked to rename.
- **Decision:** keep the current name. The mockups' shorter version was a mistake to carry forward.

## Not included

Accounts, notifications, comments, bias scores, new outlets and the financial brief.
