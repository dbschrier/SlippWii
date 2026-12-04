import type { GameInfo } from "@replays/types";

import type { FileState } from "./sync";

/** A Wii the launcher is connected to, as the Storage view names it. */
export type WiiRef = { ip: string; mac: string; name?: string };

export type StorageFile = { name: string; size: number; state: FileState };

export type WiiStorageListing = {
  /** this Wii's folder on this computer */
  dir: string;
  freeBytes: number;
  totalBytes: number;
  replays: StorageFile[];
  logs: StorageFile[];
  /** a sync of this Wii is running now (automatic or Sync now) */
  syncing: boolean;
  /** when the last sync of this Wii ended, ms since 1970 (automatic or Sync now) */
  lastSyncedAt?: number;
};

export type StorageFolderName = "replays" | "logs";

export type StorageActionResult = { done: string[]; kept: { name: string; reason: string }[] };

export type StorageProgress = { ip: string; name: string; done: number; size: number };

/** Each replay's game (as the Replays page shows it), by name; null: not readable as a replay */
/** A game as it is played: the latest frame, each player's stocks and percent, and the timer */
export type LivePreview = {
  frame: number;
  /** ko: off screen after losing a stock, until back on the revival platform (Melee hides the percent) */
  players: { port: number; stocks: number; percent: number; ko?: boolean }[];
  ended: boolean;
  /** seconds left on a counting-down timer; seconds played otherwise */
  clockSeconds: number;
  countingDown: boolean;
};

export type ReplayInfos = Record<string, GameInfo | null>;

export type WiiStorageService = {
  list(wii: WiiRef): Promise<WiiStorageListing>;
  sync(wii: WiiRef): Promise<StorageActionResult>;
  /** copies to this computer, the Wii keeps its own; done holds each copy's full path */
  copy(wii: WiiRef, folder: StorageFolderName, names: string[]): Promise<StorageActionResult>;
  move(wii: WiiRef, folder: StorageFolderName, names: string[]): Promise<StorageActionResult>;
  remove(wii: WiiRef, folder: StorageFolderName, names: string[]): Promise<StorageActionResult>;
  /** the games in replays (cached: each is read once, its first and last few KB) */
  replayInfo(wii: WiiRef, names: string[]): Promise<ReplayInfos>;
  /** who is playing whom, where, from a replay being written on this computer (the mirror's) */
  gamePreview(
    path: string,
  ): Promise<{ game: Omit<GameInfo, "startTime" | "lastFrame"> | null; live: LivePreview | null }>;
  onProgress(handle: (p: StorageProgress) => void): () => void;
  /** a Wii's files changed here or there (a copy, a move, a delete): the view reads them again */
  onChanged(handle: (ip: string) => void): () => void;
};
