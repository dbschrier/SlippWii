import { SlippiGame } from "@slippi/slippi-js/node";
import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";

import { LiveGameReader } from "./live_game";

// Real replays, if this computer has some (none kept in the repository: they hold players' names)
const realReplays = (() => {
  const dirs = [path.join(os.homedir(), "Slippi", "SlippWii"), path.join(os.homedir(), "Slippi")];
  for (const dir of dirs) {
    try {
      const found = fs
        .readdirSync(dir, { recursive: true })
        .map((f) => path.join(dir, String(f)))
        .filter((f) => f.endsWith(".slp") && fs.statSync(f).size > 100_000)
        .slice(0, 6);
      if (found.length) {
        return found;
      }
    } catch {
      // (none here)
    }
  }
  return [];
})();

describe("LiveGameReader", () => {
  it.each(realReplays.slice(0, 2))("marks a KO from the stock lost until the revival platform (%s)", async (file) => {
    // (frame by frame, as the preview would see it: each stock lost is a KO until the platform)
    const ref = new SlippiGame(file);
    const settings = ref.getSettings()!;
    const frames = ref.getFrames();
    const reader = new LiveGameReader(file);
    const g = (await reader.look())!;
    expect(g.players.every((p) => typeof p.ko === "boolean")).toBe(true);
    let checked = 0;
    for (const p of settings.players) {
      let prevStocks: number | null = null;
      for (let f = -123; frames[f]; f++) {
        const post = frames[f].players[p.playerIndex]?.post;
        if (!post || post.stocksRemaining == null) {
          continue;
        }
        if (prevStocks !== null && post.stocksRemaining < prevStocks) {
          // (the stock is gone on this frame, the percent still the KO's: hidden then)
          expect(post.actionStateId!).toBeLessThanOrEqual(0x0b);
          checked++;
        }
        prevStocks = post.stocksRemaining;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("gives nothing for a file not there, or not begun", async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-live-"));
    expect(await new LiveGameReader(path.join(dir, "none.slp")).look()).toBeNull();
    const p = path.join(dir, "short.slp");
    fs.writeFileSync(p, Buffer.from("{U\x03raw[$U#l\x00\x00\x00\x00", "latin1"));
    expect(await new LiveGameReader(p).look()).toBeNull();
    await fs.promises.rm(dir, { recursive: true, force: true });
  });

  it.skipIf(!realReplays.length).each(realReplays)(
    "follows %s as it grows, and ends where slippi-js does",
    async (file) => {
      const all = fs.readFileSync(file);
      const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-live-"));
      const p = path.join(dir, "game.slp");
      // (being written: the raw length is 0 until the end)
      const growing = Buffer.from(all);
      growing.writeUInt32BE(0, 11);
      const reader = new LiveGameReader(p);
      let lastFrame = -999;
      for (let n = 1000; n < all.length; n += 77_777) {
        fs.writeFileSync(p, growing.subarray(0, n));
        const g = await reader.look();
        if (g) {
          expect(g.frame).toBeGreaterThanOrEqual(lastFrame);
          lastFrame = g.frame;
        }
      }
      fs.writeFileSync(p, all);
      const g = (await reader.look())!;
      const ref = new SlippiGame(file);
      const latest = ref.getLatestFrame()!;
      expect(g.frame).toBe(latest.frame);
      // (by port, 1 to 4, as the game's players are numbered: every player, each their own numbers)
      const settings = ref.getSettings()!;
      expect(g.players.map((p) => p.port).sort()).toEqual(settings.players.map((p) => p.port).sort());
      for (const pl of g.players) {
        const index = settings.players.find((p) => p.port === pl.port)!.playerIndex;
        const post = latest.players[index]?.post;
        expect(pl.stocks).toBe(post?.stocksRemaining);
        expect(pl.percent).toBeCloseTo(post?.percent ?? 0, 3);
        expect(pl.ko).toBe((post?.actionStateId ?? 0) <= 0x0b);
      }
      expect(g.ended).toBe(!!ref.getGameEnd());
      await fs.promises.rm(dir, { recursive: true, force: true });
    },
  );
});
