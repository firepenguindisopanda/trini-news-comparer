import { expect, it } from "vitest";
import { groupStories, storyWords } from "./storyGroups";

let n = 0;
const from = (source: string) => (title: string, link = `https://x/${n++}`) => ({ title, link, pubDate: "", source });
const [express, guardian, cnc3, ttt] = ["Trinidad Express", "Trinidad Guardian", "CNC3 News", "TTT News"].map(from);
const titles = (stories: ReturnType<typeof groupStories>) => stories.map((s) => s.headlines.map((h) => h.title));

// Real headlines from 19 to 22 December 2026.
const PINTO = [guardian("Marijuana worth $22,000 seized in Pinto"), ttt("Cannabis Valued At $22,000 Seized In Pinto District")];
const HINDS = [express("Hinds challenges Rubio to produce bribery evidence"), guardian("Hinds challenges Rubio to prove Chinese crime links")];
const FILLER = [
  express("Professor Hosein backs surcharge"), cnc3("Homeowners deliver Christmas cheer"),
  ttt("NCC Assures Carnival Preparations Progressing As Planned"), cnc3("Morris: Direct flights to Tobago underperforming"),
];

it("groups the same story told in different words", () => {
  expect(titles(groupStories([...FILLER, ...PINTO, ...HINDS])).map((t) => t.sort())).toEqual(
    expect.arrayContaining([PINTO, HINDS].map((group) => group.map((h) => h.title).sort())),
  );
});

it("doesn't group stories that only share a subject or a common phrase", () => {
  expect(groupStories([
    ttt("General Grant Is Back And Revving Up For Carnival 2027"),
    guardian("Six-week initiative combines exercise, soca & community wellness ahead of Carnival 2027"),
    express("It’s ‘devastating’ for working class"),
    cnc3("BIGWU: Surcharge will hurt working-class households"),
    cnc3("China accuses US of weaponising visas to undermine regional ties"),
    guardian("US REVOKES VISAS OF DABIDEEN, HINDS"),
    ...FILLER,
  ])).toEqual([]);
});

it("needs more in common than the kind of event", () => {
  const griffith = guardian("Gary Griffith loses appeal over FIUTT\u2019s access to bank records");
  expect(groupStories([
    griffith, express("Teacher loses appeal over $1m award"),
    ttt("Man Charged With Murder"), cnc3("Two charged in Arima murder"),
    ...FILLER,
  ])).toEqual([]);
  expect(groupStories([griffith, ttt("Griffith Loses Appeal In FIU Case"), ...FILLER])).toHaveLength(1);
});

it("counts an article two outlets ran as one report, even with a subheading stuck to it", () => {
  const title = "Ex-UNC senator leads Dec 29 protest against T&TEC surcharge";
  const copies = [guardian(title), cnc3(`${title}‘Let your placard do the talking’`), guardian("Flow donates school bags to Tobago pupils"), cnc3("Flow donates school bags to Tobago pupils.")];
  expect(groupStories([...copies, ...FILLER])).toEqual([]);
  const [story] = groupStories([...copies, cnc3("CWU throws support behind December 29 surcharge protest"), ...FILLER]);
  expect(story.headlines.map((h) => h.source).sort()).toEqual(["CNC3 News", "Trinidad Guardian"]);
});

it("doesn't list a second side of a story that is already shown", () => {
  const stories = groupStories([
    guardian("US REVOKES VISAS OF DABIDEEN, HINDS"),
    guardian("Dabideen denies wrongdoing as US revokes visa"),
    ttt("Acting Chief Magistrate Brian Dabideen Sent On Immediate Leave Following US Visa Revocation"),
    cnc3("Beckles urges patience, due process in Hinds US visa matter"),
    guardian("Acting Chief Magistrate sent on leave amid US visa controversy"),
    cnc3("DABIDEEN SENT ON VACATIONCJ appoints Indira Ramnarine-Misir-Gosine acting Chief Magistrate as"),
    ...PINTO, ...FILLER,
  ]);
  expect(stories.map((s) => s.headlines.length + s.more).sort()).toEqual([2, 6]);
});

it("ignores columns", () => {
  expect(groupStories([
    guardian("Point Fortin cocaine seizure and us", "https://www.guardian.co.tt/opinion/a-6.2.1"),
    ttt("Point Fortin cocaine seizure"), ...FILLER,
  ])).toEqual([]);
});

it("puts the widest coverage first, with one headline per outlet and a count of the rest", () => {
  const stories = groupStories([
    ...PINTO, ...FILLER,
    guardian("Chaguanas traffic plan begins"), guardian("Chaguanas traffic plan begins with new lanes"),
    ttt("Chaguanas Traffic Plan Starts Monday"), express("Drivers slam Chaguanas traffic plan"),
  ]);
  expect(stories).toHaveLength(2);
  expect(stories[0].headlines).toHaveLength(3);
  expect(stories[0].more).toBe(1);
  expect(stories[0].headlines[0].title).toBe(stories[0].topic);
});

it("reads the country, amounts and word endings", () => {
  expect(storyWords("US visa revocations")).toEqual(storyWords("US revoked visas"));
  expect(storyWords("Give us $22,000")).not.toContain("usa");
  expect(storyWords("$22,000")).toEqual(new Set(["22000"]));
});

it("copes with no headlines", () => {
  expect(groupStories([])).toEqual([]);
});
