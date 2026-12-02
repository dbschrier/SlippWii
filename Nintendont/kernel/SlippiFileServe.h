/* SlippWii: the Wii's replays and problem reports for the SlippWii Launcher, on a port of their
 * own (51442), so they can be fetched without mirroring (slippi_online/so_fileserve.h). */
#ifndef __SLIPPI_FILE_SERVE_H__
#define __SLIPPI_FILE_SERVE_H__

#include "global.h"

#define FILE_SERVE_PORT 51442
/* the protocol's version: announced (SlippiNetworkBroadcast.c) and in the hello (so_fileserve.h) */
#define FILE_SERVE_PROTOCOL 1

/* One step: accepts a computer, or answers one request of the one connected. Never blocks for
 * long. Called from the mirror server's thread (SlippiNetwork.c), between its own steps; `scratch`
 * is that thread's read buffer, free between them. */
void SlippiFileServeTick(u8 *scratch, u32 scratch_size);

/* 1 while a computer is connected to the file service (SlippiNetwork.c then does not wait for a
 * mirroring PC on each pass) */
int SlippiFileServeConnected(void);

#endif
