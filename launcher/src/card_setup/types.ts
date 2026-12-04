import type { Card, CardContents } from "./cards";
import type { CheckItem } from "./verify";

export type CardInfo = Card & { contents: CardContents };

/** a Slippi account on this computer, as the page shows it (no path, no play key) */
export type AccountInfo = { uid: string; connectCode: string; displayName?: string };

export type LatestRelease = { version: string; notes: string[]; sizeBytes: number };

export type SetupStep = "download" | "verify" | "install" | "account" | "done";

export type SetupProgress = { root: string; step: SetupStep; detail?: string; done?: number; total?: number };

export type SetupResult = {
  installed?: string;
  /** SlippWii's files read back after the install, each the same as the signed release's */
  verified?: number;
  account?: { file: string; signedIn: boolean; otherSignedIn?: string; codes: number };
};

export type CardSetupService = {
  listCards(): Promise<CardInfo[]>;
  listAccounts(): Promise<AccountInfo[]>;
  latestRelease(): Promise<LatestRelease>;
  /** installs SlippWii when `install`, and puts the account `uid` on the card when given */
  setUp(root: string, options: { install: boolean; uid?: string }): Promise<SetupResult>;
  eject(root: string): Promise<void>;
  /** what the drive holds that SlippWii needs, and whether it is whole (reads only) */
  check(root: string): Promise<CheckItem[]>;
  /** Slippi Launcher's Melee disc image, if it has one */
  findMeleeIso(): Promise<string | null>;
  /** a Melee disc image chosen with the system's file picker (null: cancelled) */
  chooseMeleeIso(): Promise<string | null>;
  onProgress(handle: (p: SetupProgress) => void): () => void;
};
