/* SlippWii: the menu says it is there, for the SlippWii Launcher.
 *
 * In Melee the kernel announces the Wii (SLIP_READY, UDP 20582, every 10 s while nothing mirrors
 * it: kernel/SlippiNetworkBroadcast.c), and Slippi Launcher and the SlippWii Launcher list it. In
 * this menu nothing did, so a Wii was found only once Melee was running. Now the menu announces it
 * too, in the same layout, with its own first word, SLPWII_MNU: Slippi Launcher looks for
 * SLIP_READY and so does not try to mirror a Wii with no game running; the SlippWii Launcher shows
 * it as "in the SlippWii menu".
 *
 * The layout (69 bytes): the word (10), the network adapter's address (6), the console's name (32,
 * as the kernel's), then SlippWii's part: "SLPWII", a format (1), the file service's protocol (0:
 * none here yet), the state (1: the menu), SlippWii's version (12).
 *
 * The network starts in the background when the game list first shows (as Check for Updates
 * starts it, but without waiting), so the menu is never held up; nothing is sent until it is up. */
#include <gccore.h>
#include <network.h>
#include <string.h>
#include <errno.h>
#include <ogc/lwp_watchdog.h>

#include "global.h"
#include "announce.h"
#include "../../common/include/Metadata.h"

#define PORT 20582
#define EVERY_MS 2000

static int started, failed, fails;
int SlippWii_AnnounceStartedNet;	/* (update.c: the network is being started here; not again) */
static s32 sock = -1;
static s64 last;

static u32 ms_since(s64 t) { return (u32)ticks_to_millisecs(diff_ticks(t, gettime())); }

void SlippWii_AnnounceTick(void)
{
	static u8 msg[69];
	struct sockaddr_in to;
	u32 on = 1;
	if (failed)
		return;
	if (!started) {
		started = 1;
		/* (not if it is up already: Lucky Stats or Check for Updates started it. Not "busy" either:
		 * libogc says busy before anything has started it, and on 2026-12-02 taking that for
		 * "being started" left the menu with no network at all) */
		if (net_gethostip() == 0) {
			net_init_async(NULL, NULL);
			SlippWii_AnnounceStartedNet = 1;
		}
		last = gettime();
		return;
	}
	/* (up: a status of 0 or more and an address, as Check for Updates takes it, update.c) */
	if (net_get_status() < 0 || net_gethostip() == 0 || ms_since(last) < EVERY_MS)
		return;
	last = gettime();
	memset(&to, 0, sizeof(to));
	to.sin_family = AF_INET;
	to.sin_port = htons(PORT);
	to.sin_addr.s_addr = INADDR_BROADCAST;
	if (sock < 0) {
		/* As the kernel's announcement does (SlippiNetworkBroadcast.c), which works on IOS: the
		 * socket connected to the broadcast address, then sent on. (SO_BROADCAST is asked for, but
		 * IOS need not know it: on 2026-12-02 requiring it left the menu silent.) */
		sock = net_socket(PF_INET, SOCK_DGRAM, IPPROTO_IP);
		if (sock < 0) {
			sock = -1;
			return;	/* (tried again in 2 s) */
		}
		net_setsockopt(sock, SOL_SOCKET, SO_BROADCAST, &on, sizeof(on));
		if (net_connect(sock, (struct sockaddr *)&to, sizeof(to)) < 0) {
			if (++fails >= 5)
				failed = 1;	/* (no broadcast here: nothing more is tried this boot) */
			SlippWii_AnnounceStop();
			return;
		}
	}
	memset(msg, 0, sizeof(msg));
	memcpy(msg, "SLPWII_MNU", 10);
	if (net_get_mac_address(msg + 10) < 0)
		return;
	strncpy((char *)msg + 16, slippi_settings->nickname, 31);
	memcpy(msg + 48, "SLPWII", 6);
	msg[54] = 1;	/* the format */
	msg[55] = 0;	/* no file service in the menu yet */
	msg[56] = 1;	/* the menu */
	strncpy((char *)msg + 57, SLIPPWII_VERSION, 11);
	if (net_send(sock, msg, sizeof(msg), 0) < 0)
		SlippWii_AnnounceStop();	/* (a new socket in 2 s) */
}

void SlippWii_AnnounceStop(void)
{
	if (sock >= 0)
		net_close(sock);
	sock = -1;
	if (started && net_get_status() == -EBUSY)
		net_deinit();	/* (still starting: not left running into Melee, as Lucky Stats does) */
}
