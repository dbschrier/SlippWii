/**
 * A simulated SlippWii Wii, for proving the launcher end to end without one: everything a real Wii
 * speaks, on this computer.
 *
 * - its mirror (Slippi's console protocol, as Slippi Nintendont serves it on port 51441): a
 *   handshake (name, version, the read position), then the game's events as "replay" messages,
 *   each with its position; a computer connecting mid-game is sent the game from its start (as
 *   the Wii does: SlippiNetwork.c, determineReadCursor)
 * - its file service (SlippWii's, port 51442): the card's replays and logs (FakeWii)
 * - its announcement (SLIP_READY and SlippWii's part: name, address, state, version)
 *
 * A game is played from a real replay: its events go out at the game's pace (or faster), and when
 * it ends the Wii's own copy is on its card, under the Wii's name for it, as SlippWii writes it.
 */
import { encode } from "@shelacek/ubjson";
import { SlippiGame } from "@slippi/slippi-js/node";
import fs from "fs";
import net from "net";

import { FakeWii } from "../wii_storage/fake_wii";
import { WiiFolder } from "../wii_storage/protocol";

const HANDSHAKE = 1;
const REPLAY = 2;
const KEEP_ALIVE = 3;

function message(type: number, payload: Record<string, unknown>): Buffer {
  const body = Buffer.from(encode({ type, payload }, { optimizeArrays: true }));
  // (the type as an unsigned byte, "U", as the Wii writes it: Slippi's client tells a Wii that
  // speaks this protocol from an older one by exactly these opening bytes, {i\x04typeU)
  if (body.subarray(1, 7).toString("latin1") === "i\x04type" && body[7] === 0x69) {
    body[7] = 0x55;
  }
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length);
  return Buffer.concat([head, body]);
}

const pos8 = (n: number) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return Uint8Array.from(b);
};

/** A replay's events (what the Wii streams), without the file's head and summary */
export function rawEvents(slp: Buffer): Buffer {
  const n = slp.readUInt32BE(11);
  return slp.subarray(15, n ? 15 + n : slp.length);
}

export type SimWiiOptions = { name?: string; mac?: string; version?: string };

export class SimWii {
  readonly card = new FakeWii();
  readonly name: string;
  readonly mac: string; // "00:22:4C:00:00:DE"
  readonly version: string;
  mirrorPort = 0;
  /** every event byte sent since the Wii started (the console's stream, its positions) */
  private stream = Buffer.alloc(0);
  private gameStart: number | null = null;
  private clients = new Set<net.Socket>();
  private server = net.createServer((s) => this.serve(s));
  private keepAlive: NodeJS.Timeout | null = null;
  private lastSent = 0;
  /** how many mirror connections were made (a reconnect counts) */
  connections = 0;

  constructor(o: SimWiiOptions = {}) {
    this.name = o.name ?? "SimWii";
    this.mac = o.mac ?? "00:22:4C:00:00:DE";
    this.version = o.version ?? "1.9.0";
  }

  async start(): Promise<void> {
    await this.card.start();
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.mirrorPort = (this.server.address() as net.AddressInfo).port;
    // (only while nothing else is sent, as the Wii does: Slippi's client turns a keep-alive into a
    // marker in the game's stream, so one in the middle of a game's data would break it)
    this.keepAlive = setInterval(() => {
      if (Date.now() - this.lastSent >= 1000) {
        this.broadcast(message(KEEP_ALIVE, {}));
      }
    }, 1000);
  }

  async stop(): Promise<void> {
    if (this.keepAlive) {
      clearInterval(this.keepAlive);
    }
    this.clients.forEach((c) => c.destroy());
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
    await this.card.stop();
  }

  get inGame() {
    return this.gameStart !== null;
  }

  /** The Wii's announcement, as a launcher hears it (state: in Melee, or in a match) */
  announcement(): Buffer {
    const b = Buffer.alloc(69);
    b.write("SLIP_READY", 0, "ascii");
    this.mac.split(":").forEach((h, i) => (b[10 + i] = parseInt(h, 16)));
    b.write(this.name.slice(0, 31), 16, "ascii");
    b.write("SLPWII", 48, "ascii");
    b[54] = 1; // format
    b[55] = 1; // file protocol
    b[56] = this.inGame ? 3 : 2; // 2 in Melee, 3 in a match
    b.write(this.version.slice(0, 12), 57, "ascii");
    return b;
  }

  /** Cuts every mirror connection (the network dropping, or a computer quitting) */
  dropMirrors() {
    this.clients.forEach((c) => c.destroy());
    this.clients.clear();
  }

  /**
   * Plays a game from a real replay: its events at `speed` times the game's pace, in pieces the
   * size the game makes them. When it ends, the Wii's copy is on its card (its name returned).
   */
  async playGame(
    replayFile: string,
    { speed = 1, onProgress }: { speed?: number; onProgress?: (frac: number) => void } = {},
  ) {
    const slp = fs.readFileSync(replayFile);
    const events = rawEvents(slp);
    const frames = Math.max(1, (new SlippiGame(replayFile).getLatestFrame()?.frame ?? 0) + 124);
    const ms = (frames / 60) * 1000;
    const tickMs = 16;
    const ticks = Math.max(1, Math.round(ms / speed / tickMs));
    // (whole events only, as the game writes a frame's events whole: pieces of about this size)
    const per = Math.ceil(events.length / ticks);
    const cuts = eventEnds(events);
    const started = new Date();
    const wiiName = `Game_${this.mac.replace(/:/g, "").toUpperCase()}_${stamp(started)}.slp`;
    this.card.writing = wiiName;
    this.gameStart = this.stream.length;
    let from = 0;
    for (const end of cuts) {
      if (end - from < per && end !== events.length) {
        continue;
      }
      this.emitEvents(events.subarray(from, end));
      from = end;
      onProgress?.(end / events.length);
      await new Promise((resolve) => setTimeout(resolve, tickMs));
    }
    this.gameStart = null;
    this.card.files[WiiFolder.REPLAYS].set(wiiName, slp);
    this.card.writing = null;
    return wiiName;
  }

  private emitEvents(data: Buffer) {
    this.lastSent = Date.now();
    const at = this.stream.length;
    this.stream = Buffer.concat([this.stream, data]);
    this.broadcast(this.replayMessage(at, data));
  }

  private replayMessage(at: number, data: Buffer, forcePos = false) {
    return message(REPLAY, { pos: pos8(at), nextPos: pos8(at + data.length), data: Uint8Array.from(data), forcePos });
  }

  private broadcast(msg: Buffer) {
    this.clients.forEach((c) => c.write(msg));
  }

  private serve(s: net.Socket) {
    let buf = Buffer.alloc(0);
    s.on("error", () => undefined);
    s.on("close", () => this.clients.delete(s));
    s.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      if (this.clients.has(s) || buf.length < 4 || buf.length < 4 + buf.readUInt32BE(0)) {
        return;
      }
      // (the handshake: answered with where reading starts; mid-game, the game's start)
      this.connections++;
      const from = this.gameStart ?? this.stream.length;
      s.write(
        message(HANDSHAKE, {
          nick: this.name,
          nintendontVersion: this.version,
          clientToken: Uint8Array.from([0, 0, 0, 7]),
          pos: pos8(from),
        }),
      );
      if (from < this.stream.length) {
        s.write(this.replayMessage(from, this.stream.subarray(from), true));
      }
      this.clients.add(s);
    });
  }
}

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}${p(
    d.getSeconds(),
  )}`;
}

/** Where each event of a game's stream ends (from its first event, which gives every event's size) */
export function eventEnds(events: Buffer): number[] {
  if (events[0] !== 0x35) {
    return [events.length];
  }
  const sizes = new Map<number, number>();
  const len = events[1];
  for (let j = 2; j + 3 <= 1 + len; j += 3) {
    sizes.set(events[j], events.readUInt16BE(j + 1));
  }
  const ends: number[] = [];
  let i = 1 + len;
  ends.push(i);
  while (i < events.length) {
    const size = sizes.get(events[i]);
    if (size === undefined) {
      break;
    }
    i += 1 + size;
    ends.push(Math.min(i, events.length));
  }
  if (ends[ends.length - 1] !== events.length) {
    ends.push(events.length);
  }
  return ends;
}
