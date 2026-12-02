/* SlippWii: the menu says it is there, for the SlippWii Launcher (source/announce.c). */
#ifndef ANNOUNCE_H
#define ANNOUNCE_H

/* Each frame of the game list: the first time, starts the announcement's thread (the network, then
 * an announcement every 2 s). Never waits. */
void SlippWii_AnnounceTick(void);

/* Before Melee starts: the thread stopped (a network start still under way cancelled). */
void SlippWii_AnnounceStop(void);

#endif
