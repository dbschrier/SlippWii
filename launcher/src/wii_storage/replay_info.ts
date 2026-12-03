/**
 * What the Storage view shows for a replay (who played what, where, when, how long) from its first
 * and last few KB: the Wii need not send a whole 3 MB replay to show it as the Replays page does.
 *
 * The head holds the replay's Game Start event (Slippi's replay spec: the stage at 0x13, each
 * port's character, type, costume and team in 0x24-byte blocks from 0x65, the name tags from
 * 0x161, the display names from 0x1A5, the connect codes from 0x221; offsets from the event's
 * command byte). The tail holds the UBJSON metadata (startAt, lastFrame).
 */
import type { GameInfo, PlayerInfo } from "@replays/types";

export const HEAD_BYTES = 4096;
export const TAIL_BYTES = 1024;

const sjis = new TextDecoder("shift_jis");

function text(b: Buffer): string {
  const end = b.indexOf(0);
  return sjis
    .decode(end >= 0 ? b.subarray(0, end) : b)
    .replace(/＃/g, "#")
    .trim();
}

/** The Game Start event's payload (from its command byte), or null when the head has none. */
function gameStart(head: Buffer): Buffer | null {
  const raw = head.indexOf(Buffer.from("raw[$U#l"));
  if (raw < 0) {
    return null;
  }
  let at = raw + 12;
  if (head[at] !== 0x35) {
    return null;
  }
  const sizesLen = head[at + 1];
  const sizes = new Map<number, number>();
  for (let i = 0; i < (sizesLen - 1) / 3; i++) {
    const o = at + 2 + 3 * i;
    sizes.set(head[o], head.readUInt16BE(o + 1));
  }
  at += 1 + sizesLen;
  const n = sizes.get(0x36);
  if (head[at] !== 0x36 || !n || at + 1 + n > head.length) {
    return null;
  }
  return head.subarray(at, at + 1 + n);
}

export function replayInfoFromHead(head: Buffer): Omit<GameInfo, "startTime" | "lastFrame"> | null {
  const gs = gameStart(head);
  if (!gs) {
    return null;
  }
  const isTeams = gs[0xd] !== 0;
  const players: PlayerInfo[] = [];
  for (let i = 0; i < 4; i++) {
    const b = 0x65 + 0x24 * i;
    const type = gs[b + 1];
    if (type === 3) {
      continue;
    }
    const has = (offset: number, len: number) => gs.length >= offset + len;
    players.push({
      playerIndex: i,
      port: i + 1,
      type,
      characterId: gs[b],
      characterColor: gs[b + 3],
      teamId: isTeams ? gs[b + 9] : undefined,
      isWinner: false,
      tag: has(0x161 + 0x10 * i, 0x10) ? text(gs.subarray(0x161 + 0x10 * i, 0x171 + 0x10 * i)) || undefined : undefined,
      displayName: has(0x1a5 + 0x1f * i, 0x1f)
        ? text(gs.subarray(0x1a5 + 0x1f * i, 0x1c4 + 0x1f * i)) || undefined
        : undefined,
      connectCode: has(0x221 + 0xa * i, 0xa)
        ? text(gs.subarray(0x221 + 0xa * i, 0x22b + 0xa * i)) || undefined
        : undefined,
      startStocks: gs[b + 2],
    });
  }
  return {
    players,
    isTeams,
    stageId: gs.readUInt16BE(0x13),
    platform: undefined,
    consoleNickname: undefined,
    mode: undefined,
    timerType: undefined,
    startingTimerSeconds: undefined,
  };
}

export function replayInfoFromTail(tail: Buffer): { startTime?: string; lastFrame?: number } {
  const out: { startTime?: string; lastFrame?: number } = {};
  const s = tail.indexOf(Buffer.from("startAtS"));
  if (s >= 0) {
    const marker = tail[s + 8];
    const len = marker === 0x55 ? tail[s + 9] : marker === 0x69 ? tail.readInt8(s + 9) : -1;
    if (len > 0 && s + 10 + len <= tail.length) {
      out.startTime = tail.subarray(s + 10, s + 10 + len).toString("ascii");
    }
  }
  const f = tail.indexOf(Buffer.from("lastFramel"));
  if (f >= 0 && f + 14 <= tail.length) {
    out.lastFrame = tail.readInt32BE(f + 10);
  }
  return out;
}

export function replayInfo(head: Buffer, tail: Buffer): GameInfo | null {
  const h = replayInfoFromHead(head);
  if (!h) {
    return null;
  }
  const t = replayInfoFromTail(tail);
  return { ...h, startTime: t.startTime, lastFrame: t.lastFrame };
}
