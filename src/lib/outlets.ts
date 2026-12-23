export interface Outlet {
  name: string;
  shortName: string;
  code: string;
  /** No longer publishing, so nothing is expected from it. */
  closed?: boolean;
}

/** Names must match the `source` values set by the scraper. */
export const OUTLETS: Outlet[] = [
  { name: "Trinidad Express", shortName: "Express", code: "EX" },
  { name: "Trinidad Guardian", shortName: "Guardian", code: "GU" },
  { name: "CNC3 News", shortName: "CNC3", code: "C3" },
  { name: "TTT News", shortName: "TTT", code: "TT" },
  { name: "TV6 News", shortName: "TV6", code: "T6" },
  { name: "Wired868", shortName: "Wired868", code: "W8" },
  { name: "Newsday", shortName: "Newsday", code: "ND", closed: true },
];

/** Outlets we expected headlines from but got none. */
export function outletsNotLoaded(articles: { source: string }[]): string[] {
  const loaded = new Set(articles.map((a) => a.source));
  return OUTLETS.filter((o) => !o.closed && !loaded.has(o.name)).map((o) => o.name);
}

export function findOutlet(name: string): Outlet {
  return (
    OUTLETS.find((o) => o.name === name) ?? {
      name,
      shortName: name,
      code: name.slice(0, 2).toUpperCase(),
    }
  );
}
