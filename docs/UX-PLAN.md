# Interface build plan

Builds [UX-SPEC.md](UX-SPEC.md) in six phases. Every phase leaves the app working and is reviewed before the next.

| Phase | Delivers | Status |
|---|---|---|
| 1. Foundation | Design tokens, menu, real addresses, every screen in a basic form | Built, awaiting review |
| 2. Lasting links | Results stored for 30 days, copy link, source status | Built, awaiting review |
| 3. The grid | Facts by outlet, quote panel, phone list | Built, awaiting review |
| 4. The wait and problem states | Real step counts, article list, every state in the spec | Built, awaiting review |
| 5. Today | Stories grouped across outlets | Built, awaiting review |
| 6. Finish | Saving, accessibility and performance checks, small user test | Built, awaiting review. User test still to run |

Order: 2 comes before 3 because grid results must be stored in their final form. 3 carries the most risk, so it comes before the polish.

**Change from the spec draft:** the old interface was one 711-line page with no addresses, so it is replaced in phase 1 instead of phase 6. Headlines, Saved and How it works arrive early in basic form.

## Phase 1: Foundation

Frontend only. The server and the AI pipeline don't change.

| Task | Done when |
|---|---|
| Tokens and self-hosted fonts | No request goes to Google Fonts |
| Router and shell | `/`, `/headlines`, `/saved`, `/how-it-works` and `/c/:id` load directly and after a refresh, also under a sub-path |
| Shared parts | One search form, outlet mark, button style and headline row, used everywhere |
| Comparison page | Shows running, finished, failed, missing and AI-unavailable states from the current data |
| Headlines | Search and outlet filter live in the address and cover every outlet |
| Saved | Earlier history is kept, and each entry can be run again or removed |
| Accessibility | Skip link, page titles, focus moves on page change, everything works by keyboard |
| Clean-up | Old page, card, drawer and unused packages removed |

**Known limits until later phases:** links stop working when the server restarts (phase 2), results are lists and not a grid (phase 3), and Today shows the latest headlines without grouping (phase 5).

## Phase 2: Lasting links

- **First, before anything can be shared:** stop flat claims about what an outlet left out. In the phase 1 check, a real run said two outlets "do not report any denial". The rule is "not in the articles we read". Code should reject the flat wording in statements and in the takeaway, and an absence should not carry an unrelated quote as if it were proof.
- Store each finished comparison in Redis under its ID for 30 days. Fall back to memory when Redis is off, and say so in the logs.
- Store job state too, so a refresh survives a server restart. A job cut off by a restart is reported as failed, never left running.
- `noindex` on comparison pages, the date at the top, "Run again", and an owner-only delete.
- Record which sources loaded or failed at each check, and return that with the headlines.
- Copy link button.

**Done when:** a link opens in another browser after a server restart; an expired or deleted link explains itself; a failed source is named on the page.

**Added while building:**

- A repeated search opens the existing comparison instead of copying it. One result has one address, so deleting it removes the only copy.
- "Run again" appears once a comparison is an hour old. Before this, the 24-hour cache would have returned the same answer.
- Newsday is left out of the source count because it has closed.
- If Redis can't answer, the page keeps trying instead of saying the link is dead.

## Phase 3: The grid

- New result shape: `facts[]`, each with a state for every outlet: `reported`, `not_in_article`, `published_before`, `headline_only` or `not_checked`.
- `reported` needs a quote that code has found in the article.
- `not_in_article` needs three things: full text was read, it was published late enough, and a separate check of that text found nothing. Otherwise the state is `not_checked`.
- Copies count once. In the phase 1 check, the Guardian carried CNC3's article word for word and it was counted as two outlets agreeing. Show it as shared copy.
- Old stored results still open, in the phase 1 layout.
- Grid with quote panel on desktop, expanding list on phones.

**Done when:** unit tests cover every state and boundary date; on five real topics, every box is checked by hand and none is wrong about an omission.

**Added while building:**

- An omission also needs the outlet to be covering the same story, and no unread headline of its own that resembles the fact. Both came from wrong boxes found in the hand check.
- Code adds near-identical headlines the AI matcher misses, and an exact headline is no longer rewritten into a guess.
- Long paragraphs are split. CNC3's feed puts a whole article in two or three, and most of the text was being dropped.
- Statements comparing two outlets that ran the same article are removed.
- Up to 8 facts are found and 6 are shown at first.

- Comparisons search every headline seen in the last two days. CNC3 and TTT list only their latest 10 stories, so older ones used to vanish within hours.

**Known limit:** a headline is kept only if the app checked while it was listed. The background worker checks every 5 minutes. Without it, checks happen only when someone uses the app.

## Phase 4: The wait and problem states

- The server returns the current step, article list and counts from the status address, so progress works without Pusher.
- Slow-run message after 90 seconds, and every state in section 4 of the spec.

**Done when:** each state has a test that triggers it, and progress is right with Pusher switched off.

**Added while building:**

- The status address is the only source of progress. A Pusher event just makes the page look sooner.
- A running comparison is listed under Saved, so a reader can leave and find it again.
- A story found in one outlet isn't reused for repeat searches, so "Check again" always looks again.
- When the second check skips a statement, the note sits beside that statement. When it doesn't run at all, one line says so.

## Phase 5: Today

- Group headlines across outlets by matching words, with no AI cost. Leave out syndicated copies of the same piece.
- Side-by-side lead story, then other shared stories.

**Done when:** groups are checked by hand on three days of headlines, with no more than one wrong group in ten.

**Checked on 22 December:** 190 real headlines from 19 to 22 December gave ten groups, none wrong. Older headlines came from CNC3 (back to 21 December) and TTT (back to 19 December) only, because the Guardian and Express offer no archive. The rules were adjusted on these same headlines, so check again on days they haven't seen.

**Added while building:**

- CNC3 and the Guardian often run the same article word for word. It counts as one report, shown as the Guardian's.
- Guardian opinion pages are left out, since a column isn't coverage to compare.
- Every headline in a group must match the same central headline, so loose links can't join two stories.
- A second side of a story already shown adds to its count of further headlines. With many headlines on one story, a second side can still get its own row.
- Guardian headlines no longer end with the writer's name.

## Phase 6: Finish

- Save button and saved filter.
- Automated accessibility checks on every screen, plus a keyboard and screen reader pass.
- Largest content within 2.5 seconds on a mid-range phone.
- Five people try: "What did the Guardian report that the others didn't?" Four should answer within 30 seconds. Steps are in [USER-TEST.md](USER-TEST.md).

**Checked on 22 December:**

| Check | Result |
|---|---|
| Accessibility rules | No problems found in 20 screens and states in the tests, or in Chrome at 320 and 1280 px |
| Keyboard | Every stop has a visible outline and none sits behind the phone menu. A comparison was started, read and saved by keyboard |
| Screen reader | Names, headings and reading order checked in Chrome's accessibility tree. **Not yet tried with a real screen reader** |
| Main content, typical 4G | 1.2 to 1.7 seconds. Met |
| Main content, slow 4G | 2.1 to 3.3 seconds. Not always met |
| User test | Not run |

Speed was measured in Chrome with a processor slowed four times and the server on the same computer, so check it again once hosted.

**Added while building:**

- Saved comparisons don't count towards the 20 recent ones, and a newer comparison on the same topic doesn't replace them. Saving doesn't extend the 30-day link, so the list shows when each link ends.
- Files are sent compressed. The browser asks for headlines at the same time as the script, and Pusher's code loads only while a comparison runs.
- A screen reader is told when a comparison is ready. Each box in the grid is named by its outlet and fact.

## Risks

| Risk | Plan |
|---|---|
| A box wrongly says an outlet left something out | Strict rule in phase 3, defaulting to "Not checked" |
| More checks make the wait longer | Measure in phase 3; cap facts at 6 and check outlets in parallel |
| Shared pages go stale | Date at the top, 30-day limit, run again |
| Stored results change shape | Version number on every stored result |
