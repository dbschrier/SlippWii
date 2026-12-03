import { _, makeEndpoint } from "utils/ipc";

import type { ShareChunk } from "./types";

export const ipc_shareFollow = makeEndpoint.main("share_follow", <{ path: string; from?: number }>_, <{ id: string }>_);
export const ipc_shareStop = makeEndpoint.main("share_stop", <{ id: string }>_, <Record<string, never>>_);
export const ipc_shareChunkEvent = makeEndpoint.renderer("share_chunk", <ShareChunk>_);
export const ipc_joinBegin = makeEndpoint.main(
  "join_begin",
  <{ wiiName: string; gameName: string }>_,
  <{ path: string }>_,
);
export const ipc_joinWrite = makeEndpoint.main(
  "join_write",
  <{ path: string; offset: number; data: string }>_,
  <{ written: boolean }>_,
);
export const ipc_joinEnd = makeEndpoint.main("join_end", <{ path: string }>_, <Record<string, never>>_);
export const ipc_joinClose = makeEndpoint.main("join_close", <{ wiiName: string }>_, <Record<string, never>>_);
export const ipc_joinWatch = makeEndpoint.main(
  "join_watch",
  <{ path: string; wiiName: string }>_,
  <Record<string, never>>_,
);
