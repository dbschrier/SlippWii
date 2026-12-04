/**
 * What goes over a Share connection: control messages as text, the game's bytes as binary.
 *
 *   {"t":"hello","wii":"SchrierWII","app":"SlippWii Launcher"}   once, from the one sharing
 *   {"t":"game","name":"Game_20261202T140212.slp"}              a game begins: a new file
 *   binary: offset (4 bytes, big-endian), then bytes            the game's replay as it grows
 *   {"t":"end"}                                                 the game is over
 *   {"t":"bye","reason":"wii"|"stopped"}                        sharing ends: the Wii left the
 *                                                               sharer's launcher, or they stopped
 *   {"t":"ping","at":..,"game":..,"frame":..,"rtt":..}          every 2 s, from the one sharing: its
 *                                                               clock (ms), the game and its newest
 *                                                               frame, the last round trip (ms)
 *   {"t":"pong","at":..,"behind":..}                            the answer, at once: the ping's clock
 *                                                               back, and how many frames the copy
 *                                                               here is behind that frame (null: not
 *                                                               the same game, or no game now)
 *
 * How far behind the friend watches: frames behind / 60 s, plus half the round trip (the ping's way
 * over). From the sharer's launcher to the friend's file; the Wii to the sharer's launcher (local)
 * and Dolphin's playback on the friend's side are not in it. A launcher before these two ignores
 * them (parseControl gives null).
 */
export type ByeReason = "wii" | "stopped";
export type Control =
  | { t: "hello"; wii: string; app: string }
  | { t: "game"; name: string }
  | { t: "end" }
  | { t: "bye"; reason: ByeReason }
  | { t: "ping"; at: number; game: string | null; frame: number | null; rtt: number | null }
  | { t: "pong"; at: number; behind: number | null };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** ms behind, from frames behind and the round trip (null: not known) */
export function delayMs(behindFrames: number | null, rttMs: number | null): number | null {
  if (behindFrames == null) {
    return null;
  }
  return Math.max(0, behindFrames) * (1000 / 60) + (rttMs ?? 0) / 2;
}

export function packChunk(offset: number, bytes: Uint8Array): ArrayBuffer {
  const out = new Uint8Array(4 + bytes.length);
  new DataView(out.buffer).setUint32(0, offset >>> 0);
  out.set(bytes, 4);
  return out.buffer;
}

export function unpackChunk(data: ArrayBuffer): { offset: number; bytes: Uint8Array } {
  return { offset: new DataView(data).getUint32(0), bytes: new Uint8Array(data, 4) };
}

export function parseControl(text: string): Control | null {
  try {
    const m = JSON.parse(text);
    if (m?.t === "hello" && typeof m.wii === "string") {
      return { t: "hello", wii: m.wii, app: String(m.app ?? "") };
    }
    if (m?.t === "game" && typeof m.name === "string" && /^[A-Za-z0-9_.-]{1,80}$/.test(m.name)) {
      return { t: "game", name: m.name };
    }
    if (m?.t === "end") {
      return { t: "end" };
    }
    if (m?.t === "bye") {
      return { t: "bye", reason: m.reason === "wii" ? "wii" : "stopped" };
    }
    if (m?.t === "ping" && num(m.at) != null) {
      const game = typeof m.game === "string" && /^[A-Za-z0-9_.-]{1,80}$/.test(m.game) ? m.game : null;
      return { t: "ping", at: m.at, game, frame: num(m.frame), rtt: num(m.rtt) };
    }
    if (m?.t === "pong" && num(m.at) != null) {
      return { t: "pong", at: m.at, behind: num(m.behind) };
    }
  } catch {
    // (not ours)
  }
  return null;
}
