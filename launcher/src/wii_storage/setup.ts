import type { SettingsManager } from "@settings/settings_manager";
import { SlippiGame } from "@slippi/slippi-js/node";
import electronLog from "electron-log";
import fs from "fs";
import path from "path";

import { WiiFileClient } from "./client";
import {
  ipc_wiiStorageChangedEvent,
  ipc_wiiStorageCopy,
  ipc_wiiStorageGamePreview,
  ipc_wiiStorageList,
  ipc_wiiStorageMove,
  ipc_wiiStorageProgressEvent,
  ipc_wiiStorageRemove,
  ipc_wiiStorageReplayInfo,
  ipc_wiiStorageSync,
} from "./ipc";
import { findPlace, tidyLayout } from "./layout";
import { LiveGameReader } from "./live_game";
import { WiiFolder } from "./protocol";
import { HEAD_BYTES, replayInfo, replayInfoFromHead, TAIL_BYTES } from "./replay_info";
import {
  deleteFromWii,
  downloadFile,
  ensureWiiFolder,
  fileStates,
  folderDir,
  moveToComputer,
  syncFolder,
  withRetries,
} from "./sync";
import type { ReplayInfos, StorageActionResult, StorageFolderName, WiiRef } from "./types";

const log = electronLog.scope("wii_storage");

/**
 * SlippWii Launcher: the Storage view's work, in the main process. The renderer asks only for a
 * Wii it is connected to (the Storage button is on a connected Wii's card); this side makes the
 * Wii's folder on that first request and never for a Wii merely found.
 */
export default function setupWiiStorageIpc({ settingsManager }: { settingsManager: SettingsManager }) {
  const clients = new Map<string, WiiFileClient>();
  const syncing = new Set<string>();
  const lastSynced = new Map<string, number>();

  const root = () => path.join(settingsManager.get().settings.rootSlpPath, "SlippWii");

  const clientFor = async (ip: string): Promise<WiiFileClient> => {
    let c = clients.get(ip);
    if (!c || !c.connected) {
      c?.close();
      c = new WiiFileClient(ip);
      await c.connect();
      clients.set(ip, c);
    }
    return c;
  };

  const folderOf = (f: StorageFolderName) => (f === "logs" ? WiiFolder.LOGS : WiiFolder.REPLAYS);

  const changed = (ip: string) => {
    void ipc_wiiStorageChangedEvent.main!.trigger({ ip }).catch(() => undefined);
  };

  const progress = (ip: string) => (name: string, done: number, size: number) => {
    void ipc_wiiStorageProgressEvent.main!.trigger({ ip, name, done, size }).catch(() => undefined);
    if (done >= size) {
      changed(ip);
    }
  };

  /* Each replay's game, read once: from the copy here if there is one, else the Wii's first and
   * last few KB. Kept in the Wii's folder (.storage-index.json), by name and size. */
  const infoCache = new Map<string, ReplayInfos>();
  const indexPath = (dir: string) => path.join(dir, ".storage-index.json");
  const loadIndex = async (dir: string): Promise<ReplayInfos> => {
    if (!infoCache.has(dir)) {
      let saved: ReplayInfos = {};
      try {
        saved = JSON.parse(await fs.promises.readFile(indexPath(dir), "utf8"));
      } catch {
        // (none yet)
      }
      infoCache.set(dir, saved);
    }
    return infoCache.get(dir)!;
  };

  const readLocal = async (file: string, size: number) => {
    const fh = await fs.promises.open(file, "r");
    try {
      const head = Buffer.alloc(Math.min(HEAD_BYTES, size));
      const tail = Buffer.alloc(Math.min(TAIL_BYTES, size));
      await fh.read(head, 0, head.length, 0);
      await fh.read(tail, 0, tail.length, size - tail.length);
      return { head, tail };
    } finally {
      await fh.close();
    }
  };

  const wiiDir = (wii: WiiRef) => ensureWiiFolder(root(), wii, true);

  // The layout brought up to date once per start (a Wii's mirror folder moved into its own, one
  // file per game, Logs): nothing lost, see layout.ts
  void (async () => {
    const { rootSlpPath, spectateSlpPath } = settingsManager.get().settings;
    const done = await tidyLayout(root(), [...new Set([spectateSlpPath, path.join(rootSlpPath, "Spectate")])]).catch(
      (err) => [`not done: ${err}`],
    );
    done.forEach((line) => log.info(`storage layout: ${line}`));
  })();

  ipc_wiiStorageList.main!.handle(async ({ wii }) => {
    const c = await clientFor(wii.ip);
    const dir = await wiiDir(wii);
    const [space, replays, logs] = [
      await c.space(WiiFolder.REPLAYS),
      await c.list(WiiFolder.REPLAYS),
      await c.list(WiiFolder.LOGS),
    ];
    const toFiles = async (entries: typeof replays, folder: WiiFolder) =>
      (await fileStates(entries, folderDir(dir, folder))).map(({ entry, state }) => ({
        name: entry.name,
        size: entry.size,
        state,
      }));
    return {
      dir,
      freeBytes: space.freeBytes,
      totalBytes: space.totalBytes,
      replays: await toFiles(replays, WiiFolder.REPLAYS),
      logs: await toFiles(logs, WiiFolder.LOGS),
      syncing: syncing.has(wii.ip),
      lastSyncedAt: lastSynced.get(wii.ip),
    };
  });

  // (one reader per game being played, kept between looks; the oldest dropped past a few)
  const live = new Map<
    string,
    { reader: LiveGameReader; game: ReturnType<typeof replayInfoFromHead>; timer?: [number?, number?] }
  >();
  ipc_wiiStorageGamePreview.main!.handle(async ({ path: file }) => {
    let entry = live.get(file);
    if (!entry || !entry.game) {
      // (the first 4 KB hold the game's start: players, characters, stage, timer)
      const fh = await fs.promises.open(file, "r").catch(() => null);
      if (!fh) {
        return { game: null, live: null };
      }
      let head: Buffer;
      try {
        const b = Buffer.alloc(HEAD_BYTES);
        const { bytesRead } = await fh.read(b, 0, HEAD_BYTES, 0);
        head = b.subarray(0, bytesRead);
      } finally {
        await fh.close();
      }
      const game = replayInfoFromHead(head);
      let timer: [number?, number?] | undefined;
      try {
        const settings = game ? new SlippiGame(head).getSettings() : null;
        timer = settings ? [settings.timerType ?? undefined, settings.startingTimerSeconds ?? undefined] : undefined;
      } catch {
        timer = undefined;
      }
      entry = { reader: entry?.reader ?? new LiveGameReader(file), game, timer };
      live.set(file, entry);
      while (live.size > 8) {
        live.delete(live.keys().next().value!);
      }
    }
    if (!entry.game) {
      return { game: null, live: null };
    }
    const now = await entry.reader.look().catch(() => null);
    const played = Math.max(0, now?.frame ?? 0) / 60;
    // (TimerType: 2 counts down from the starting seconds, 3 counts up)
    const countingDown = entry.timer?.[0] === 2 && !!entry.timer?.[1];
    return {
      game: entry.game,
      live: now
        ? {
            ...now,
            countingDown,
            clockSeconds: countingDown ? Math.max(0, entry.timer![1]! - played) : played,
          }
        : null,
    };
  });

  ipc_wiiStorageReplayInfo.main!.handle(async ({ wii, names }) => {
    const c = await clientFor(wii.ip);
    const dir = await wiiDir(wii);
    const index = await loadIndex(dir);
    const sizes = new Map((await c.list(WiiFolder.REPLAYS)).map((e) => [e.name, e]));
    const out: ReplayInfos = {};
    let added = false;
    for (const name of names) {
      const entry = sizes.get(name);
      if (!entry) {
        continue;
      }
      const key = `${name}:${entry.size}`;
      if (key in index) {
        out[name] = index[key];
        continue;
      }
      if (entry.inProgress) {
        // (being written: who plays is known, the length not yet; not kept)
        const { data } = await c.readAt(WiiFolder.REPLAYS, name, 0);
        out[name] = replayInfo(data.subarray(0, HEAD_BYTES), Buffer.alloc(0));
        continue;
      }
      try {
        const local = await findPlace(dir, name);
        let head: Buffer;
        let tail: Buffer;
        if (fs.existsSync(local) && fs.statSync(local).size === entry.size) {
          ({ head, tail } = await readLocal(local, entry.size));
        } else {
          head = (await c.readAt(WiiFolder.REPLAYS, name, 0)).data.subarray(0, HEAD_BYTES);
          tail = (await c.readAt(WiiFolder.REPLAYS, name, Math.max(0, entry.size - TAIL_BYTES))).data;
        }
        index[key] = out[name] = replayInfo(head, tail);
        added = true;
      } catch (err) {
        log.warn(`replay info for ${name}: ${err}`);
      }
    }
    if (added) {
      await fs.promises.writeFile(indexPath(dir), JSON.stringify(index)).catch(() => undefined);
    }
    return out;
  });

  ipc_wiiStorageSync.main!.handle(async ({ wii }) => {
    if (syncing.has(wii.ip)) {
      return { done: [], kept: [] };
    }
    syncing.add(wii.ip);
    changed(wii.ip);
    try {
      return await syncWii(wii);
    } finally {
      syncing.delete(wii.ip);
      changed(wii.ip);
    }
  });

  const syncWii = async (wii: WiiRef): Promise<StorageActionResult> => {
    const dir = await wiiDir(wii);
    const out: StorageActionResult = { done: [], kept: [] };
    // (the Wii hanging up part-way, as at a match's end: again shortly, from where it stopped)
    await withRetries(async (n) => {
      if (n) {
        log.info(`sync ${wii.ip}: again (try ${n + 1}), the Wii hung up`);
      }
      const c = await clientFor(wii.ip);
      out.kept = [];
      for (const folder of [WiiFolder.REPLAYS, WiiFolder.LOGS]) {
        const r = await syncFolder(c, folder, folderDir(dir, folder), progress(wii.ip));
        out.done.push(...r.downloaded);
        out.kept.push(
          ...r.inProgress.map((name) => ({ name, reason: "the game being played: after it ends" })),
          ...r.failed.map((name) => ({ name, reason: "failed: the rest at the next sync" })),
        );
      }
    });
    log.info(`synced ${wii.ip}: ${out.done.length} new, ${out.kept.length} left`);
    lastSynced.set(wii.ip, Date.now());
    return out;
  };

  ipc_wiiStorageCopy.main!.handle(async ({ wii, folder, names }) => {
    const c = await clientFor(wii.ip);
    const f = folderOf(folder);
    const dir = folderDir(await wiiDir(wii), f);
    const entries = new Map((await c.list(f)).map((e) => [e.name, e]));
    const out: StorageActionResult = { done: [], kept: [] };
    for (const name of names) {
      const entry = entries.get(name);
      try {
        if (!entry) {
          throw new Error("not on the Wii");
        }
        if (!(await downloadFile(c, f, entry, dir, progress(wii.ip)))) {
          throw new Error("the game being played: after it ends");
        }
        out.done.push(f === WiiFolder.REPLAYS ? await findPlace(dir, name) : path.join(dir, name));
      } catch (err) {
        out.kept.push({ name, reason: err instanceof Error ? err.message : String(err) });
      }
    }
    changed(wii.ip);
    return out;
  });

  ipc_wiiStorageMove.main!.handle(async ({ wii, folder, names }) => {
    const c = await clientFor(wii.ip);
    const f = folderOf(folder);
    const r = await moveToComputer(c, f, names, folderDir(await wiiDir(wii), f), progress(wii.ip));
    changed(wii.ip);
    return { done: r.moved, kept: r.kept };
  });

  ipc_wiiStorageRemove.main!.handle(async ({ wii, folder, names }) => {
    const c = await clientFor(wii.ip);
    const r = await deleteFromWii(c, folderOf(folder), names);
    changed(wii.ip);
    return { done: r.deleted, kept: r.kept };
  });
}
