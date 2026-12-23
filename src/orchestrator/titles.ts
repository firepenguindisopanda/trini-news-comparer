/**
 * Job titles: finds those the articles never give that person.
 *
 * Models fill in titles from memory, and get them wrong when someone has left
 * a post or changed party. What is found here is shown with a label, so any doubt
 * ends in the label.
 */

import { splitSentences, type Passage } from "./evidence.js";

const ROLE = String.raw`(?:prime minister|attorney general|chief secretary|general secretary|secretary general|political leader|vice president|chief executive officer|chief executive|PM|AG|CEO|DPP|MP|senator|minister|commissioner|superintendent|inspector|sergeant|corporal|constable|magistrate|judge|justice|attorney|lawyer|president|chairman|chairwoman|chairperson|mayor|leader|secretary|director|manager|councillor|alderman|ambassador|speaker|spokesman|spokeswoman|spokesperson|economist|activist|analyst|professor|bishop|pastor|coach|captain)`;
/** Words that make up a ministry or office: "Minister of Public Utilities". */
const AREA = String.raw`(?:Police|Prisons?|Energy|Industries|Public|Utilities|Works|Infrastructure|Transport|Civil|Aviation|Health|Education|Finance|Trade|Investment|Tourism|Culture|Community|Development|National|Homeland|Security|Defence|Foreign|CARICOM|Affairs|Legal|Land|Agriculture|Fisheries|Housing|Labour|Sports?|Youth|Planning|Economic|Social|Family|Services|People|Rural|Local|Government|Justice|Tertiary|Skills|Training|Environment|Administration|Artificial|Intelligence)`;
const OF_AREA = String.raw`(?: (?:of|for|in)(?: the)? ${AREA}(?:(?:,| and|,? &)? ${AREA})*)?`;
const HONORIFIC = String.raw`(?:Dr|Mr|Mrs|Ms|Sir|Dame|Prof|Rev)\.?`;
/** Lower-case words that belong to a title. Capitalised ones are accepted as they come. */
const LOWER = "former|ex|temporary|acting|deputy|assistant|senior|junior|shadow|vice|opposition|government|independent|police|prison|energy|finance|health|education|works|public|utilities|national|homeland|security|foreign|legal|labour|housing|trade|transport";
const NOT_TITLE = "(?:The|A|An|In|On|At|By|As|But|And|While|Whereas|When|After|Although|Though|Both|For|From|With|Trinidad Express|Guardian|Express|CNC3|TTT|TV6|Wired868|Newsday|News)";
const MODIFIER = String.raw`(?!${NOT_TITLE}\b)(?:[Ee]x-)?(?:[A-Z][\w&-]*|(?:${LOWER})\b)`;
/** Stops at a possessive, so "Walker's December protest" is about Walker. */
const NAME_WORD = String.raw`[A-Z](?:[\w-]|[\u2019'](?!s\b))*\w`;
const NAME = String.raw`(?!(?:Office|Ministry|Department|House|Street|Avenue)\b)${NAME_WORD}(?: ${NAME_WORD})*`;

/** Accept "senator" and "Senator" without making the whole pattern ignore case. */
const eitherCase = (pattern: string) => pattern.replace(/\b[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`);
const ROLE_ANY = `(?:[Ee]x-)?${eitherCase(ROLE)}`;

const BEFORE_NAME = new RegExp(String.raw`(?<![\w\u2019'-])((?:${MODIFIER} )*)(${ROLE_ANY})(${OF_AREA})((?: ${HONORIFIC})?) (${NAME})`, "g");
const AFTER_NAME = new RegExp(String.raw`(${NAME}), (?:(?:an?|the) )?((?:[\w-]+ ){0,4})(${ROLE_ANY})(${OF_AREA})(?:,(?! (?:and|or)\b)|(?=[.;]|$))`, "g");

/** Changes what the title means, so it has to match: a deputy isn't the commissioner. */
const QUALIFIERS = ["former", "acting", "deputy", "assistant", "shadow", "vice", "junior"];
const FILLER = new Set(["of", "for", "in", "the", "and", "a", "an", "&"]);
const HONORIFICS = new Set(["dr", "mr", "mrs", "ms", "sir", "dame", "prof", "rev"]);
const BREAKS = new Set(["by", "to", "from", "with", "as", "that", "said", "says", "told", "against", "over"]);
const ROLE_WORD = new RegExp(`^${ROLE.replace(/ /g, "")}$`, "i");
const AREA_WORD = new RegExp(`^${AREA}$`, "i");

interface Word { text: string; key: string }

/** Split into words, writing each title one way: "ex-PM" becomes "former primeminister". */
function toWords(text: string): Word[] {
  return text
    .replace(/[\u2018\u2019]/g, "'").replace(/'s\b/gi, "")
    .replace(/\bUnited National Congress(?: \(UNC\))?/gi, "UNC").replace(/\bPeople'?s? National Movement(?: \(PNM\))?/gi, "PNM")
    .replace(/\bex-/gi, "Former ")
    .replace(/\bPM\b/g, "Prime Minister").replace(/\bAG\b/g, "Attorney General")
    .replace(/\b(prime) (minister)\b|\b(attorney) (general)\b|\b(chief) (secretary)\b|\b(political) (leader)\b|\b(vice) (president)\b/gi, (m) => m.replace(" ", ""))
    .replace(/\bsecretary[ -]general\b/gi, "General Secretary")
    .replace(/\bchief executive(?: officer)?\b/gi, "CEO")
    .replace(/\bchair(?:man|woman|person)\b/gi, "Chairperson").replace(/\bspokes(?:man|woman)\b/gi, "Spokesperson")
    .replace(/\blawyer\b/gi, "Attorney")
    .split(/[^\p{L}\p{N}'&-]+/u).filter(Boolean)
    .map((word) => ({ text: word, key: word.toLowerCase() }));
}

/** "former temporary UNC senator" has three. More than this belongs to the sentence. */
const MAX_MODIFIERS = 5;

interface Title { role: string; modifiers: string[] }

const isRole = (word: Word) => ROLE_WORD.test(word.key);

/** Read the title in a phrase, using its last role word (or its first, after a name). */
function readTitle(words: Word[], pick: "first" | "last"): Title | null {
  const roles = words.map(isRole);
  const at = pick === "last" ? roles.lastIndexOf(true) : roles.indexOf(true);
  if (at === -1) return null;
  const modifiers: string[] = [];
  for (const { key } of words.slice(0, at).reverse()) {
    if (BREAKS.has(key) || key === "and" || modifiers.length === MAX_MODIFIERS) break;
    if (!FILLER.has(key)) modifiers.push(key);
  }
  // After the role comes an office or a first name, and "Junior" can be a first name.
  for (const { key } of words.slice(at + 1)) if (!FILLER.has(key) && !QUALIFIERS.includes(key)) modifiers.push(key);
  return { role: words[at].key, modifiers };
}

/** Every title the passages give this person, and whether they name them at all. */
function titlesOf(name: string, passages: Passage[]): { named: boolean; titles: Title[] } {
  const wanted = toWords(name).filter((w) => w.key !== "sc");
  const surname = wanted.at(-1)?.key;
  const first = wanted.length > 1 ? wanted[0].key : null;
  const titles: Title[] = [];
  let named = false;

  for (const sentence of passages.flatMap((p) => splitSentences(p.text))) {
    for (const match of sentence.matchAll(/[\p{L}\p{N}'\u2019-]+/gu)) {
      if (toWords(match[0])[0]?.key !== surname) continue;
      const before = toWords(sentence.slice(0, match.index)).slice(-12);
      const previous = before.at(-1);
      const partOfName = previous && /^\p{Lu}/u.test(previous.text) && !isRole(previous) && !HONORIFICS.has(previous.key) && !AREA_WORD.test(previous.key);
      // "Colm Walker" says nothing about Marsha Walker.
      if (first && partOfName && !before.slice(-3).some((w) => w.key === first)) continue;
      named = true;

      const role = before.map(isRole).lastIndexOf(true);
      // Only names and offices may stand between the title and the surname.
      const joined = role !== -1 && before.slice(role + 1).every((w) => FILLER.has(w.key) || /^\p{Lu}/u.test(w.text));
      const title = joined ? readTitle(before, "last") : null;
      if (title) titles.push(title);
      // "Activist and former senator Marsha Walker" gives her two titles.
      const and = before.map((w) => w.key).lastIndexOf("and", role);
      const other = title && and > 0 && isRole(before[and - 1]) ? readTitle(before.slice(0, and), "last") : null;
      if (other) titles.push(other);

      const after = sentence.slice(match.index + match[0].length)
        .match(/^(?:,? SC)?(?:,(?: who is)?| \(| is(?= (?:an?|the) )) ?([^,;.()]+)/)?.[1];
      const described = after ? readTitle(toWords(after).slice(0, 9), "first") : null;
      if (described) titles.push(described);
    }
  }
  return { named, titles };
}

function supports(source: Title, claimed: Title): boolean {
  return source.role === claimed.role
    && claimed.modifiers.every((word) => source.modifiers.includes(word))
    && QUALIFIERS.every((word) => source.modifiers.includes(word) === claimed.modifiers.includes(word));
}

/** Wording such as "Opposition Senator Marsha Walker" when no passage gives that person that title. */
export function findUnsupportedTitles(text: string, passages: Passage[]): string[] {
  const unsupported = (title: string, name: string) => {
    const claimed = readTitle(toWords(title), "last");
    const { named, titles } = titlesOf(name, passages);
    return claimed && named && !titles.some((given) => supports(given, claimed));
  };
  const before = [...text.matchAll(BEFORE_NAME)]
    .filter(([, modifiers, role, area, , name]) => unsupported(modifiers + role + area, name));
  const after = [...text.matchAll(AFTER_NAME)]
    .filter(([, name, modifiers, role, area]) => unsupported(modifiers + role + area, name));
  return [...new Set([...before, ...after].map(([phrase]) => phrase.replace(/,$/, "")))];
}
