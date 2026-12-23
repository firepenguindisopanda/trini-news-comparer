import { beforeEach, expect, it, vi } from "vitest";

vi.mock("./cache.js", () => ({ cacheGet: async () => null, cacheSet: async () => {}, getClient: () => null }));
import { readArticles, saveFeedTexts } from "./articleReader";

const fetchMock = vi.fn();
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
const article = (source: string, link: string) => ({ title: "Title", link, pubDate: "", source });

it("reads a Guardian page, cleaning the text and date", async () => {
  const link = "https://www.guardian.co.tt/news/x-6.2.1";
  fetchMock.mockImplementation(async (url: string) => {
    const page = `<meta property="article:modified_time" content="Mon, 21 Dec 2026 20:45:26 -0400">
      <p class="bodytext">The Unit\u00ADed States has re\u00ADvoked the visas of two men.</p>`;
    const response = new Response(url.endsWith("robots.txt") ? "User-agent: *\nAllow: /" : page);
    Object.defineProperty(response, "url", { value: url });
    return response;
  });
  const [read] = await readArticles([article("Trinidad Guardian", link)]);
  expect(read).toMatchObject({
    basis: "article", pubDate: "2026-12-22T00:45:26.000Z",
    paragraphs: ["The United States has revoked the visas of two men."],
  });
});

it("never fetches Express articles", async () => {
  const [read] = await readArticles([article("Trinidad Express", "https://trinidadexpress.com/a.html")]);
  expect(read.basis).toBe("headline");
  expect(fetchMock).not.toHaveBeenCalled();
});

it("uses text from CNC3's feed without fetching the page", async () => {
  await saveFeedTexts({ "https://www.cnc3.co.tt/a/": { paragraphs: ["Body"], basis: "article" } });
  const onRead = vi.fn();
  const [read] = await readArticles([article("CNC3 News", "https://www.cnc3.co.tt/a/")], onRead);
  expect(onRead).toHaveBeenCalledWith(read);
  expect(read).toMatchObject({ basis: "article", paragraphs: ["Body"] });
  expect(fetchMock).not.toHaveBeenCalled();
});

it("won't follow a link to another site", async () => {
  const [read] = await readArticles([article("Trinidad Guardian", "https://evil.test/news/1")]);
  expect(read.basis).toBe("headline");
  expect(fetchMock).not.toHaveBeenCalled();
});
