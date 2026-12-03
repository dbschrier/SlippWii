/**
 * When the launcher copies a connected Wii's new replays (Storage), for as long as it is connected:
 * on connecting, unless a match is on (then at its end), and at the end of every match after that.
 * A connection never starts a copy during a match.
 *
 * before: the mirror's file at the last look (undefined: not connected then; null: no game on)
 * now: the mirror's file now (null: no game on)
 */
export function shouldCopy({
  connected,
  before,
  now,
  inMatch,
}: {
  connected: boolean;
  before: string | null | undefined;
  now: string | null;
  inMatch: boolean;
}): boolean {
  if (!connected) {
    return false;
  }
  const justConnected = before === undefined;
  if (justConnected) {
    return !now && !inMatch;
  }
  // (a game ended: its file closed)
  return !!before && !now;
}
