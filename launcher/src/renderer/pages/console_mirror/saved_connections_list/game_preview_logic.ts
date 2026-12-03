import type { GameInfo } from "@replays/types";
import type { LivePreview } from "@wii_storage/types";
import { groupBy } from "common/group_by";

type Game = Omit<GameInfo, "startTime" | "lastFrame">;

/** m:ss */
export function clock(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** White at 0%, orange near 80%, red from 150%, as Melee draws damage */
export function percentColor(p: number): string {
  const t = Math.max(0, Math.min(1, p / 150));
  const g = Math.round(255 - t * 175);
  const b = Math.round(255 - Math.min(1, t * 1.6) * 200);
  return `rgb(255, ${g}, ${b})`;
}

/**
 * Who won a finished game: the side with stocks left when the others have none; otherwise (the
 * timer ran out) the most stocks, then the least percent. None for a game left early.
 */
export function winnersOf(game: Game, live: LivePreview | null): Set<number> {
  if (!live || !live.players.length) {
    return new Set();
  }
  const by = new Map(live.players.map((p) => [p.port, p]));
  const teams = Object.values(groupBy(game.players, (p) => (game.isTeams ? p.teamId : p.port))).map((t) => ({
    ports: t.map((p) => p.port),
    stocks: t.reduce((n, p) => n + (by.get(p.port)?.stocks ?? 0), 0),
    percent: t.reduce((n, p) => n + (by.get(p.port)?.stocks ? by.get(p.port)!.percent : 0), 0),
  }));
  const alive = teams.filter((t) => t.stocks > 0);
  if (alive.length === 1) {
    return new Set(alive[0].ports);
  }
  if (alive.length === 0 || !live.ended) {
    return new Set();
  }
  const timedOut = live.countingDown && live.clockSeconds <= 0;
  if (!timedOut) {
    return new Set(); // (left early)
  }
  alive.sort((a, b) => b.stocks - a.stocks || a.percent - b.percent);
  return alive[0].stocks === alive[1].stocks && alive[0].percent === alive[1].percent
    ? new Set()
    : new Set(alive[0].ports);
}
