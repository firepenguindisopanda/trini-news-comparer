const ZONE = "America/Port_of_Spain";

/** "22 December, 4:05 pm" in Trinidad time. Outlets don't always give a date. */
export function formatDate(value: string | undefined): string {
  const date = new Date(value ?? "");
  if (!value || isNaN(date.getTime())) return "Date not given";

  const day = date.toLocaleDateString("en-GB", { timeZone: ZONE, day: "numeric", month: "long" });
  const time = date
    .toLocaleTimeString("en-US", { timeZone: ZONE, hour: "numeric", minute: "2-digit" })
    .replace(/\s/g, " ")
    .toLowerCase();
  return `${day}, ${time}`;
}

/** "21 January 2027" in Trinidad time. */
export function formatDay(time: number): string {
  return new Date(time).toLocaleDateString("en-GB", { timeZone: ZONE, day: "numeric", month: "long", year: "numeric" });
}

/** "A", "A and B" or "A, B and C". */
export function listWords(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
