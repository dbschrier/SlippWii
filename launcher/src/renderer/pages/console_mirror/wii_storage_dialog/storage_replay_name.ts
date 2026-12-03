/**
 * A game's start from its name (Game_20261202T023423.slp, Game_00224C004B76_20261202T023509.slp):
 * local time, as the Wii (and the mirror) name a game by the clock they have. Read as UTC it was
 * hours off for a game still being recorded (2026-12-02: "Dec 1, 7:32 PM" for 12:32 AM).
 */
export function replayDateFromName(name: string): Date | null {
  const m = /_(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})\.slp$/i.exec(name);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}
