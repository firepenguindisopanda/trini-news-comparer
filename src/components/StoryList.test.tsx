import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import type { Story } from "../types";
import StoryList from "./StoryList";

const story = (topic: string, more = 0): Story => ({
  topic,
  more,
  headlines: [
    { title: topic, link: "https://g/1", pubDate: "", source: "Trinidad Guardian" },
    { title: `${topic}, says TTT`, link: "https://t/1", pubDate: "2026-12-22T16:41:01Z", source: "TTT News" },
  ],
});
const render = (stories: Story[]) =>
  renderToStaticMarkup(<MemoryRouter><StoryList stories={stories} /></MemoryRouter>);

it("shows the lead story's headlines side by side, each linked to its outlet", () => {
  const html = render([story("Pinto seizure", 2)]);
  for (const text of ["Trinidad Guardian", "Pinto seizure, says TTT", 'href="https://t/1"', "One story, 2 outlets.", "2 more headlines", "Date not given"]) {
    expect(html).toContain(text);
  }
  expect(html).not.toContain("More stories");
});

it("lists the other stories with a named compare button", () => {
  const html = render([story("Pinto seizure"), story("Hinds visa")]);
  expect(html).toContain("More stories in several outlets");
  expect(html).toContain('aria-label="Compare: Hinds visa"');
});
