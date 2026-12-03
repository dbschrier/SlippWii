import fs from "fs";
import path from "path";

import type { WiiFileClient } from "./client";
import { dropMirrorCopies, findPlace, LOGS_FOLDER } from "./layout";
import type { WiiFileEntry } from "./protocol";
import { crc32, WiiFolder } from "./protocol";

/**
 * SlippWii Launcher: a Wii's replays and logs on this computer.
 *
 * A Wii's folder is made only once the launcher has connected to it (ensureWiiFolder's
 * `connected`): a console merely found on the network leaves nothing on disk. Its name is the
 * Wii's own name and the end of its network adapter's address, so a renamed Wii keeps its folder
 * and two Wiis of one name never share one:
 *
 *   <root>/<name>-<last 6 of the MAC>/        replays
 *   <root>/<name>-<last 6 of the MAC>/logs/   problem reports and game logs
 *
 * A download goes to NAME.part and continues from its size after a dropped connection; only a
 * file of exactly the Wii's size becomes NAME. The replay of the game being played (in progress on
 * the Wii) is left for the next sync. A move deletes the Wii's copy only after that check.
 */

export type WiiIdentity = { name?: string; mac: string };

export function wiiFolderName(wii: WiiIdentity): string {
  const hex = wii.mac.replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  if (hex.length !== 12) {
    throw new Error(`Not a network adapter address: ${wii.mac}`);
  }
  const name = (wii.name ?? "")
    .replace(/[^A-Za-z0-9 _-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
  return `${name || "Wii"}-${hex.slice(6)}`;
}

/**
 * The Wii's folder, made if it isn't there; only for a Wii the launcher is connected to. A folder
 * already there for this Wii's address is kept, whatever name it was made with: a renamed Wii goes
 * on with its own folder.
 */
export async function ensureWiiFolder(root: string, wii: WiiIdentity, connected: boolean): Promise<string> {
  if (!connected) {
    throw new Error("A Wii's folder is made only once the launcher has connected to it");
  }
  const suffix = "-" + wiiFolderName(wii).split("-").pop();
  let existing: string | undefined;
  try {
    existing = (await fs.promises.readdir(root, { withFileTypes: true })).find(
      (d) => d.isDirectory() && d.name.endsWith(suffix),
    )?.name;
  } catch {
    // (no root yet)
  }
  const dir = path.join(root, existing ?? wiiFolderName(wii));
  await fs.promises.mkdir(path.join(dir, LOGS_FOLDER), { recursive: true });
  return dir;
}

export function folderDir(wiiDir: string, folder: WiiFolder): string {
  return folder === WiiFolder.LOGS ? path.join(wiiDir, LOGS_FOLDER) : wiiDir;
}

export type FileState = "on-pc" | "partial" | "wii-only" | "in-progress";

async function sizeOf(p: string): Promise<number | null> {
  try {
    return (await fs.promises.stat(p)).size;
  } catch {
    return null;
  }
}

/** Where each of the Wii's files stands on this computer. */
export async function fileStates(
  entries: WiiFileEntry[],
  dir: string,
): Promise<{ entry: WiiFileEntry; state: FileState }[]> {
  return Promise.all(
    entries.map(async (entry) => {
      if (entry.inProgress) {
        return { entry, state: "in-progress" as const };
      }
      const here = await findPlace(dir, entry.name);
      const whole = await sizeOf(here);
      if (whole === entry.size) {
        return { entry, state: "on-pc" as const };
      }
      const part = await sizeOf(here + ".part");
      return { entry, state: part !== null ? ("partial" as const) : ("wii-only" as const) };
    }),
  );
}

export type Progress = (name: string, done: number, size: number) => void;

/** a read's piece as the Wii gives it out of a match (so_fileserve.h: SO_FS_READ_MOST) */
export const PIECE = 16384;
/** pieces asked for before the first comes back */
const AHEAD = 4;

/**
 * One file to `dir`, continuing a NAME.part already there. Returns false (and leaves it for later)
 * for the game being played.
 */
export async function downloadFile(
  client: WiiFileClient,
  folder: WiiFolder,
  entry: WiiFileEntry,
  dir: string,
  onProgress?: Progress,
): Promise<boolean> {
  if (entry.inProgress) {
    return false;
  }
  // (a game into its month's folder: layout.ts)
  const final = folder === WiiFolder.REPLAYS ? await findPlace(dir, entry.name) : path.join(dir, entry.name);
  if ((await sizeOf(final)) === entry.size) {
    if (folder === WiiFolder.REPLAYS) {
      await dropMirrorCopies(dir, final).catch(() => undefined);
    }
    return true;
  }
  await fs.promises.mkdir(path.dirname(final), { recursive: true });
  const part = final + ".part";
  let offset = (await sizeOf(part)) ?? 0;
  if (offset > entry.size) {
    await fs.promises.rm(part, { force: true });
    offset = 0;
  }
  const fh = await fs.promises.open(part, offset ? "a" : "w");
  try {
    let fileSize = entry.size;
    // Up to AHEAD pieces asked for at once, at the offsets they will have (the Wii answers in
    // order, a piece of PIECE bytes but the last): no round trip's wait between pieces.
    const inFlight: Promise<{ fileSize: number; data: Buffer }>[] = [];
    let asked = offset;
    const askMore = () => {
      while (inFlight.length < AHEAD && asked < fileSize) {
        const piece = client.readAt(folder, entry.name, asked);
        // (handled where it is awaited; a dropped connection fails the ones behind it too)
        piece.catch(() => undefined);
        inFlight.push(piece);
        asked += PIECE;
      }
    };
    askMore();
    while (offset < fileSize && inFlight.length) {
      const { fileSize: now, data } = await inFlight.shift()!;
      fileSize = now;
      if (data.length === 0) {
        break;
      }
      if (data.length !== PIECE && offset + data.length < fileSize) {
        // (a smaller piece than asked for, from a Wii pacing a match: the rest from here, one by one)
        await Promise.allSettled(inFlight.splice(0));
        asked = offset + data.length;
      }
      await fh.write(data);
      offset += data.length;
      onProgress?.(entry.name, offset, fileSize);
      askMore();
    }
    await Promise.allSettled(inFlight.splice(0));
    await fh.close();
    if ((await sizeOf(part)) !== fileSize) {
      throw new Error(`${entry.name}: ${offset} of ${fileSize} bytes; the rest at the next sync`);
    }
  } catch (err) {
    await fh.close().catch(() => undefined);
    throw err;
  }
  await fs.promises.rename(part, final);
  if (folder === WiiFolder.REPLAYS) {
    // (the Wii's copy is here: the mirror's recording of the same game goes, one file per game)
    await dropMirrorCopies(dir, final).catch(() => undefined);
  }
  return true;
}

export type SyncResult = { downloaded: string[]; alreadyHere: string[]; inProgress: string[]; failed: string[] };

/** Every file of `folder` not yet whole here; the game being played is left for the next sync. */
export async function syncFolder(
  client: WiiFileClient,
  folder: WiiFolder,
  dir: string,
  onProgress?: Progress,
): Promise<SyncResult> {
  const result: SyncResult = { downloaded: [], alreadyHere: [], inProgress: [], failed: [] };
  for (const { entry, state } of await fileStates(await client.list(folder), dir)) {
    if (state === "on-pc") {
      result.alreadyHere.push(entry.name);
    } else if (state === "in-progress") {
      result.inProgress.push(entry.name);
    } else {
      try {
        await downloadFile(client, folder, entry, dir, onProgress);
        result.downloaded.push(entry.name);
      } catch (err) {
        result.failed.push(entry.name);
        if (!client.connected) {
          throw err;
        }
      }
    }
  }
  return result;
}

export type MoveResult = { moved: string[]; kept: { name: string; reason: string }[] };

/**
 * Moves files to this computer: each downloaded (or already here), checked to be the Wii's size,
 * and only then deleted on the Wii. A file that fails a step stays on the Wii.
 */
export async function moveToComputer(
  client: WiiFileClient,
  folder: WiiFolder,
  names: string[],
  dir: string,
  onProgress?: Progress,
): Promise<MoveResult> {
  const result: MoveResult = { moved: [], kept: [] };
  const byName = new Map((await client.list(folder)).map((e) => [e.name, e]));
  for (const name of names) {
    const entry = byName.get(name);
    if (!entry) {
      result.kept.push({ name, reason: "not on the Wii" });
      continue;
    }
    if (entry.inProgress) {
      result.kept.push({ name, reason: "the game being played: after it ends" });
      continue;
    }
    try {
      // The copy here must be the Wii's file, byte for byte (its CRC-32 against the Wii's own,
      // computed on the Wii), before the Wii's is deleted; a copy that differs is fetched again once.
      const local = folder === WiiFolder.REPLAYS ? await findPlace(dir, name) : path.join(dir, name);
      const { crc: wiiCrc } = await client.check(folder, name);
      let same = false;
      for (let attempt = 0; attempt < 2 && !same; attempt++) {
        if (attempt > 0) {
          await fs.promises.rm(local, { force: true });
        }
        await downloadFile(client, folder, entry, dir, onProgress);
        same = (await sizeOf(local)) === entry.size && crc32(await fs.promises.readFile(local)) === wiiCrc;
      }
      if (!same) {
        result.kept.push({ name, reason: "the copy here does not match the Wii's file" });
        continue;
      }
      await client.delete(folder, name);
      result.moved.push(name);
    } catch (err) {
      result.kept.push({ name, reason: err instanceof Error ? err.message : String(err) });
    }
  }
  return result;
}

/** Deletes files on the Wii (what the player chose; no copy is needed). */
export async function deleteFromWii(
  client: WiiFileClient,
  folder: WiiFolder,
  names: string[],
): Promise<{ deleted: string[]; kept: { name: string; reason: string }[] }> {
  const out = { deleted: [] as string[], kept: [] as { name: string; reason: string }[] };
  for (const name of names) {
    try {
      await client.delete(folder, name);
      out.deleted.push(name);
    } catch (err) {
      out.kept.push({ name, reason: err instanceof Error ? err.message : String(err) });
    }
  }
  return out;
}

/**
 * Runs `attempt` again when the Wii hangs up or stops answering, a few seconds later each time
 * (2, 4, 8 s): a copy goes on where it stopped (a file part-way is resumed). A Wii can hang up on a
 * busy moment, as when a match ends and it loads the results screen; it answers again shortly.
 */
export async function withRetries<T>(
  attempt: (tryNumber: number) => Promise<T>,
  tries = 4,
  wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await attempt(i);
    } catch (err) {
      last = err;
      if (i < tries - 1) {
        await wait(2000 * 2 ** i);
      }
    }
  }
  throw last;
}
