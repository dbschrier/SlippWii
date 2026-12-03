import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { dropMirrorCopies, findPlace, gameKey, isMirrorRecording, monthOf, placeOf, tidyLayout } from "./layout";

let root: string;
beforeEach(async () => {
  root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-layout-"));
});
afterEach(async () => {
  await fs.promises.rm(root, { recursive: true, force: true });
});

/** A replay: the 15-byte head, `events`, and a summary that differs by who wrote it */
function slp(events: Buffer, writer: string): Buffer {
  const head = Buffer.from("{U\x03raw[$U#l\0\0\0\0", "latin1");
  head.writeUInt32BE(events.length, 11);
  return Buffer.concat([head, events, Buffer.from(`U\x08metadata{${writer}}}`, "latin1")]);
}
const game = (seed: number, length = 5000) => Buffer.from(Array.from({ length }, (_, i) => (i * 31 + seed * 7) % 251));

function write(dir: string, name: string, data: Buffer) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), data);
}

describe("names", () => {
  it("tells a mirror's recording from the Wii's own copy", () => {
    expect(isMirrorRecording("Game_20261202T023423.slp")).toBe(true);
    expect(isMirrorRecording("Game_00224C004B76_20261202T023509.slp")).toBe(false);
    expect(isMirrorRecording("Game_20261202T023423 (2).slp")).toBe(false);
  });
});

describe("one file per game", () => {
  it("removes the mirror's recording of the same game, keeps the rest", async () => {
    const dir = path.join(root, "SchrierWII-004B76");
    write(dir, "Game_00224C004B76_20261202T023509.slp", slp(game(1), "wii"));
    write(dir, "Game_20261202T023423.slp", slp(game(1), "launcher")); // same game
    write(dir, "Game_20261202T030000.slp", slp(game(2), "launcher")); // another game
    const removed = await dropMirrorCopies(dir, path.join(dir, "Game_00224C004B76_20261202T023509.slp"));
    expect(removed).toEqual(["Game_20261202T023423.slp"]);
    expect(fs.readdirSync(dir).sort()).toEqual(["Game_00224C004B76_20261202T023509.slp", "Game_20261202T030000.slp"]);
  });

  it("removes a recording cut short (the start of the Wii's), never one with more than the Wii's", async () => {
    const dir = path.join(root, "W-000001");
    write(dir, "Game_00224C000001_20261202T010000.slp", slp(game(3, 8000), "wii"));
    write(dir, "Game_20261202T005900.slp", slp(game(3, 6000), "launcher")); // cut short
    expect(await dropMirrorCopies(dir, path.join(dir, "Game_00224C000001_20261202T010000.slp"))).toHaveLength(1);

    const dir2 = path.join(root, "W-000002");
    write(dir2, "Game_00224C000002_20261202T010000.slp", slp(game(4, 6000), "wii")); // the Wii's shorter
    write(dir2, "Game_20261202T005900.slp", slp(game(4, 8000), "launcher"));
    expect(await dropMirrorCopies(dir2, path.join(dir2, "Game_00224C000002_20261202T010000.slp"))).toEqual([]);
  });

  it("keeps a recording whose start matches but whose game then differs", async () => {
    const dir = path.join(root, "W-000003");
    const other = Buffer.from(game(5));
    other[4000] ^= 0xff;
    write(dir, "Game_00224C000003_20261202T010000.slp", slp(game(5), "wii"));
    write(dir, "Game_20261202T005900.slp", slp(other, "launcher"));
    expect(await gameKey(path.join(dir, "Game_20261202T005900.slp"))).toBe(
      await gameKey(path.join(dir, "Game_00224C000003_20261202T010000.slp")),
    );
    expect(await dropMirrorCopies(dir, path.join(dir, "Game_00224C000003_20261202T010000.slp"))).toEqual([]);
  });
});

describe("tidyLayout", () => {
  it("moves a Wii's mirror folder into its own, one file per game, Logs, no empty leftovers", async () => {
    const sw = path.join(root, "SlippWii");
    const spectate = path.join(root, "Spectate");
    const wii = path.join(sw, "SchrierWII-004B76");
    write(wii, "Game_00224C004B76_20261202T023509.slp", slp(game(1), "wii"));
    write(path.join(wii, "logs"), "log-1.txt", Buffer.from("log"));
    write(path.join(spectate, "SchrierWII"), "Game_20261202T023423.slp", slp(game(1), "launcher")); // a copy
    write(path.join(spectate, "SchrierWII"), "Game_20261202T030000.slp", slp(game(2), "launcher")); // only here
    fs.mkdirSync(path.join(sw, "SchrierWII")); // empty, an older name
    write(path.join(spectate, "OtherWii"), "Game_20261202T040000.slp", slp(game(9), "launcher")); // no folder: left

    const done = await tidyLayout(sw, [spectate]);
    expect(done.length).toBeGreaterThan(0);
    expect(fs.readdirSync(wii).sort()).toEqual(["2026-12", "Logs"]);
    expect(fs.readdirSync(path.join(wii, "2026-12")).sort()).toEqual([
      "Game_00224C004B76_20261202T023509.slp",
      "Game_20261202T030000.slp",
    ]);
    expect(fs.readFileSync(path.join(wii, "Logs", "log-1.txt"), "utf8")).toBe("log");
    expect(fs.existsSync(path.join(spectate, "SchrierWII"))).toBe(false);
    expect(fs.existsSync(path.join(sw, "SchrierWII"))).toBe(false);
    expect(fs.existsSync(path.join(spectate, "OtherWii", "Game_20261202T040000.slp"))).toBe(true);

    // (again: nothing more to do, nothing lost)
    expect(await tidyLayout(sw, [spectate])).toEqual([]);
  });

  it("a name already there: both kept", async () => {
    const sw = path.join(root, "SlippWii");
    const spectate = path.join(root, "Spectate");
    const wii = path.join(sw, "W-0000AA");
    write(wii, "Game_20261202T030000.slp", slp(game(6), "launcher"));
    write(path.join(spectate, "W"), "Game_20261202T030000.slp", slp(game(7), "launcher"));
    await tidyLayout(sw, [spectate]);
    expect(fs.readdirSync(path.join(wii, "2026-12")).sort()).toEqual([
      "Game_20261202T030000 (2).slp",
      "Game_20261202T030000.slp",
    ]);
  });
});

describe("month folders", () => {
  it("files a game by the date in its name, either kind of name", () => {
    expect(monthOf("Game_20261202T023423.slp")).toBe("2026-12");
    expect(monthOf("Game_00224C004B76_20261130T235334.slp")).toBe("2026-11");
    expect(monthOf("log-1.txt")).toBeNull();
    expect(placeOf("/w", "Game_00224C004B76_20261130T235334.slp")).toBe(
      path.join("/w", "2026-11", "Game_00224C004B76_20261130T235334.slp"),
    );
    expect(placeOf("/w", "log-1.txt")).toBe(path.join("/w", "log-1.txt"));
  });

  it("finds a game still at the older, flat place", async () => {
    const w = path.join(root, "W-0000BB");
    write(w, "Game_00224C0000BB_20261130T235334.slp", slp(game(1), "wii"));
    expect(await findPlace(w, "Game_00224C0000BB_20261130T235334.slp")).toBe(
      path.join(w, "Game_00224C0000BB_20261130T235334.slp"),
    );
    expect(await findPlace(w, "Game_00224C0000BB_20261201T000000.slp")).toBe(
      path.join(w, "2026-12", "Game_00224C0000BB_20261201T000000.slp"),
    );
  });

  it("one file per game across months (a game played over a month's last midnight)", async () => {
    const w = path.join(root, "W-0000CC");
    write(path.join(w, "2026-12"), "Game_00224C0000CC_20261201T000040.slp", slp(game(8), "wii"));
    write(path.join(w, "2026-11"), "Game_20261130T235955.slp", slp(game(8), "launcher"));
    expect(await dropMirrorCopies(w, path.join(w, "2026-12", "Game_00224C0000CC_20261201T000040.slp"))).toEqual([
      "Game_20261130T235955.slp",
    ]);
  });
});
