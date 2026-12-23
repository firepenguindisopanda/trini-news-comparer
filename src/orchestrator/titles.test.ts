import { expect, it } from "vitest";
import { buildPassages, checkClaims } from "./evidence";
import { checkFacts } from "./facts";
import { findUnsupportedTitles } from "./titles";

const passagesFrom = (...paragraphs: string[]) => buildPassages([{
  title: "Ex-UNC senator Marsha Walker: Revoke electricity surcharge", link: "https://g/1",
  source: "Trinidad Guardian", pubDate: "", basis: "article", paragraphs,
}]);
const passages = passagesFrom(
  "Minister of Public Utilities Barry Padarath defended the charge. Energy Minister Dr Roodal Moonilal and Attorney General John Jeremie, SC, agreed.",
  "Deputy Commissioner of Police Junior Benjamin spoke. Penelope Beckles, the Opposition Leader, objected.",
  "PNM Senator Faris Al-Rawi replied, and the minister criticised Ancel Roget. PM Kamla Persad-Bissessar was abroad.",
  "CWU secretary general Joanne Ogeer backed the protest.",
);

it.each([
  ["The Guardian quotes Opposition Senator Marsha Walker.", "Opposition Senator Marsha Walker"],
  ["The Guardian quotes the Opposition senator Marsha Walker.", "Opposition senator Marsha Walker"],
  ["Senator Walker wants it revoked.", "Senator Walker"],
  ["Marsha Walker, an Opposition senator, wants it revoked.", "Marsha Walker, an Opposition senator"],
  ["It was criticised by Marsha Walker, the Opposition senator.", "Marsha Walker, the Opposition senator"],
  ["Minister Marsha Walker\u2019s protest is on December 29.", "Minister Marsha Walker"],
  // Someone else's title in the same sentence
  ["Energy Minister John Jeremie agreed.", "Energy Minister John Jeremie"],
  ["Minister Ancel Roget replied.", "Minister Ancel Roget"],
  // A higher rank than the source gives, or a post they still hold
  ["Commissioner of Police Junior Benjamin spoke.", "Commissioner of Police Junior Benjamin"],
  ["Former Energy Minister Roodal Moonilal agreed.", "Former Energy Minister Roodal Moonilal"],
  ["Opposition Senator Faris Al-Rawi replied.", "Opposition Senator Faris Al-Rawi"],
])("finds a title the articles don't give: %s", (text, expected) => {
  expect(findUnsupportedTitles(text, passages)).toEqual([expected]);
});

it.each([
  "The Guardian quotes former UNC senator Marsha Walker.",
  "Ex-senator Walker wants it revoked.",
  "Marsha Walker, a former UNC senator, wants it revoked.",
  "Public Utilities Minister Barry Padarath defended it.",
  "Minister of Public Utilities Barry Padarath\u2019s defence came first.",
  "While Energy Minister Moonilal agreed, others did not.",
  "Attorney General John Jeremie agreed.",
  "Deputy Police Commissioner Junior Benjamin spoke.",
  "Opposition Leader Penelope Beckles objected.",
  "Prime Minister Kamla Persad-Bissessar was abroad.",
  "CWU secretary general Joanne Ogeer backed it.",
  "CWU General Secretary Joanne Ogeer backed it.",
  "CWU secretary Joanne Ogeer backed it.",
  "Statements came from Marsha Walker, the energy minister, and the union.",
  "The Attorney General\u2019s office and the Prime Minister replied.",
  "Minister Someone Unmentioned spoke.",
])("leaves supported titles and other wording alone: %s", (text) => {
  expect(findUnsupportedTitles(text, passages)).toEqual([]);
});

it("reads long titles and possessives as an article writes them", () => {
  const body = passagesFrom("Activist and former temporary United National Congress (UNC) senator Marsha Walker will lead a protest.");
  const check = (text: string) => findUnsupportedTitles(text, body);
  expect(check("It reported that former UNC senator Marsha Walker will lead it.")).toEqual([]);
  expect(check("Former temporary UNC senator Marsha Walker will lead it.")).toEqual([]);
  expect(check("Temporary UNC senator Marsha Walker will lead it.")).toEqual(["Temporary UNC senator Marsha Walker"]);
  expect(check("Unions back activist Marsha Walker's December 29 protest.")).toEqual([]);
  expect(check("Unions back Minister Marsha Walker's December 29 protest.")).toEqual(["Minister Marsha Walker"]);
});

it("doesn't borrow the title of someone who shares a surname", () => {
  const two = passagesFrom("Minister Colm Walker spoke first.");
  expect(findUnsupportedTitles("Minister Marsha Walker spoke.", two)).toEqual(["Minister Marsha Walker"]);
  expect(findUnsupportedTitles("Minister Colm Walker spoke.", two)).toEqual([]);
});

it("labels the wording in comparisons and facts, and keeps the statement", () => {
  const raw = [{
    text: "The Guardian quotes Opposition Senator Marsha Walker.",
    citations: [{ passageId: "E1", quote: "Revoke electricity surcharge" }],
  }];
  const aiWording = ["Opposition Senator Marsha Walker"];
  expect(checkClaims(raw, passages)).toMatchObject([{ text: raw[0].text, aiWording }]);
  const fact = { ...raw[0], text: "Opposition Senator Marsha Walker wants the surcharge revoked." };
  expect(checkFacts([fact], passages)).toMatchObject([{ text: fact.text, aiWording }]);
});
