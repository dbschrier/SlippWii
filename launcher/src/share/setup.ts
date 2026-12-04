import type { DolphinManager } from "@dolphin/manager";
import type { SettingsManager } from "@settings/settings_manager";
import { FRIENDS_FOLDER } from "@wii_storage/layout";
import fs from "fs";
import os from "os";
import path from "path";

import {
  ipc_joinBegin,
  ipc_joinClose,
  ipc_joinEnd,
  ipc_joinWatch,
  ipc_joinWrite,
  ipc_shareChunkEvent,
  ipc_shareFollow,
  ipc_shareStop,
} from "./ipc";
import { FileAssembler, FileTail } from "./tail";

/**
 * Share and Join, the main process's part: following the mirror's growing replay for Share; for
 * Join, a friend's game written here as it comes and watched in Dolphin's mirror mode, as a Wii of
 * one's own is (console/mirror.worker.interface.ts). The connection itself is the renderer's
 * (WebRTC, peer to peer: lib/share).
 */
export default function setupShareIpc({
  settingsManager,
  dolphinManager,
}: {
  settingsManager: SettingsManager;
  dolphinManager: DolphinManager;
}) {
  const tails = new Map<string, FileTail>();
  const joined = new Map<string, FileAssembler>();
  let next = 1;

  ipc_shareFollow.main!.handle(async ({ path: file, from }) => {
    const id = String(next++);
    const tail = new FileTail(
      file,
      (offset, bytes) => {
        void ipc_shareChunkEvent.main!.trigger({ id, offset, data: bytes.toString("base64") }).catch(() => undefined);
      },
      from ?? 0,
    );
    tails.set(id, tail);
    tail.start();
    return { id };
  });

  ipc_shareStop.main!.handle(async ({ id }) => {
    // (a last look first: the game's end, and its header filled in, are not left behind)
    await tails.get(id)?.look();
    tails.get(id)?.stop();
    tails.delete(id);
    return {};
  });

  const safe = (s: string) => s.replace(/[^A-Za-z0-9 _.-]/g, "").trim() || "Wii";

  // Games watched with Spectate: kept in Friends/<Wii>, or (Keep games I spectate off) in a
  // temporary folder, each deleted when the next game begins and all when spectating stops
  const tempRoot = path.join(os.tmpdir(), "slippwii-spectate");
  void fs.promises.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined); // (left from before)
  const temporary = new Map<string, string[]>(); // by the friend's Wii: its games here, temporary
  const dropTemporary = async (wii: string, keepLast = false) => {
    const files = temporary.get(wii) ?? [];
    const drop = keepLast ? files.slice(0, -1) : files;
    await Promise.all(drop.map((f) => fs.promises.rm(f, { force: true }).catch(() => undefined)));
    temporary.set(wii, keepLast ? files.slice(-1) : []);
  };

  ipc_joinBegin.main!.handle(async ({ wiiName, gameName }) => {
    const keep = settingsManager.get().settings.keepSpectatedGames ?? true;
    const dir = keep
      ? path.join(settingsManager.get().settings.rootSlpPath, "SlippWii", FRIENDS_FOLDER, safe(wiiName))
      : path.join(tempRoot, safe(wiiName));
    await fs.promises.mkdir(dir, { recursive: true });
    const file = path.join(dir, safe(gameName).endsWith(".slp") ? safe(gameName) : `${safe(gameName)}.slp`);
    const out = new FileAssembler(file);
    await out.open();
    joined.set(file, out);
    if (!keep) {
      // (the game before: Dolphin has moved on from it)
      temporary.set(safe(wiiName), [...(temporary.get(safe(wiiName)) ?? []), file]);
      await dropTemporary(safe(wiiName), true);
    }
    return { path: file };
  });

  ipc_joinWrite.main!.handle(async ({ path: file, offset, data }) => {
    const out = joined.get(file);
    return { written: out ? await out.write(offset, Buffer.from(data, "base64")) : false };
  });

  ipc_joinEnd.main!.handle(async ({ path: file }) => {
    await joined.get(file)?.close();
    joined.delete(file);
    return {};
  });

  ipc_joinClose.main!.handle(async ({ wiiName }) => {
    dolphinManager.closePlaybackDolphin(`join-${safe(wiiName)}`);
    // (spectating stopped: its temporary games go, after Dolphin has let go of them)
    setTimeout(() => void dropTemporary(safe(wiiName)), 2000);
    return {};
  });

  ipc_joinWatch.main!.handle(async ({ path: file, wiiName }) => {
    // (one Dolphin per friend's Wii, following each game as it comes, close to real time)
    await dolphinManager.launchPlaybackDolphin(`join-${safe(wiiName)}`, {
      mode: "mirror",
      isRealTimeMode: true,
      replay: file,
      gameStation: wiiName,
    });
    return {};
  });
}
