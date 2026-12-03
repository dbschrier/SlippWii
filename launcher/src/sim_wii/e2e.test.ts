/**
 * The launcher end to end against a simulated Wii (sim_wii.ts): the launcher's own mirror, live
 * preview, Storage copy, one-file-per-game and folder layout, as they run in the app. Real replays
 * are played as live games (this computer's, when it has some: they hold players' names, so none
 * are kept in the repository).
 */
import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { consoleNickname, slippWiiPart } from "../console/console_nickname";
import { MirrorManager } from "../console/mirror_manager";
import { MirrorEvent } from "../console/types";
import { WiiFileClient } from "../wii_storage/client";
import { dropMirrorCopies, isMirrorRecording, placeOf } from "../wii_storage/layout";
import { LiveGameReader } from "../wii_storage/live_game";
import { WiiFolder } from "../wii_storage/protocol";
import { syncFolder, withRetries } from "../wii_storage/sync";
import { rawEvents, SimWii } from "./sim_wii";

const REAL = (() => {
  const roots = [path.join(os.homedir(), "Slippi", "SlippWii")];
  const out: string[] = [];
  for (const r of roots) {
    try {
      for (const f of fs.readdirSync(r, { recursive: true })) {
        const p = path.join(r, String(f));
        if (/Game_[0-9A-F]{12}_.*\.slp$/i.test(p) && fs.statSync(p).size > 500_000) {
          out.push(p);
        }
      }
    } catch {
      // (none here)
    }
  }
  return out.slice(0, 3);
})();

let dir: string;
let wii: SimWii;
let mirror: MirrorManager;
let filePath: string | null;

beforeEach(async () => {
  dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-e2e-"));
  wii = new SimWii({ name: "SimWii" });
  await wii.start();
  mirror = new MirrorManager();
  filePath = null;
  mirror.on(MirrorEvent.MIRROR_STATUS_CHANGE, ({ info }: any) => {
    if ("filePath" in info) {
      filePath = info.filePath;
    }
  });
  mirror.on(MirrorEvent.ERROR, () => undefined);
});

afterEach(async () => {
  await mirror.disconnect("127.0.0.1").catch(() => undefined);
  await wii.stop();
  await fs.promises.rm(dir, { recursive: true, force: true });
});

const wiiDir = () => path.join(dir, "SimWii-0000DE");
const connect = () =>
  mirror.connect({
    id: 1,
    ipAddress: "127.0.0.1",
    port: wii.mirrorPort,
    folderPath: path.join(wiiDir(), "2026-12"),
    isRealtime: false,
    enableRelay: false,
    useNicknameFolders: false,
    mac: wii.mac,
  });
const until = async (cond: () => boolean, ms = 10000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) {
      throw new Error("timed out");
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
};
const slpsIn = (d: string) =>
  fs.existsSync(d)
    ? fs
        .readdirSync(d, { recursive: true })
        .map(String)
        .filter((n) => n.endsWith(".slp"))
    : [];

describe("discovery", () => {
  it("the launcher reads the Wii's announcement: name, address, version, state", () => {
    const msg = wii.announcement();
    expect(consoleNickname(msg)).toBe("SimWii");
    expect(slippWiiPart(msg)).toMatchObject({ version: "1.9.0", state: "melee" });
  });
});

describe.skipIf(!REAL.length)("a game, end to end", () => {
  it("mirrored live, previewed live, copied after: one file per game, the Wii's own, byte for byte", async () => {
    await connect();
    await until(() => wii.connections === 1);
    const frames: number[] = [];
    let reader: LiveGameReader | null = null;
    const game = wii.playGame(REAL[0], {
      speed: 40,
      onProgress: () => {
        if (filePath && !reader) {
          reader = new LiveGameReader(filePath);
        }
        void reader?.look().then((g) => g && frames.push(g.frame));
      },
    });
    const wiiName = await game;
    await until(() => filePath === null); // (the mirror's file closed at the game's end)

    // the live preview followed the game as it was played, frame by frame, forward
    expect(frames.length).toBeGreaterThan(5);
    expect(frames.every((f, i) => i === 0 || f >= frames[i - 1])).toBe(true);

    // the mirror's recording holds the whole game
    const recorded = slpsIn(wiiDir()).filter((n) => isMirrorRecording(path.basename(n)));
    expect(recorded).toHaveLength(1);
    const original = fs.readFileSync(REAL[0]);
    expect(rawEvents(fs.readFileSync(path.join(wiiDir(), recorded[0]))).equals(rawEvents(original))).toBe(true);

    // Storage copies the Wii's own; the recording of the same game goes
    const client = new WiiFileClient("127.0.0.1", { port: wii.card.port });
    await client.connect();
    const r = await syncFolder(client, WiiFolder.REPLAYS, wiiDir());
    client.close();
    expect(r.downloaded).toEqual([wiiName]);
    const left = slpsIn(wiiDir());
    expect(left).toEqual([path.relative(wiiDir(), placeOf(wiiDir(), wiiName))]);
    expect(fs.readFileSync(placeOf(wiiDir(), wiiName)).equals(original)).toBe(true);
  }, 60000);

  it("connecting mid-game gets the whole game (the Wii sends it from the start)", async () => {
    let connected = false;
    await wii.playGame(REAL[0], {
      speed: 40,
      onProgress: (frac) => {
        if (frac > 0.4 && !connected) {
          connected = true;
          void connect();
        }
      },
    });
    await until(() => filePath === null || slpsIn(wiiDir()).length > 0);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const recorded = slpsIn(wiiDir());
    expect(recorded).toHaveLength(1);
    expect(
      rawEvents(fs.readFileSync(path.join(wiiDir(), recorded[0]))).equals(rawEvents(fs.readFileSync(REAL[0]))),
    ).toBe(true);
  }, 60000);

  it("the connection dropping mid-game: reconnected, the game is still whole", async () => {
    await connect();
    await until(() => wii.connections === 1);
    let dropped = false;
    await wii.playGame(REAL[0], {
      speed: 40,
      onProgress: (frac) => {
        if (frac > 0.5 && !dropped) {
          dropped = true;
          wii.dropMirrors();
          void mirror.disconnect("127.0.0.1").then(() => connect());
        }
      },
    });
    await until(() => wii.connections === 2);
    await new Promise((resolve) => setTimeout(resolve, 800));
    // (the newest recording, from the reconnect: the game from its start)
    const recorded = slpsIn(wiiDir())
      .map((n) => path.join(wiiDir(), n))
      .sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
    expect(rawEvents(fs.readFileSync(recorded[0])).equals(rawEvents(fs.readFileSync(REAL[0])))).toBe(true);
  }, 60000);
});

describe.skipIf(!REAL.length)("Storage against the Wii", () => {
  it("a copy the Wii hangs up on partway finishes, byte for byte, and the recording goes", async () => {
    const name = "Game_00224C0000DE_20261202T010000.slp";
    const data = fs.readFileSync(REAL[0]);
    wii.card.files[WiiFolder.REPLAYS].set(name, data);
    // a mirror recording of the same game already here
    const rec = path.join(wiiDir(), "2026-12", "Game_20261202T005930.slp");
    fs.mkdirSync(path.dirname(rec), { recursive: true });
    fs.writeFileSync(rec, data);
    wii.card.dropAfterBytes = Math.floor(data.length / 3);
    let tries = 0;
    await withRetries(
      async () => {
        tries++;
        const c = new WiiFileClient("127.0.0.1", { port: wii.card.port });
        await c.connect();
        try {
          await syncFolder(c, WiiFolder.REPLAYS, wiiDir()).then((r) => {
            if (r.failed.length) {
              throw new Error("The Wii hung up");
            }
          });
        } finally {
          c.close();
        }
      },
      4,
      async () => undefined,
    );
    expect(tries).toBe(2);
    expect(fs.readFileSync(placeOf(wiiDir(), name)).equals(data)).toBe(true);
    expect(await dropMirrorCopies(wiiDir(), placeOf(wiiDir(), name))).toEqual([]); // (already gone)
    expect(fs.existsSync(rec)).toBe(false);
  }, 60000);
});
