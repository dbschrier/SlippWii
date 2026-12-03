/**
 * What goes over a Share connection: control messages as text, the game's bytes as binary.
 *
 *   {"t":"hello","wii":"SchrierWII","app":"SlippWii Launcher"}   once, from the one sharing
 *   {"t":"game","name":"Game_20261202T140212.slp"}              a game begins: a new file
 *   binary: offset (4 bytes, big-endian), then bytes            the game's replay as it grows
 *   {"t":"end"}                                                 the game is over
 *   {"t":"bye","reason":"wii"|"stopped"}                        sharing ends: the Wii left the
 *                                                               sharer's launcher, or they stopped
 */
export type ByeReason = "wii" | "stopped";
export type Control =
  | { t: "hello"; wii: string; app: string }
  | { t: "game"; name: string }
  | { t: "end" }
  | { t: "bye"; reason: ByeReason };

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
  } catch {
    // (not ours)
  }
  return null;
}
