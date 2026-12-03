import { Preconditions } from "@common/preconditions";
import type { DolphinManager } from "@dolphin/manager";
import type { DolphinPlaybackClosedEvent } from "@dolphin/types";
import { DolphinEventType, DolphinLaunchType } from "@dolphin/types";
import type { SettingsManager } from "@settings/settings_manager";
import { ensureWiiFolder } from "@wii_storage/sync";
import log from "electron-log";
import path from "path";

import { connectionScanner } from "./connection_scanner";
import {
  ipc_connectToConsoleMirror,
  ipc_disconnectFromConsoleMirror,
  ipc_resendConsoleStatuses,
  ipc_startDiscovery,
  ipc_startMirroring,
  ipc_stopDiscovery,
} from "./ipc";
import type { MirrorWorker } from "./mirror.worker.interface";
import { createMirrorWorker } from "./mirror.worker.interface";

export default function setupConsoleIpc({
  dolphinManager,
  settingsManager,
}: {
  dolphinManager: DolphinManager;
  settingsManager: SettingsManager;
}) {
  let mirrorWorker: MirrorWorker | undefined;

  dolphinManager.events
    .filter<DolphinPlaybackClosedEvent>((event) => {
      return event.type === DolphinEventType.CLOSED && event.dolphinType === DolphinLaunchType.PLAYBACK;
    })
    .subscribe((event) => {
      if (mirrorWorker) {
        void mirrorWorker.dolphinClosed(event.instanceId).catch(log.error);
      }
    });

  ipc_connectToConsoleMirror.main!.handle(async ({ config: asked }) => {
    let config = asked;
    if (!mirrorWorker) {
      // Only initialize the worker when we actually start connecting
      mirrorWorker = await createMirrorWorker(dolphinManager);
    }

    // (SlippWii: a Wii known by its address records into its own folder, beside its Storage copies)
    if (config.mac) {
      try {
        const dir = await ensureWiiFolder(
          path.join(settingsManager.get().settings.rootSlpPath, "SlippWii"),
          { name: config.nickname ?? "Wii", mac: config.mac },
          true,
        );
        // (this month's folder, as the Wii's own copies are filed: wii_storage/layout.ts)
        const now = new Date();
        const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
        config = { ...config, folderPath: path.join(dir, month), useNicknameFolders: false };
      } catch {
        // (an address not understood: the folder chosen in the connection, as before)
      }
    }
    await mirrorWorker.connectToConsole(config);
    return { success: true };
  });

  ipc_disconnectFromConsoleMirror.main!.handle(async ({ ip }) => {
    Preconditions.checkExists(
      mirrorWorker,
      "Failed to disconnect from console. Was the console connected to begin with?",
    );

    await mirrorWorker.disconnectFromConsole(ip);

    // Check if there are any remaining active mirrors
    const activeMirrors = await mirrorWorker.getActiveMirrorCount();
    if (activeMirrors === 0) {
      // No more active consoles - terminate the worker to free resources
      log.debug("No active console mirrors remaining, terminating mirror worker");
      await mirrorWorker.terminate();
      mirrorWorker = undefined;
    }

    return { success: true };
  });

  ipc_resendConsoleStatuses.main!.handle(async () => {
    // (no worker yet: nothing connected, nothing to say)
    await mirrorWorker?.resendStatuses();
    return { success: true };
  });

  ipc_startMirroring.main!.handle(async ({ ip }) => {
    Preconditions.checkExists(mirrorWorker, "Failed to start mirroring. Is the console connected?");

    await mirrorWorker.startMirroring(ip);
    return { success: true };
  });

  ipc_startDiscovery.main!.handle(async () => {
    await connectionScanner.startScanning();
    return { success: true };
  });

  ipc_stopDiscovery.main!.handle(async () => {
    connectionScanner.stopScanning();
    return { success: true };
  });
}
