# How each source is used

Reviewed 2026-12-23. Settings live in `POLICIES` in `server/services/articleReader.ts`. Review a site's `robots.txt` and terms again before changing its setting.

| Outlet | What the app reads | Why |
|---|---|---|
| Trinidad Express | Headlines only, from its RSS feed, or its local news page if the feed is refused | Article text is marked `subscriber-premium`, and `robots.txt` blocks 30+ named AI crawlers. The rules don't name this app, but the intent is clear. Ask the publisher before reading articles. |
| Trinidad Guardian | Article pages, 10 s apart | `robots.txt` allows it and asks for a 10 s gap. Pages are marked free to access. |
| CNC3 News | Full text from its RSS feed | The publisher includes it in the feed, so pages aren't fetched. |
| TTT News | Article pages, 2 s apart, or the RSS excerpt | `robots.txt` allows it. |
| TV6 News | Headlines only, from its RSS feed | The feed has no article text and the reports are videos. `robots.txt` allows the feed. It often answers 429, so the app waits and tries twice more. |
| Wired868 | Whatever its RSS feed includes | Pages aren't fetched. The feed sometimes answers 403. |
| Newsday | Headlines only | Closed in January 2026. The site did not resolve when tested. |

## Terms

- **Guardian:** its terms restrict reproduction and allow personal, public and non-commercial use. Get permission before any commercial use.
- **Express:** its terms (2018) don't mention automated access.
- **CNC3, TTT, TV6, Wired868:** no terms page was found or reviewed.

This is a developer's reading, not legal advice.

## Looked at and left out

Checked 2026-12-23.

- **AZP News:** the site and its feed were empty. Worth checking again.
- **Izzso:** the feed works, but we couldn't find who runs it.
- **Tobago Updates:** the feed's newest story was from August 2026.
- **Trinidad Tribune:** carries other outlets' stories, so one report could look like two.
- **TechNewsTT, CTNT World:** refuse the app (403).
- **Loop News:** closed.

## Rules in the code

- The app identifies itself as `TriniNewsComparer/1.0` and does not imitate a browser.
- If `robots.txt` can't be read, the site's articles aren't fetched. The exception is a 404, which means no rules exist.
- Text from article pages is kept for 24 hours. Text from RSS feeds is kept for two days after the story was last in the feed, as are headlines. If a publisher removes a story, our copy can last that long.
- Article text is never returned by the API. The page shows quotes of up to 25 words with links.
- Article text is sent to NVIDIA for analysis, and to LangSmith when tracing is on.
