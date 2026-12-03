/**
 * A Wii's games grouped by day for Storage: "Today", "Yesterday", "Mon, Nov 30" (with the year when
 * not this year). The day is the one in the game's name: the Wii's own clock, its local time.
 */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function dayHeading(d: Date, now: Date): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const that = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((today.getTime() - that.getTime()) / 86400000);
  if (days === 0) {
    return "Today";
  }
  if (days === 1) {
    return "Yesterday";
  }
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

/** In order, each day with its items; items without a date last, under "Other" */
export function groupByDay<T>(
  items: T[],
  dateOf: (item: T) => Date | null,
  now: Date,
): { key: string; title: string; items: T[] }[] {
  const groups: { key: string; title: string; items: T[] }[] = [];
  for (const item of items) {
    const d = dateOf(item);
    const key = d ? dayKey(d) : "other";
    let g = groups.find((x) => x.key === key);
    if (!g) {
      g = { key, title: d ? dayHeading(d, now) : "Other", items: [] };
      groups.push(g);
    }
    g.items.push(item);
  }
  return [...groups.filter((g) => g.key !== "other"), ...groups.filter((g) => g.key === "other")];
}
