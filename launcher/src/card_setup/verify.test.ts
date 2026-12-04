import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

import { checkCard, compareRelease, findDiscImages, interruptedInstall, meleeItems, readDiscId } from "./verify";

const makeZip = async (files: Record<string, string>): Promise<Buffer> => {
  // (a zip written by Python's zipfile, as a release's is)
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-vzip-"));
  for (const [n, c] of Object.entries(files)) {
    await fs.promises.mkdir(path.dirname(path.join(dir, n)), { recursive: true });
    await fs.promises.writeFile(path.join(dir, n), c);
  }
  execFileSync(
    process.platform === "win32" ? "python" : "python3",
    [
      "-c",
      "import sys, zipfile\nwith zipfile.ZipFile('r.zip', 'w', zipfile.ZIP_DEFLATED) as z:\n    [z.write(n) for n in sys.argv[1:]]",
      ...Object.keys(files),
    ],
    { cwd: dir },
  );
  const zip = await fs.promises.readFile(path.join(dir, "r.zip"));
  await fs.promises.rm(dir, { recursive: true, force: true });
  return zip;
};

const put = async (root: string, files: Record<string, string | Buffer>) => {
  for (const [n, c] of Object.entries(files)) {
    await fs.promises.mkdir(path.dirname(path.join(root, n)), { recursive: true });
    await fs.promises.writeFile(path.join(root, n), c);
  }
};

/** the first bytes of a GameCube disc: its ID, the maker's two letters, disc number, revision */
const disc = (id: string, revision: number) =>
  Buffer.concat([Buffer.from(id + "\0", "latin1"), Buffer.from([revision]), Buffer.alloc(56)]);

let card: string;
beforeEach(async () => {
  card = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-card-"));
});
afterEach(async () => {
  await fs.promises.rm(card, { recursive: true, force: true });
});

const RELEASE = {
  "apps/SlippWii/boot.dol": "BOOT",
  "apps/SlippWii/meta.xml": "<version>1.9.0</version>",
  "slippwii/files/a.bin": "AAAA",
  "README-SlippWii.txt": "readme",
};

describe("compareRelease", () => {
  it("finds every file whole, and the person's own files are not its business", async () => {
    await put(card, { ...RELEASE, "slippwii/user.json": "mine", "photos/x.jpg": "mine" });
    expect(await compareRelease(await makeZip(RELEASE), card)).toEqual({ total: 4, missing: [], changed: [] });
  });

  it("names a missing file and a changed one", async () => {
    await put(card, { ...RELEASE, "slippwii/files/a.bin": "AAAB" });
    await fs.promises.rm(path.join(card, "apps/SlippWii/boot.dol"));
    const c = await compareRelease(await makeZip(RELEASE), card);
    expect(c.missing).toEqual(["apps/SlippWii/boot.dol"]);
    expect(c.changed).toEqual(["slippwii/files/a.bin"]);
  });
});

describe("interruptedInstall", () => {
  it("finds the installer's .new files", async () => {
    await put(card, { "apps/SlippWii/boot.dol.new": "half", "slippwii/files/a.bin": "x" });
    expect(await interruptedInstall(card)).toEqual(["apps/SlippWii/boot.dol.new"]);
  });
});

describe("Melee", () => {
  it("reads a disc's ID and revision (.iso, and .ciso after its block map)", async () => {
    await put(card, {
      "a.iso": disc("GALE01", 2),
      "b.ciso": Buffer.concat([Buffer.from("CISO"), Buffer.alloc(0x8000 - 4), disc("GALE01", 1)]),
      "c.iso": Buffer.from("not a disc at all"),
    });
    expect(await readDiscId(path.join(card, "a.iso"))).toEqual({ id: "GALE01", revision: 2 });
    expect(await readDiscId(path.join(card, "b.ciso"))).toEqual({ id: "GALE01", revision: 1 });
    expect(await readDiscId(path.join(card, "c.iso"))).toBeNull();
  });

  it("knows where Nintendont looks", async () => {
    await put(card, {
      "games/GALE01/game.iso": disc("GALE01", 2),
      "games/Melee 102.iso": disc("GALE01", 2),
      "games/Melee/melee.iso": disc("GALE01", 2), // (a folder's image must be named game.iso)
      "melee.iso": disc("GALE01", 2), // (not in games/)
      "games/x.ciso": disc("GALE01", 2), // (a .ciso only in a folder)
    });
    const placed = Object.fromEntries((await findDiscImages(card)).map((i) => [i.file, i.placed]));
    expect(placed).toEqual({
      "games/GALE01/game.iso": true,
      "games/Melee 102.iso": true,
      "games/Melee/melee.iso": false,
      "melee.iso": false,
      "games/x.ciso": false,
    });
  });

  it("says what is wrong with each Melee, and leaves other games alone", async () => {
    await put(card, {
      "games/GALE01/game.iso": disc("GALE01", 0),
      "games/GALP01/game.iso": disc("GALP01", 0),
      "games/GMSE01/game.iso": disc("GMSE01", 0), // (another game: fine, not listed)
      "melee.iso": disc("GALE01", 2),
      "games/Melee.rvz": "compressed",
    });
    const items = meleeItems(await findDiscImages(card));
    expect(items.map((i) => [i.status, i.title])).toEqual([
      ["problem", "Melee is where Nintendont won't look"],
      ["problem", "Not NTSC Melee (disc ID GALP01)"],
      ["problem", "Melee NTSC 1.00, not 1.02"],
      ["problem", "Nintendont can't play this format"],
    ]);
    expect(items[0].detail).toBe("Move it to games/GALE01/game.iso");
  });

  it("is fine with Melee NTSC 1.02 where it belongs", async () => {
    await put(card, { "games/GALE01/game.iso": disc("GALE01", 2) });
    expect(meleeItems(await findDiscImages(card))).toEqual([
      { id: "melee", status: "ok", title: "Melee NTSC 1.02", detail: "games/GALE01/game.iso" },
    ]);
  });
});

describe("checkCard", () => {
  it("a well set up card: every line fine", async () => {
    await put(card, { ...RELEASE, "games/GALE01/game.iso": disc("GALE01", 2) });
    const items = await checkCard({
      root: card,
      fileSystem: "msdos",
      freeBytes: 8 * 1024 ** 3,
      version: "1.9.0",
      zip: await makeZip(RELEASE),
    });
    expect(items.every((i) => i.status === "ok")).toBe(true);
    expect(items.map((i) => i.id)).toEqual(["fs", "slippwii", "melee", "space"]);
  });

  it("exFAT can't hold SlippWii (the Homebrew Channel doesn't read it): a problem, with the way out", async () => {
    const items = await checkCard({
      root: card,
      fileSystem: "exfat",
      freeBytes: 8 * 1024 ** 3,
      version: null,
      zip: null,
    });
    expect(items[0]).toMatchObject({ id: "fs", status: "problem", title: "Formatted exFAT" });
    expect(items[0].detail).toContain("FAT32");
  });

  it("says plainly what it couldn't check, and what the Wii can't read", async () => {
    const items = await checkCard({
      root: card,
      fileSystem: "apfs",
      freeBytes: 100 * 1024 ** 2,
      version: "1.8.3",
      zip: null,
    });
    expect(items.map((i) => [i.id, i.status])).toEqual([
      ["fs", "problem"],
      ["slippwii", "info"],
      ["melee-none", "info"],
      ["space", "warn"],
    ]);
  });
});
