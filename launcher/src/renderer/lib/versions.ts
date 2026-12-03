/** "1.8.2" < "1.8.3" (a version with letters, a test build, is never older) */
export function older(a: string, b: string): boolean {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  if ([...pa, ...pb].some((n) => Number.isNaN(n))) {
    return false;
  }
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) {
      return (pa[i] ?? 0) < (pb[i] ?? 0);
    }
  }
  return false;
}

/** The last SlippWii that did not announce its version: one that does not say is this one, or older */
export const LAST_SILENT_VERSION = "1.8.3";

export type WiiVersionState =
  | { kind: "current"; version: string; exact: boolean }
  | { kind: "update"; version: string; exact: boolean; latest: string } // a newer SlippWii is out
  | { kind: "unknown" };

/**
 * What a connected Wii's SlippWii is, against the newest release: up to date, an update out, or
 * one too old to say its version (before SlippWii announced itself: no Storage, no live state).
 */
export function wiiVersionState(
  announced: string | undefined,
  heardWithoutVersion: boolean,
  latest: string | null,
): WiiVersionState {
  // (only an update that exists: a newer official release than what the Wii has)
  const version = announced ?? (heardWithoutVersion ? LAST_SILENT_VERSION : null);
  if (!version) {
    return { kind: "unknown" };
  }
  const exact = !!announced;
  if (latest && older(version, latest)) {
    return { kind: "update", version, exact, latest };
  }
  return { kind: "current", version, exact };
}
