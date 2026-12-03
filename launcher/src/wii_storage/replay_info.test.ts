import { SlippiGame } from "@slippi/slippi-js/node";
import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";

import { HEAD_BYTES, replayInfo, TAIL_BYTES } from "./replay_info";

// Real replays from a SlippWii Wii, if this computer has some (they hold players' names and codes,
// so none are kept in the repository): each is read from its first and last few KB and compared
// with slippi-js reading the whole file.
const REAL = path.join(os.homedir(), "Slippi", "SlippWii");
const realReplays = (() => {
  try {
    return fs
      .readdirSync(REAL, { recursive: true })
      .map((f) => path.join(REAL, String(f)))
      .filter((f) => f.endsWith(".slp"))
      .slice(0, 25);
  } catch {
    return [];
  }
})();

describe("replayInfo", () => {
  it("gives nothing for a file that is not a replay", () => {
    expect(replayInfo(Buffer.from("not a replay"), Buffer.alloc(0))).toBeNull();
  });

  it.skipIf(realReplays.length === 0)("matches slippi-js on real Wii replays (head and tail only)", () => {
    for (const f of realReplays) {
      const data = fs.readFileSync(f);
      const info = replayInfo(data.subarray(0, HEAD_BYTES), data.subarray(Math.max(0, data.length - TAIL_BYTES)));
      const game = new SlippiGame(f);
      const settings = game.getSettings()!;
      const meta = game.getMetadata();
      expect(info, f).not.toBeNull();
      expect(info!.stageId, f).toBe(settings.stageId);
      expect(info!.isTeams, f).toBe(Boolean(settings.isTeams));
      const players = settings.players.filter((p) => p.type !== 3);
      expect(
        info!.players.map((p) => p.characterId),
        f,
      ).toEqual(players.map((p) => p.characterId));
      expect(
        info!.players.map((p) => p.characterColor),
        f,
      ).toEqual(players.map((p) => p.characterColor));
      expect(
        info!.players.map((p) => p.connectCode ?? ""),
        f,
      ).toEqual(players.map((p) => p.connectCode ?? ""));
      expect(info!.lastFrame, f).toBe(meta?.lastFrame);
      expect(info!.startTime, f).toBe(meta?.startAt);
    }
  });
});
