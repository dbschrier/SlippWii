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
 * All of it on a thread of its own, started when the game list first shows: the network started as
 * Check for Updates starts it (SlippWii_NetworkStart, update.c), then an announcement every 2 s.
 * The menu never waits for it; starting Melee stops it at once (the start is cancelled if it is
 * still under way). (A first version started the network itself from the menu's frames and never
 * got an address on the Wii, 2026-12-02.) */
#include <gccore.h>
#include <network.h>
#include <string.h>
#include <errno.h>
#include <unistd.h>

#include "global.h"
#include "announce.h"
#include "update.h"
#include "../../common/include/Metadata.h"

#define PORT 20582
#define EVERY_MS 2000

static lwp_t thread = LWP_THREAD_NULL;
static volatile int stop;
static u8 stack[16 * 1024] ATTRIBUTE_ALIGN(32);

/* (for a test build's status line) */
volatile int SlippWii_AnnounceStage, SlippWii_AnnounceSent, SlippWii_AnnounceErr;

static int stopping(void) { return stop; }

static void *run(void *arg)
{
	static u8 msg[69] ATTRIBUTE_ALIGN(32);
	struct sockaddr_in to;
	s32 sock = -1, res;
	int tries, i;
	(void)arg;

	/* (IOS may not have its network ready yet when the list first shows: -ENETDOWN on 2026-12-02.
	 * So a failed start is tried again 3 s later, 10 times at most.) */
	for (tries = 0;; tries++) {
		SlippWii_AnnounceStage = 1;
		res = SlippWii_NetworkStart(stopping);
		if (res >= 0)
			break;
		SlippWii_AnnounceErr = res;
		if (stop || tries >= 9) {
			SlippWii_AnnounceStage = 9;
			return NULL;
		}
		SlippWii_AnnounceStage = 8;
		for (i = 0; i < 60 && !stop; i++)
			usleep(50 * 1000);
	}
	SlippWii_AnnounceStage = 2;

	memset(msg, 0, sizeof(msg));
	memcpy(msg, "SLPWII_MNU", 10);
	net_get_mac_address(msg + 10);
	strncpy((char *)msg + 16, slippi_settings->nickname, 31);
	memcpy(msg + 48, "SLPWII", 6);
	msg[54] = 1;	/* the format */
	msg[55] = 0;	/* no file service in the menu yet */
	msg[56] = 1;	/* the menu */
	strncpy((char *)msg + 57, SLIPPWII_VERSION, 11);

	memset(&to, 0, sizeof(to));
	to.sin_family = AF_INET;
	to.sin_port = htons(PORT);
	to.sin_addr.s_addr = INADDR_BROADCAST;

	while (!stop) {
		if (sock < 0) {
			/* As the kernel's announcement does (SlippiNetworkBroadcast.c), which works on IOS:
			 * the socket connected to the broadcast address, then sent on */
			u32 on = 1;
			sock = net_socket(PF_INET, SOCK_DGRAM, IPPROTO_IP);
			if (sock >= 0) {
				net_setsockopt(sock, SOL_SOCKET, SO_BROADCAST, &on, sizeof(on));
				if ((res = net_connect(sock, (struct sockaddr *)&to, sizeof(to))) < 0) {
					SlippWii_AnnounceErr = res;
					net_close(sock);
					sock = -1;
				}
			} else {
				SlippWii_AnnounceErr = sock;
			}
		}
		if (sock >= 0) {
			SlippWii_AnnounceStage = 3;
			if ((res = net_send(sock, msg, sizeof(msg), 0)) >= 0) {
				SlippWii_AnnounceSent++;
			} else {
				SlippWii_AnnounceErr = res;
				net_close(sock);
				sock = -1;
			}
		}
		for (res = 0; res < EVERY_MS / 50 && !stop; res++)
			usleep(50 * 1000);
	}
	if (sock >= 0)
		net_close(sock);
	return NULL;
}

void SlippWii_AnnounceTick(void)
{
	if (thread != LWP_THREAD_NULL)
		return;
	stop = 0;
	if (LWP_CreateThread(&thread, run, NULL, stack, sizeof(stack), 40) < 0)
		thread = LWP_THREAD_NULL;
}

void SlippWii_AnnounceStop(void)
{
	if (thread == LWP_THREAD_NULL)
		return;
	stop = 1;
	LWP_JoinThread(thread, NULL);
	thread = LWP_THREAD_NULL;
}
