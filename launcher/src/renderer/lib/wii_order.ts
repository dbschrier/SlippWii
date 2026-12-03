/**
 * The order Wiis are listed in: what matters now first. In a match; connected (mirrored or shared
 * first); connecting; found on the network; offline. By name within each.
 */
export type WiiForOrder = {
  name: string;
  connected: boolean;
  connecting: boolean;
  available: boolean;
  inMatch: boolean;
  watched: boolean; // mirrored here, or shared with a friend
  /** within the same place: lower first (Nearby: playing, in Melee, in the SlippWii menu) */
  rankHint?: number;
};

export function wiiRank(w: WiiForOrder): number {
  if (w.connected && w.inMatch) {
    return 0;
  }
  if (w.connected) {
    return w.watched ? 1 : 2;
  }
  if (w.connecting) {
    return 3;
  }
  return w.available ? 4 : 5;
}

export function orderWiis<T>(items: T[], describe: (item: T) => WiiForOrder): T[] {
  return items
    .map((item, i) => ({ item, i, w: describe(item) }))
    .sort(
      (a, b) =>
        wiiRank(a.w) - wiiRank(b.w) ||
        (a.w.rankHint ?? 0) - (b.w.rankHint ?? 0) ||
        a.w.name.localeCompare(b.w.name, undefined, { numeric: true, sensitivity: "base" }) ||
        a.i - b.i,
    )
    .map((x) => x.item);
}
