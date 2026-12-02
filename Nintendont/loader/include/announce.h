/* SlippWii: the menu says it is there, for the SlippWii Launcher (source/announce.c). */
#ifndef ANNOUNCE_H
#define ANNOUNCE_H

/* Each frame of the game list: starts the network in the background the first time, then once it
 * is up announces the Wii every 2 s. Never waits. */
void SlippWii_AnnounceTick(void);

/* Before Melee starts: the announcement's socket closed, and a network still starting stopped. */
void SlippWii_AnnounceStop(void);

#endif
