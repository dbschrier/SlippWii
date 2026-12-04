/**
 * Wii Setup's card check: is what SlippWii needs on this SD card or USB drive where the Wii looks
 * for it, and whole? Only reads, and only what SlippWii owns or needs: a person's own files on the
 * card are theirs, never listed or judged, and nothing is ever changed or deleted from here.
 *
 *   - the file system (what the Homebrew Channel and Nintendont read)
 *   - SlippWii's files, byte for byte against the signed release of the version on the card
 *   - an install that stopped part way (the installer's .new files)
 *   - Melee: where Nintendont looks for it, and that it is NTSC 1.02 (the disc's first 8 bytes)
 *   - room for replays
 */
import fs from "fs";
import path from "path";

import { releaseFileAllowed, zipEntries } from "./release";

export type CheckStatus = "ok" | "warn" | "problem" | "info";
export type CheckItem = { id: string; status: CheckStatus; title: string; detail?: string; files?: string[] };

const MB = 1024 * 1024;
/** a game's replay is about this size (a long one more): only to say "about N games" */
const REPLAY_BYTES = 5 * MB;
const LOW_SPACE = 500 * MB;

const exists = (p: string) =>
  fs.promises.stat(p).then(
    (s) => s,
    () => null,
  );
const list = (dir: string) => fs.promises.readdir(dir).catch(() => [] as string[]);

// ---- SlippWii's files --------------------------------------------------------------------

export type ReleaseComparison = { total: number; missing: string[]; changed: string[] };

/** Each file the release puts on a card, read back from the card and compared byte for byte */
export async function compareRelease(zip: Buffer, root: string): Promise<ReleaseComparison> {
  const out: ReleaseComparison = { total: 0, missing: [], changed: [] };
  for (const e of (await zipEntries(zip)).filter((x) => releaseFileAllowed(x.name))) {
    out.total++;
    const onCard = await fs.promises.readFile(path.join(root, ...e.name.split("/"))).catch(() => null);
    if (!onCard) {
      out.missing.push(e.name);
    } else if (onCard.length !== e.size || !onCard.equals(await e.read())) {
      out.changed.push(e.name);
    }
  }
  return out;
}

/** The installer writes each file as <name>.new, then renames it: one left means it stopped there */
export async function interruptedInstall(root: string): Promise<string[]> {
  const found: string[] = [];
  for (const dir of ["apps/SlippWii", "slippwii", "slippwii/files", "slippwii/patches"]) {
    for (const f of await list(path.join(root, ...dir.split("/")))) {
      if (f.endsWith(".new")) {
        found.push(`${dir}/${f}`);
      }
    }
  }
  return found;
}

// ---- Melee -----------------------------------------------------------------------------------

/** A GameCube disc image's ID and revision: "GALE01" and 2 for Melee NTSC 1.02 */
export type DiscId = { id: string; revision: number };

/** .iso/.gcm: the disc's first bytes; .ciso: the same after its 32 KB block map. Others: null */
export async function readDiscId(file: string): Promise<DiscId | null> {
  const ext = path.extname(file).toLowerCase();
  const at = ext === ".iso" || ext === ".gcm" ? 0 : ext === ".ciso" ? 0x8000 : -1;
  if (at < 0) {
    return null;
  }
  try {
    const fh = await fs.promises.open(file, "r");
    try {
      const b = Buffer.alloc(8);
      const { bytesRead } = await fh.read(b, 0, 8, at);
      if (bytesRead < 8 || !/^[A-Z0-9]{6}$/.test(b.toString("latin1", 0, 6))) {
        return null;
      }
      return { id: b.toString("latin1", 0, 6), revision: b[7] };
    } finally {
      await fh.close();
    }
  } catch {
    return null;
  }
}

const DISC = /\.(iso|gcm|ciso|cso)$/i;
const UNPLAYABLE = /\.(rvz|gcz|wbfs|wia|nkit\.iso)$/i;
/** in games/<folder>/ (menu.c) */
const IN_FOLDER = [
  "game.iso",
  "game.gcm",
  "game.ciso",
  "game.cso",
  "game.iso.iso",
  "disc2.iso",
  "disc2.gcm",
  "disc2.ciso",
  "disc2.cso",
];

export type FoundImage = { file: string; placed: boolean; disc: DiscId | null };

/**
 * Disc images on the card, and whether Nintendont finds each where it is: games/<folder>/game.iso
 * (and .gcm, .ciso, .cso, disc2.*), or games/<anything>.iso or .gcm. Looks only at the card's top
 * level, games/ and the folders in it.
 */
export async function findDiscImages(root: string): Promise<FoundImage[]> {
  const out: FoundImage[] = [];
  const add = async (rel: string, placed: boolean) =>
    out.push({ file: rel, placed, disc: await readDiscId(path.join(root, ...rel.split("/"))) });
  for (const f of await list(root)) {
    if (DISC.test(f) || UNPLAYABLE.test(f)) {
      await add(f, false);
    }
  }
  const games = path.join(root, "games");
  for (const g of await list(games)) {
    const st = await exists(path.join(games, g));
    if (st?.isDirectory()) {
      for (const f of await list(path.join(games, g))) {
        if (DISC.test(f) || UNPLAYABLE.test(f)) {
          await add(`games/${g}/${f}`, IN_FOLDER.includes(f.toLowerCase()));
        }
      }
    } else if (DISC.test(g) || UNPLAYABLE.test(g)) {
      await add(`games/${g}`, /\.(iso|gcm)$/i.test(g) && !UNPLAYABLE.test(g));
    }
  }
  return out;
}

const isMelee = (d: DiscId | null) => !!d && d.id.startsWith("GAL");

/** What the check says about Melee on this card */
export function meleeItems(images: FoundImage[]): CheckItem[] {
  const items: CheckItem[] = [];
  const melee = images.filter((i) => isMelee(i.disc));
  const good = melee.filter((i) => i.placed && i.disc!.id === "GALE01" && i.disc!.revision === 2);
  if (good.length) {
    items.push({ id: "melee", status: "ok", title: "Melee NTSC 1.02", detail: good[0].file });
  }
  for (const i of melee.filter((x) => !x.placed)) {
    items.push({
      id: `melee-place-${i.file}`,
      status: "problem",
      title: "Melee is where Nintendont won't look",
      detail: `Move it to games/${i.disc!.id}/game${path.extname(i.file).toLowerCase()}`,
      files: [i.file],
    });
  }
  for (const i of melee.filter((x) => x.placed && x.disc!.id !== "GALE01")) {
    items.push({
      id: `melee-region-${i.file}`,
      status: "problem",
      title: `Not NTSC Melee (disc ID ${i.disc!.id})`,
      detail: "SlippWii plays Melee NTSC 1.02 (GALE01)",
      files: [i.file],
    });
  }
  for (const i of melee.filter((x) => x.placed && x.disc!.id === "GALE01" && x.disc!.revision !== 2)) {
    items.push({
      id: `melee-rev-${i.file}`,
      status: "problem",
      title: `Melee NTSC 1.0${i.disc!.revision}, not 1.02`,
      detail: "SlippWii plays Melee NTSC 1.02",
      files: [i.file],
    });
  }
  const unplayable = images.filter((i) => UNPLAYABLE.test(i.file) && /melee|ssbm|gale01/i.test(i.file));
  if (unplayable.length) {
    items.push({
      id: "melee-format",
      status: "problem",
      title: "Nintendont can't play this format",
      detail: "Use a plain .iso (Dolphin: right-click the game, Convert File, ISO)",
      files: unplayable.map((i) => i.file),
    });
  }
  if (!melee.length && !unplayable.length) {
    items.push({
      id: "melee-none",
      status: "info",
      title: "No Melee on this drive",
      detail: "Setup can copy yours, or it can be on another SD card or USB drive in the Wii",
    });
  }
  return items;
}

// ---- the whole check -------------------------------------------------------------------------

const FAT = /^(fat|fat16|fat32|msdos|vfat|ms-dos.*)$/i;
const EXFAT = /^exfat$/i;

export type CheckInput = {
  root: string;
  fileSystem?: string;
  freeBytes: number;
  /** the SlippWii version on the card (null: none), and that release's zip if this computer has it */
  version: string | null;
  zip: Buffer | null;
};

export async function checkCard({ root, fileSystem, freeBytes, version, zip }: CheckInput): Promise<CheckItem[]> {
  const items: CheckItem[] = [];

  if (!fileSystem || FAT.test(fileSystem)) {
    // (macOS says "msdos" for FAT16 and FAT32 alike: named as the Wii's own menus do)
    const fat = fileSystem && /16/.test(fileSystem) ? "FAT16" : /32/.test(fileSystem ?? "") ? "FAT32" : "FAT";
    items.push({ id: "fs", status: "ok", title: `Formatted ${fat}, which the Wii reads` });
  } else if (EXFAT.test(fileSystem)) {
    // (Nintendont reads exFAT, the Homebrew Channel doesn't: SlippWii can't be started from it)
    items.push({
      id: "fs",
      status: "problem",
      title: "Formatted exFAT",
      detail:
        "The Homebrew Channel can't start SlippWii from exFAT: format it as FAT32 to set it up. A USB drive with only games on it can stay exFAT.",
    });
  } else {
    items.push({
      id: "fs",
      status: "problem",
      title: `Formatted ${fileSystem}`,
      detail: "A Wii can't read it. Back up what you need, then format it as FAT32.",
    });
  }

  if (!version) {
    items.push({ id: "slippwii", status: "info", title: "SlippWii isn't on this drive yet" });
  } else if (version === "unknown") {
    items.push({
      id: "slippwii",
      status: "warn",
      title: "SlippWii's version can't be read",
      detail: "apps/SlippWii/meta.xml is missing or changed. Repair puts it back.",
    });
  } else if (!zip) {
    items.push({
      id: "slippwii",
      status: "info",
      title: `SlippWii ${version}: files not checked`,
      detail: "That release isn't saved on this computer. Updating SlippWii on it checks every file.",
    });
  } else {
    const c = await compareRelease(zip, root);
    const bad = [...c.missing, ...c.changed];
    items.push(
      bad.length
        ? {
            id: "slippwii",
            status: "problem",
            title: `${bad.length} of ${c.total} SlippWii ${version} files ${
              c.changed.length ? "changed or missing" : "missing"
            }`,
            detail: "Repair puts them back. Your accounts, settings and replays are not touched.",
            files: bad,
          }
        : {
            id: "slippwii",
            status: "ok",
            title: `SlippWii ${version}: all ${c.total} files match the signed release`,
          },
    );
  }

  const stopped = await interruptedInstall(root);
  if (stopped.length) {
    items.push({
      id: "interrupted",
      status: "warn",
      title: "An install stopped part way",
      detail: "Repair finishes it.",
      files: stopped,
    });
  }

  items.push(...meleeItems(await findDiscImages(root)));

  const games = Math.floor(freeBytes / REPLAY_BYTES);
  items.push(
    freeBytes < LOW_SPACE
      ? {
          id: "space",
          status: "warn",
          title: `Low space: room for about ${games} more games`,
          detail: "Copy replays off with Storage, then delete them from the drive when you're ready.",
        }
      : { id: "space", status: "ok", title: `Room for about ${games.toLocaleString("en-US")} more games` },
  );
  return items;
}
