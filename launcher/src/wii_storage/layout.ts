/**
 * Where everything about a Wii lives on this computer, in one place:
 *
 *   <Slippi folder>/SlippWii/
 *     SchrierWII-004B76/          one folder per Wii (its name and address: a rename keeps it)
 *       2026-12/                  its games by month (as Slippi files a PC's), one file each
 *         Game_00224C004B76_….slp
 *       Logs/                     its logs
 *     Friends/<Wii>/              games watched with Remote Spectate
 *
 * A game is recorded twice while it is mirrored: by the mirror, as it is played
 * (Game_20261202T023423.slp), and by the Wii, on its card (Game_00224C004B76_20261202T023509.slp:
 * the Wii's clock, so another time). Both hold the same game, byte for byte (checked on 5 pairs,
 * 2026-12-02). When the Wii's copy comes over, the mirror's is removed: one file per game.
 */
import { createHash } from "crypto";
import fs from "fs";
import path from "path";

export const LOGS_FOLDER = "Logs";
export const FRIENDS_FOLDER = "Friends";

/** A mirror's recording: Game_ and a time, no Wii address (the Wii's own names have one) */
export const isMirrorRecording = (name: string) => /^Game_\d{8}T\d{6}\.slp$/i.test(name);

const UBJSON_HEAD = 15;

/** A replay's game itself (its events), without the summary at its end that differs by writer */
export async function gameBytes(file: string): Promise<Buffer | null> {
  const buf = await fs.promises.readFile(file).catch(() => null);
  if (!buf || buf.length < UBJSON_HEAD + 64) {
    return null;
  }
  const rawLength = buf.readUInt32BE(11);
  return buf.subarray(UBJSON_HEAD, rawLength ? Math.min(buf.length, UBJSON_HEAD + rawLength) : buf.length);
}

/** The game's identity: its first 2 KB of events (the game's start: players, stage, seed) */
export async function gameKey(file: string): Promise<string | null> {
  const fh = await fs.promises.open(file, "r").catch(() => null);
  if (!fh) {
    return null;
  }
  try {
    const head = Buffer.alloc(UBJSON_HEAD + 2048);
    const { bytesRead } = await fh.read(head, 0, head.length, 0);
    const raw = head.subarray(UBJSON_HEAD, bytesRead);
    return raw.length >= 1024 ? createHash("sha1").update(raw).digest("hex") : null;
  } finally {
    await fh.close();
  }
}

/** "2026-12" from a game's name (Game_20261202T023423.slp, Game_00224C004B76_20261202T023509.slp) */
export function monthOf(name: string): string | null {
  const m = /(?:^|_)(\d{4})(\d{2})\d{2}T\d{6}/.exec(name);
  return m ? `${m[1]}-${m[2]}` : null;
}

export const isMonthFolder = (name: string) => /^\d{4}-\d{2}$/.test(name);

/** Where a game of this name belongs in a Wii's folder: its month's folder (else the folder itself) */
export function placeOf(wiiDir: string, name: string): string {
  const month = /\.slp(\.part)?$/i.test(name) ? monthOf(name) : null;
  return month ? path.join(wiiDir, month, name) : path.join(wiiDir, name);
}

/** Where a game of this name is: its month's folder, or the folder itself (the older, flat layout) */
export async function findPlace(wiiDir: string, name: string): Promise<string> {
  const place = placeOf(wiiDir, name);
  if (place !== path.join(wiiDir, name) && !fs.existsSync(place) && fs.existsSync(path.join(wiiDir, name))) {
    return path.join(wiiDir, name);
  }
  return place;
}

/** The folders a Wii's games are in: its month folders, and the folder itself */
async function gameFolders(wiiDir: string): Promise<string[]> {
  const subs = await fs.promises.readdir(wiiDir, { withFileTypes: true }).catch(() => [] as fs.Dirent[]);
  return [
    wiiDir,
    ...subs.filter((d) => d.isDirectory() && isMonthFolder(d.name)).map((d) => path.join(wiiDir, d.name)),
  ];
}

/**
 * The Wii's copy of a game has come over: the mirror's recordings of the same game in the folder
 * are removed. Only one whose events are the same as the Wii's, or the start of them (a recording
 * cut short); anything else stays. Returns the names removed.
 */
export async function dropMirrorCopies(wiiDir: string, wiiFile: string): Promise<string[]> {
  const key = await gameKey(wiiFile);
  if (!key) {
    return [];
  }
  const removed: string[] = [];
  let wiiRaw: Buffer | null = null;
  const files: string[] = [];
  for (const dir of await gameFolders(wiiDir)) {
    for (const name of await fs.promises.readdir(dir).catch(() => [] as string[])) {
      if (isMirrorRecording(name)) {
        files.push(path.join(dir, name));
      }
    }
  }
  for (const file of files) {
    const name = path.basename(file);
    if ((await gameKey(file)) !== key) {
      continue;
    }
    wiiRaw = wiiRaw ?? (await gameBytes(wiiFile));
    const mirrorRaw = await gameBytes(file);
    if (
      wiiRaw &&
      mirrorRaw &&
      mirrorRaw.length <= wiiRaw.length &&
      wiiRaw.subarray(0, mirrorRaw.length).equals(mirrorRaw)
    ) {
      await fs.promises.rm(file, { force: true });
      removed.push(name);
    }
  }
  return removed;
}

/** "<name>-<6 hex>": a Wii's folder; the part before the address */
const wiiFolderBase = (folder: string) => folder.replace(/-[0-9A-F]{6}$/i, "");

/**
 * Brings the layout up to date, once per start, without losing anything:
 * - a mirror folder for a Wii that has its own folder (Spectate/SchrierWII) is moved into it, file
 *   by file (a name already there is kept, the moved one gets a number), then emptied away
 * - the mirror's recordings of games the Wii's copy already has are removed (dropMirrorCopies)
 * - logs/ becomes Logs/; an empty folder left by an older name (SlippWii/SchrierWII) goes
 * Returns what it did, for the log.
 */
export async function tidyLayout(slippwiiRoot: string, mirrorRoots: string[]): Promise<string[]> {
  const done: string[] = [];
  const entries = await fs.promises.readdir(slippwiiRoot, { withFileTypes: true }).catch(() => [] as fs.Dirent[]);
  const wiiDirs = entries.filter((d) => d.isDirectory() && /-[0-9A-F]{6}$/i.test(d.name)).map((d) => d.name);

  for (const folder of wiiDirs) {
    const dir = path.join(slippwiiRoot, folder);
    const base = wiiFolderBase(folder);

    // logs/ -> Logs/ (in two steps: a Mac's disk does not tell the two apart)
    const names = await fs.promises.readdir(dir).catch(() => [] as string[]);
    if (names.includes("logs") && !names.includes(LOGS_FOLDER)) {
      await fs.promises.rename(path.join(dir, "logs"), path.join(dir, ".logs-moving"));
      await fs.promises.rename(path.join(dir, ".logs-moving"), path.join(dir, LOGS_FOLDER));
      done.push(`${folder}: logs -> ${LOGS_FOLDER}`);
    }

    // the mirror's folder for this Wii, by its name
    for (const mirrorRoot of mirrorRoots) {
      const from = path.join(mirrorRoot, base);
      if (path.resolve(from) === path.resolve(dir)) {
        continue;
      }
      const files = await fs.promises.readdir(from).catch(() => null);
      if (!files) {
        continue;
      }
      let moved = 0;
      for (const name of files.filter((n) => n.toLowerCase().endsWith(".slp"))) {
        const to = freeName(path.join(dir, name));
        await fs.promises.rename(path.join(from, name), to).catch(async () => {
          // (another disk: copy, then remove)
          await fs.promises.copyFile(path.join(from, name), to);
          await fs.promises.rm(path.join(from, name));
        });
        moved++;
      }
      if (moved) {
        done.push(`${base}: ${moved} mirror recordings moved into ${folder}`);
      }
      await removeIfEmpty(from);
    }

    // games into their month's folder (a name already there is kept, the moved one gets a number)
    let sorted = 0;
    for (const name of await fs.promises.readdir(dir).catch(() => [] as string[])) {
      const place = placeOf(dir, name);
      if (!name.toLowerCase().endsWith(".slp") || place === path.join(dir, name)) {
        continue;
      }
      await fs.promises.mkdir(path.dirname(place), { recursive: true });
      await fs.promises.rename(path.join(dir, name), freeName(place));
      sorted++;
    }
    if (sorted) {
      done.push(`${folder}: ${sorted} games sorted into month folders`);
    }

    // one file per game
    let dropped = 0;
    for (const games of await gameFolders(dir)) {
      for (const name of await fs.promises.readdir(games).catch(() => [] as string[])) {
        if (name.toLowerCase().endsWith(".slp") && !isMirrorRecording(name)) {
          dropped += (await dropMirrorCopies(dir, path.join(games, name))).length;
        }
      }
    }
    if (dropped) {
      done.push(`${folder}: ${dropped} mirror recordings removed (the Wii's own copy is here)`);
    }

    // an empty folder left by an older name
    if (await removeIfEmpty(path.join(slippwiiRoot, base))) {
      done.push(`removed the empty ${base}/`);
    }
  }
  return done;
}

async function removeIfEmpty(dir: string): Promise<boolean> {
  const left = await fs.promises.readdir(dir).catch(() => null);
  if (!left || left.some((n) => n !== ".DS_Store")) {
    return false;
  }
  await fs.promises.rm(dir, { recursive: true, force: true });
  return true;
}

/** `file`, or "name (2).slp" and on if that is taken: nothing is ever written over */
function freeName(file: string): string {
  let to = file;
  for (let i = 2; fs.existsSync(to); i++) {
    to = file.replace(/\.slp$/i, ` (${i}).slp`);
  }
  return to;
}
