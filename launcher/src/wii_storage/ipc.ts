import type { GameInfo } from "@replays/types";
import { _, makeEndpoint } from "utils/ipc";

import type {
  LivePreview,
  ReplayInfos,
  StorageActionResult,
  StorageFolderName,
  StorageProgress,
  WiiRef,
  WiiStorageListing,
} from "./types";

export const ipc_wiiStorageList = makeEndpoint.main("wiiStorage_list", <{ wii: WiiRef }>_, <WiiStorageListing>_);

export const ipc_wiiStorageSync = makeEndpoint.main("wiiStorage_sync", <{ wii: WiiRef }>_, <StorageActionResult>_);

export const ipc_wiiStorageCopy = makeEndpoint.main(
  "wiiStorage_copy",
  <{ wii: WiiRef; folder: StorageFolderName; names: string[] }>_,
  <StorageActionResult>_,
);

export const ipc_wiiStorageMove = makeEndpoint.main(
  "wiiStorage_move",
  <{ wii: WiiRef; folder: StorageFolderName; names: string[] }>_,
  <StorageActionResult>_,
);

export const ipc_wiiStorageRemove = makeEndpoint.main(
  "wiiStorage_remove",
  <{ wii: WiiRef; folder: StorageFolderName; names: string[] }>_,
  <StorageActionResult>_,
);

export const ipc_wiiStorageReplayInfo = makeEndpoint.main(
  "wiiStorage_replayInfo",
  <{ wii: WiiRef; names: string[] }>_,
  <ReplayInfos>_,
);

/** Who is playing whom, where: from the start of a replay being written (the mirror's) */
export const ipc_wiiStorageGamePreview = makeEndpoint.main(
  "wiiStorage_gamePreview",
  <{ path: string }>_,
  <{ game: Omit<GameInfo, "startTime" | "lastFrame"> | null; live: LivePreview | null }>_,
);

export const ipc_wiiStorageProgressEvent = makeEndpoint.renderer("wiiStorage_progress", <StorageProgress>_);

export const ipc_wiiStorageChangedEvent = makeEndpoint.renderer("wiiStorage_changed", <{ ip: string }>_);
