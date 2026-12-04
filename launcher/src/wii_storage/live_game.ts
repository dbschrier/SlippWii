/**
 * A game as it is played, from the replay the mirror is writing: each look reads only what was
 * added since the last (a match's replay grows to a few MB; slippi-js would read it all each time).
 *
 * A .slp file: a 15-byte UBJSON head ("{U\x03raw[$U#l" and the raw part's length, 0 while being
 * written), then events. The first event (0x35) gives every event's size. A post-frame update
 * (0x38) holds, for one player on one frame: frame (i32 at 1), player index (u8 at 5: 0 to 3, the
 * port less one), follower (u8 at 6), action state (u16 at 8),
 * percent (f32 at 0x16), stocks (u8 at 0x21). Game end is 0x39. Big-endian throughout.
 *
 * A KO: Melee takes the stock away on the frame the player is KO'd (a death action state, 0x00 to
 * 0x0A; 0x0B once out of the game) but keeps their percent until they are back on the revival
 * platform (0x0C), 45 to 60 frames later in tonight's games. Its own HUD hides the percent in
 * between; `ko` lets the preview do the same.
 */
import fs from "fs";

const HEAD = 15;
const EV_PAYLOADS = 0x35;
const EV_POST_FRAME = 0x38;
const EV_GAME_END = 0x39;

/** port: 1 to 4, as GameInfo's players number them */
export type LivePlayer = { port: number; stocks: number; percent: number; ko: boolean };

/** the death action states (DeadDown to DeadUpFallHitCameraIce) and Sleep (out of the game) */
const LAST_DEAD_STATE = 0x0b;
export type LiveGame = { frame: number; players: LivePlayer[]; ended: boolean };

export class LiveGameReader {
  private offset = HEAD;
  private end = Infinity; // (the raw part's end, once known)
  private sizes = new Map<number, number>();
  private frame = -124;
  private players = new Map<number, LivePlayer>();
  private ended = false;

  constructor(readonly path: string) {}

  /** Reads what was added; the game as it is now. null before the game has begun. */
  async look(): Promise<LiveGame | null> {
    const fh = await fs.promises.open(this.path, "r").catch(() => null);
    if (!fh) {
      return null;
    }
    try {
      const size = (await fh.stat()).size;
      if (this.offset === HEAD && this.end === Infinity && size >= HEAD) {
        const head = Buffer.alloc(HEAD);
        await fh.read(head, 0, HEAD, 0);
        const rawLength = head.readUInt32BE(11);
        if (rawLength > 0) {
          this.end = HEAD + rawLength;
        }
      }
      const until = Math.min(size, this.end);
      if (until > this.offset) {
        const buf = Buffer.alloc(until - this.offset);
        const { bytesRead } = await fh.read(buf, 0, buf.length, this.offset);
        this.offset += this.feed(buf.subarray(0, bytesRead));
      }
    } finally {
      await fh.close();
    }
    return this.sizes.size ? this.now() : null;
  }

  /** Takes whole events from `buf`; returns how many bytes it used (a cut-off event waits) */
  feed(buf: Buffer): number {
    let i = 0;
    while (i < buf.length) {
      const cmd = buf[i];
      if (cmd === EV_PAYLOADS && !this.sizes.size) {
        if (i + 2 > buf.length) {
          break;
        }
        const len = buf[i + 1];
        if (i + 1 + len > buf.length) {
          break;
        }
        for (let j = i + 2; j + 3 <= i + 1 + len; j += 3) {
          this.sizes.set(buf[j], buf.readUInt16BE(j + 1));
        }
        i += 1 + len;
        continue;
      }
      const len = this.sizes.get(cmd);
      if (len == null) {
        // (not a replay we understand: stop here rather than misread it)
        this.end = 0;
        break;
      }
      if (i + 1 + len > buf.length) {
        break;
      }
      if (cmd === EV_POST_FRAME && len >= 0x21) {
        const frame = buf.readInt32BE(i + 1);
        // (the replay numbers players 0 to 3; ports are 1 to 4)
        const port = buf[i + 5] + 1;
        const follower = buf[i + 6];
        if (!follower) {
          this.frame = Math.max(this.frame, frame);
          this.players.set(port, {
            port,
            percent: buf.readFloatBE(i + 0x16),
            stocks: buf[i + 0x21],
            ko: buf.readUInt16BE(i + 8) <= LAST_DEAD_STATE,
          });
        }
      } else if (cmd === EV_GAME_END) {
        this.ended = true;
      }
      i += 1 + len;
    }
    return i;
  }

  now(): LiveGame {
    return {
      frame: this.frame,
      players: [...this.players.values()].sort((a, b) => a.port - b.port),
      ended: this.ended,
    };
  }
}
