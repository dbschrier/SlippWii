/* SlippWii: the file service's network and card side (slippi_online/so_fileserve.h has what is
 * served and why).
 *
 * The protocol, every number big-endian. A request: its length (4 bytes), then so_fs_parse's body.
 * A reply: its length (4 bytes, not counting these 4), the request's kind, the status, the folder,
 * the request's number (4 bytes), the name (1 byte of length, then its bytes); then for a list
 * the folder's total (4 bytes), the count here (1 byte) and each entry (1 byte of length, the name,
 * its size in 4 bytes); for a read the file's size (4 bytes), the bytes here (4 bytes) and those
 * bytes.
 *
 * The card: replays are on the drive the game is not on (SlippiFileWriter.c), whose writer is on
 * another thread: every call there under that drive's own lock (so_replay_drive_lock), never
 * holding up the game's disc reads on the other drive. The logs are on the game's drive: every
 * call on them under the FatFS lock, as the problem reports' writes. */
/* (built for size, in Thumb: the kernel's code region is nearly full; the ARM926 calls between
 * ARM and Thumb code with BLX) */
#pragma GCC optimize("Os")
#pragma GCC target("thumb")

#include "SlippiFileServe.h"

#include "common.h"
#include "string.h"
#include "debug.h"
#include "net.h"
#include "ff_utf8.h"
#include "slippi_online/so_fileserve.h"
#include "../common/include/Metadata.h"
#include "slippi_online/so_platform.h"
#include "slippi_online/so_logfile.h"
#include "slippi_online/so_client.h"
#include "slippi_online/so_alloc.h"
#include "slippi_online/so_exi.h"
#include "slippi_online/so_util.h"

extern s32 top_fd;
char *getMainDrivePath(const char *path);
char *getSecondaryDrivePath(const char *path);

#define REQUEST_MOST 80	/* (the longest request: 7 bytes and a 63-byte name) */

static int fs_server = -1, fs_client = -1, fs_retries;
static struct sockaddr_in fs_addr ALIGNED(32) = {
	.sin_family = AF_INET,
	.sin_port = FILE_SERVE_PORT,
	{
		.s_addr = INADDR_ANY,
	},
};

/* ---- the card ---------------------------------------------------------------------------- */

static int on_game_drive(int folder) { return folder == SO_FS_FOLDER_LOGS; }

static const char *drive_path(int folder, const char *path)
{
	return on_game_drive(folder) ? getMainDrivePath(path) : getSecondaryDrivePath(path);
}

/* A call on the folder's drive: the game's drive under the FatFS lock (the disc reads use it); the
 * replays' drive under its own lock, which the replay writer takes too, and the FatFS lock as well
 * around what goes through ff_utf8.c's shared buffers (a path, a name). Never held longer. */
static void hold(int folder, int names)
{
	if (!on_game_drive(folder))
		so_replay_drive_lock();
	if (on_game_drive(folder) || names)
		so_fs_lock();
}

static void release(int folder, int names)
{
	if (on_game_drive(folder) || names)
		so_fs_unlock();
	if (!on_game_drive(folder))
		so_replay_drive_unlock();
}

static int wii_list(int folder, const char *dir, void (*fn)(const char *name, u32 size, void *ctx), void *ctx)
{
	DIR d;
	FILINFO info;
	FRESULT r;
	int n = 0;
	hold(folder, 1);
	r = f_opendir_char(&d, drive_path(folder, dir));
	release(folder, 1);
	if (r != FR_OK)
		return -1;
	for (;;) {
		hold(folder, 1);
		r = f_readdir(&d, &info);
		if (r == FR_OK && info.fname[0] && !(info.fattrib & AM_DIR)) {
			fn(wchar_to_char(info.fname), (u32)info.fsize, ctx);
			n++;
		}
		release(folder, 1);
		if (r != FR_OK || !info.fname[0])
			break;
	}
	hold(folder, 0);
	f_closedir(&d);
	release(folder, 0);
	return n;
}

/* The file being read, kept open between its pieces (no directory lookup for each) */
static FIL *open_file;
static char open_path[96];
static int open_folder = -1;

static void close_open(void)
{
	if (open_folder < 0)
		return;
	hold(open_folder, 0);
	f_close(open_file);
	release(open_folder, 0);
	open_folder = -1;
	open_path[0] = 0;
}

static int wii_read_at(int folder, const char *path, u32 offset, u8 *out, u32 size, u32 *file_size)
{
	UINT got = 0;
	FRESULT r;
	if (open_folder != folder || strcmp(open_path, path)) {
		close_open();
		if (!open_file && !(open_file = (FIL *)so_malloc(sizeof(FIL))))
			return -2;
		hold(folder, 1);
		r = f_open_char(open_file, drive_path(folder, path), FA_OPEN_EXISTING | FA_READ);
		release(folder, 1);
		if (r != FR_OK)
			return r == FR_NO_FILE || r == FR_NO_PATH ? -1 : -2;
		open_folder = folder;
		strncpy(open_path, path, sizeof(open_path) - 1);
		open_path[sizeof(open_path) - 1] = 0;
	}
	hold(folder, 0);
	*file_size = (u32)f_size(open_file);
	/* (in order, as a download reads: no seek, which walks the cluster chain) */
	r = offset >= *file_size || (u32)f_tell(open_file) == offset ? FR_OK : f_lseek(open_file, offset);
	if (r == FR_OK && offset < *file_size)
		r = f_read(open_file, out, size, &got);
	release(folder, 0);
	if (r != FR_OK) {
		close_open();
		return -2;
	}
	return (int)got;
}

static int wii_remove(int folder, const char *path)
{
	FRESULT r;
	if (open_folder == folder && !strcmp(open_path, path))
		close_open();
	hold(folder, 1);
	r = f_unlink_char(drive_path(folder, path));
	release(folder, 1);
	return r == FR_OK ? 0 : r == FR_NO_FILE || r == FR_NO_PATH ? -1 : -2;
}

static int wii_quiet(void)
{
	if (so_client_config()->fileserve_in_match)
		return 1;
	return so_logfile_quiet ? so_logfile_quiet() : 1;
}

extern char SlippiReplayWriting[64];	/* SlippiFileWriter.c */

static const char *wii_writing(int folder)
{
	return folder == SO_FS_FOLDER_REPLAYS && SlippiReplayWriting[0] ? SlippiReplayWriting : NULL;
}

static int wii_space(int folder, u32 *free_kb, u32 *total_kb)
{
	DWORD clusters;
	FATFS *fs;
	FRESULT r;
	u32 kb_per_cluster;
	hold(folder, 1);
	r = f_getfree_char(drive_path(folder, ""), &clusters, &fs);
	release(folder, 1);
	if (r != FR_OK)
		return -1;
#if _MAX_SS != _MIN_SS
	kb_per_cluster = (u32)fs->csize * fs->ssize / 1024;
#else
	kb_per_cluster = (u32)fs->csize / 2;
#endif
	*free_kb = (u32)clusters * kb_per_cluster;
	*total_kb = (u32)(fs->n_fatent - 2) * kb_per_cluster;
	return 0;
}

static SoFileOps ops = { wii_list, wii_read_at, wii_remove, wii_quiet, wii_writing, wii_space,
			 FILE_SERVE_PROTOCOL, SO_FS_CAN_CHECK, SLIPPWII_VERSION };

/* ---- the network ------------------------------------------------------------------------- */

static void close_client(void)
{
	if (fs_client >= 0)
		close(top_fd, fs_client);
	fs_client = -1;
	close_open();
}

static int start_server(void)
{
	if (fs_retries >= 10)
		return -1;
	fs_server = socket(top_fd, AF_INET, SOCK_STREAM, IPPROTO_IP);
	if (fs_server >= 0 && bind(top_fd, fs_server, (struct sockaddr *)&fs_addr) >= 0 && listen(top_fd, fs_server, 1) >= 0) {
		fs_retries = 0;
		return 0;
	}
	if (fs_server >= 0)
		close(top_fd, fs_server);
	fs_server = -1;
	fs_retries++;
	return -1;
}

static int readable(int sock)
{
	STACK_ALIGN(struct pollsd, p, 1, 32);
	p[0].socket = sock;
	p[0].events = POLLIN;
	p[0].revents = 0;
	return poll(top_fd, p, 1, 0) >= 0 && (p[0].revents & POLLIN);
}

/* Room to send now (or within `ms`): a send is never left to block in IOS, which sends one at a
 * time, so a computer that stops reading could otherwise hold up the game's own sends behind it */
static int writable(int sock, int ms)
{
	STACK_ALIGN(struct pollsd, p, 1, 32);
	p[0].socket = sock;
	p[0].events = POLLOUT;
	p[0].revents = 0;
	return poll(top_fd, p, 1, ms) >= 0 && (p[0].revents & POLLOUT);
}

#define SEND_WAIT_MS 100	/* in a match: the most a send waits for room before the computer is dropped */
#define SEND_WAIT_MENU_MS 1000	/* out of one: no game to protect; a match's end loads the results
				 * screen (4 MB from the disc), and 100 ms there dropped the computer
				 * mid-copy twice (2026-12-02, 02:22 and 02:33) */
#define SEND_CHUNK_MATCH 2048	/* within a socket's low-water room: a send in a match never waits */
#define SEND_CHUNK 16384

/* all of `len` bytes, or < 0 (the computer has gone, or stopped reading); sending when `out` */
static int transfer(u8 *buf, u32 len, int out)
{
	u32 done = 0;
	int idle = 0;
	u32 chunk = so_exi_in_match() ? SEND_CHUNK_MATCH : SEND_CHUNK;
	while (done < len) {
		s32 n;
		if (out) {
			u32 m = len - done < chunk ? len - done : chunk;
			if (!writable(fs_client, so_exi_in_match() ? SEND_WAIT_MS : SEND_WAIT_MENU_MS))
				return -1;
			n = sendto(top_fd, fs_client, buf + done, m, 0);
		} else {
			n = recvfrom(top_fd, fs_client, buf + done, len - done, 0);
		}
		if (n < 0 || (n == 0 && (out || ++idle > 50)))
			return -1;
		done += (u32)n;
	}
	return 0;
}

int SlippiFileServeConnected(void) { return fs_client >= 0; }

/* One request: 1 answered, 0 none waiting, < 0 the computer has gone */
static int answer_one(u8 *scratch, u32 read_most)
{
	static u8 req[REQUEST_MOST] ALIGNED(32);
	u8 *reply;
	u32 len;
	if (!readable(fs_client))
		return 0;
	if (transfer(req, 4, 0) < 0 ||
	    (len = ((u32)req[0] << 24) | ((u32)req[1] << 16) | ((u32)req[2] << 8) | req[3]) > REQUEST_MOST ||
	    transfer(req, len, 0) < 0 || !(len = so_fs_serve(&ops, req, len, scratch, read_most, &reply)) ||
	    transfer(reply, len, 1) < 0) {
		close_client();
		return -1;
	}
	/* (the live log: each file as its sending starts, each delete; not each piece) */
	if (reply[5] == SO_FS_OK && (reply[4] == SO_FS_REQ_DELETE ||
				     (reply[4] == SO_FS_REQ_READ && !(reply[7] | reply[8] | reply[9] | reply[10])))) {
		reply[12 + reply[11]] = 0;
		so_log("files: %s %s%s", reply[4] == SO_FS_REQ_DELETE ? "deleted" : "sending", reply + 12,
		       so_exi_in_match() ? " (in a match)" : "");
	}
	return 1;
}

/* Out of a match: as many requests as come within MENU_BUDGET_MS, at full size. In a match (when
 * served there at all): one piece of MATCH_PIECE bytes, at most every MATCH_GAP_MS (a refresh),
 * and only once the game has been quiet for MATCH_QUIET_MS: no frame waiting for an opponent and
 * none ahead of an opponent's input (when a rollback may follow). A busy stretch stops it, a
 * quiet one lets it go on: a transfer is never more than a small load, and never then. */
#define MENU_BUDGET_MS 8
#define MATCH_PIECE 4096
#define MATCH_GAP_MS 16
#define MATCH_QUIET_MS 500	/* since the game last waited or ran ahead of an input (so_exi_quiet_ms) */

void SlippiFileServeTick(u8 *scratch, u32 scratch_size)
{
	static u32 last_match_piece;
	u32 start;
	if (fs_server < 0) {
		start_server();
		return;
	}
	if (fs_client < 0) {
		if (readable(fs_server) && (fs_client = accept(top_fd, fs_server)) < 0) {
			close(top_fd, fs_server);
			fs_server = fs_client = -1;
		}
		return;
	}
	if (scratch_size < SO_FS_SCRATCH_MOST)
		return;
	ops.can = (u8)(SO_FS_CAN_CHECK | (so_client_config()->fileserve_in_match ? SO_FS_CAN_IN_MATCH : 0));
	if (so_exi_in_match()) {
		/* (a piece only after half a second with no wait and no frame ahead of an input: the game
		 * first, the file at a match's pace when it is quiet) */
		if (TimerDiffMs(last_match_piece) < MATCH_GAP_MS || so_exi_quiet_ms() < MATCH_QUIET_MS)
			return;
		if (answer_one(scratch, MATCH_PIECE) > 0)
			last_match_piece = read32(HW_TIMER);
		return;
	}
	start = read32(HW_TIMER);
	while (answer_one(scratch, SO_FS_READ_MOST) > 0 && TimerDiffMs(start) < MENU_BUDGET_MS)
		;
}
