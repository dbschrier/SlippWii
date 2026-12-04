import type { CheckItem } from "./verify";
import { _, makeEndpoint } from "utils/ipc";

import type { AccountInfo, CardInfo, LatestRelease, SetupProgress, SetupResult } from "./types";

export const ipc_cardSetupListCards = makeEndpoint.main("cardSetup_listCards", <Record<string, never>>_, <CardInfo[]>_);
export const ipc_cardSetupListAccounts = makeEndpoint.main(
  "cardSetup_listAccounts",
  <Record<string, never>>_,
  <AccountInfo[]>_,
);
export const ipc_cardSetupLatest = makeEndpoint.main("cardSetup_latest", <Record<string, never>>_, <LatestRelease>_);
export const ipc_cardSetupRun = makeEndpoint.main(
  "cardSetup_run",
  <{ root: string; install: boolean; uid?: string }>_,
  <SetupResult>_,
);
export const ipc_cardSetupCheck = makeEndpoint.main("cardSetup_check", <{ root: string }>_, <CheckItem[]>_);
export const ipc_cardSetupEject = makeEndpoint.main("cardSetup_eject", <{ root: string }>_, <Record<string, never>>_);
/** Melee on this computer: Slippi Launcher's disc image, or one chosen here (null: none, or cancelled) */
export const ipc_cardSetupFindIso = makeEndpoint.main(
  "cardSetup_findIso",
  <Record<string, never>>_,
  <{ path: string | null }>_,
);
export const ipc_cardSetupChooseIso = makeEndpoint.main(
  "cardSetup_chooseIso",
  <Record<string, never>>_,
  <{ path: string | null }>_,
);
export const ipc_cardSetupProgressEvent = makeEndpoint.renderer("cardSetup_progress", <SetupProgress>_);
