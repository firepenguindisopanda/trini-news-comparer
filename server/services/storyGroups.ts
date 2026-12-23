/**
 * Finds stories that two or more outlets are covering, by comparing headline
 * words. No AI, so it costs nothing to run on every visit.
 *
 * A wrong group misleads more than a missing one, so doubtful matches are left out.
 */

import { OUTLETS } from "../../src/lib/outlets.js";
import type { ScrapedArticle, Story } from "../../src/types.js";

/** Words that say little about which story a headline belongs to. */
const COMMON = new Set(
  ("the and for with from about into that this are was were has have had not but his her its their our your you who why how what when " +
    "over after before amid ahead under more than all can will may must should could would says say said tells told calls urges gets get " +
    "new now year years day week today first back out off still one two three four five six " +
    "working class news trinidad tobago tnt govt government minister ministry police man men woman women people").split(" "),
);

/** How alike two headlines must be: the share of the shorter one's weight they have in common. */
const ALIKE = 0.4;
/** High enough to say two groups are one story, seen from two sides. */
const SAME_STORY = 0.6;
const MIN_SHARED_WORDS = 2;
/** At least this much of two headlines the same means one text in two places. */
const SAME_TEXT = 0.9;
/** Shorter titles are too likely to start another by chance. */
const MIN_COPIED_LETTERS = 12;

/** Lets "revokes", "revoked" and "revocation" match, and "seize" and "seized". */
function stem(word: string): string {
  if (/\d/.test(word)) return word;
  const cut = word.replace(/(?:ations?|ing|ed|es|s|e)$/, "");
  return (cut.length >= 3 ? cut : word).replace(/c$/, "k");
}

/**
 * Things that happen in many stories. They support a match but can't make one:
 * "loses appeal" doesn't say whose.
 */
const EVENTS = new Set(
  ("loses lost wins won appeal appeals court judge trial case lawsuit sues jail jailed prison sentenced sentences guilty bail " +
    "charged charges accused arrested arrests held detained murder murdered killed kills dead death dies died shot shooting stabbed " +
    "robbed robbery crash accident fire injured missing found search probe investigation " +
    "protest protests strike launches launched opens opened signs meeting report reports warns warning claims denies").split(" ").map(stem),
);

export function storyWords(title: string): Set<string> {
  // "US" is a country. "us" is not.
  const text = title.replace(/\bUS\b/g, "usa").toLowerCase()
    .replace(/[’']s\b/g, "").replace(/(\d),(\d)/g, "$1$2").replace(/&/g, "").replace(/\bdec\b/g, "december");
  const words: string[] = text.match(/[\p{L}\d]+/gu) ?? [];
  return new Set(words.filter((w) => (w.length > 2 || /^\d{2}$/.test(w)) && !COMMON.has(w)).map(stem));
}

interface Entry {
  article: ScrapedArticle;
  words: Set<string>;
  /** The title without case, spaces or punctuation. */
  letters: string;
}

const shared = (a: Entry, b: Entry) => [...a.words].filter((w) => b.words.has(w));

/** The same piece in two outlets. Feeds sometimes add a subheading or byline to the end of a title. */
function sameText(a: Entry, b: Entry): boolean {
  const [short, long] = a.letters.length <= b.letters.length ? [a.letters, b.letters] : [b.letters, a.letters];
  if (short.length >= MIN_COPIED_LETTERS && long.startsWith(short)) return true;
  const total = new Set([...a.words, ...b.words]).size;
  return total > 0 && shared(a, b).length / total >= SAME_TEXT;
}

const rank = (entry: Entry) => OUTLETS.findIndex((o) => o.name === entry.article.source);

/**
 * CNC3 and the Guardian share an owner and often run the same article. It is
 * one report, so keep one copy, always from the outlet listed first.
 */
function withoutCopies(entries: Entry[]): Entry[] {
  return entries.filter((entry) =>
    !entries.some((other) => rank(other) < rank(entry) && sameText(entry, other)));
}

/** Stories in at least two outlets, those in the most outlets first. */
export function groupStories(articles: ScrapedArticle[]): Story[] {
  const entries = withoutCopies(articles
    // A column is one person's view, not coverage to compare.
    .filter((a) => !/\/opinion\//.test(a.link))
    .map((article) => ({
      article,
      words: storyWords(article.title),
      letters: article.title.toLowerCase().replace(/[^\p{L}\d]/gu, ""),
    })));

  const counts = new Map<string, number>();
  for (const { words } of entries) for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
  // A word in few headlines says more than one in many.
  const weight = (words: Iterable<string>) =>
    [...words].reduce((sum, w) => sum + Math.log(1 + entries.length / counts.get(w)!), 0);

  const weights = new Map(entries.map((entry) => [entry, weight(entry.words)]));

  const likeness = (a: Entry, b: Entry): number => {
    const common = shared(a, b);
    if (common.length < MIN_SHARED_WORDS || common.every((w) => EVENTS.has(w))) return 0;
    return weight(common) / Math.min(weights.get(a)!, weights.get(b)!);
  };

  // Each pair is compared once, since this runs on every visit to the Today page.
  const matches = new Map<Entry, Match[]>(entries.map((entry) => [entry, []]));
  entries.forEach((a, i) => {
    for (const b of entries.slice(i + 1)) {
      const score = likeness(a, b);
      if (score < ALIKE) continue;
      matches.get(a)!.push({ entry: b, score });
      matches.get(b)!.push({ entry: a, score });
    }
  });
  for (const list of matches.values()) list.sort((a, b) => b.score - a.score);

  const left = new Set(entries);
  const groups: { shown: Entry[]; story: Story }[] = [];
  for (;;) {
    // Everything in a group must match its centre, so a chain of loose links can't join two stories.
    const [best] = [...left]
      .map((centre) => gather(centre, matches.get(centre)!.filter(({ entry }) => left.has(entry))))
      .sort((a, b) => b.outlets - a.outlets || b.score - a.score);
    if (!best || best.outlets < 2) return groups.map((group) => group.story);

    const [centre] = best.members;
    const shown = best.members.filter((m, i) => best.members.findIndex((o) => o.article.source === m.article.source) === i);
    const earlier = groups.find((group) => group.shown.some((entry) => likeness(entry, centre) >= SAME_STORY));
    if (earlier) {
      earlier.story.more += best.members.length;
    } else {
      groups.push({
        shown,
        story: {
          topic: centre.article.title,
          headlines: shown.map((entry) => entry.article),
          more: best.members.length - shown.length,
        },
      });
    }
    for (const member of best.members) left.delete(member);
  }
}

interface Match {
  entry: Entry;
  score: number;
}

function gather(centre: Entry, matches: Match[]) {
  const members = [centre, ...matches.map(({ entry }) => entry)];
  return {
    members,
    outlets: new Set(members.map((m) => m.article.source)).size,
    score: matches.reduce((sum, { score }) => sum + score, 0),
  };
}
