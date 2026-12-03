import type { WiiStorageListing } from "@wii_storage/types";

/** Sizes as people read them: 925 MB, 1.9 GB */
export function size(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1000 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}

export type MeterParts = {
  total: number;
  free: number;
  copied: number; // replays also on this PC: safe to move off the Wii
  wiiOnly: number; // replays only on the Wii (and the one being recorded)
  other: number; // anything else on the drive
  moreGames: number | null; // how many more games of the average size fit
  level: "ok" | "low" | "full"; // under 15 % free: low; under 5 %: full
};

export function meterParts(l: Pick<WiiStorageListing, "totalBytes" | "freeBytes" | "replays">): MeterParts {
  const copied = l.replays.filter((f) => f.state === "on-pc").reduce((n, f) => n + f.size, 0);
  const replays = l.replays.reduce((n, f) => n + f.size, 0);
  const used = Math.max(0, l.totalBytes - l.freeBytes);
  const finished = l.replays.filter((f) => f.state !== "in-progress" && f.size > 0);
  const avg = finished.length ? finished.reduce((n, f) => n + f.size, 0) / finished.length : 0;
  const freeShare = l.totalBytes ? l.freeBytes / l.totalBytes : 1;
  return {
    total: l.totalBytes,
    free: l.freeBytes,
    copied,
    wiiOnly: replays - copied,
    other: Math.max(0, used - replays),
    moreGames: avg > 0 ? Math.floor(l.freeBytes / avg) : null,
    level: freeShare < 0.05 ? "full" : freeShare < 0.15 ? "low" : "ok",
  };
}
