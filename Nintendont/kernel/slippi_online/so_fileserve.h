/* SlippWii: the Wii's replays and problem reports for a computer on the network (the SlippWii
 * Launcher), over the mirror connection (SlippiNetwork.c): list them, read them a piece at a
 * time, delete them. So nobody takes the SD card out to get them.
 *
 * Two folders only, and only their files: the replays (/Slippi, *.slp, on the drive replays are
 * written to) and the problem reports and game logs (/slippwii/logs, *.txt). A name with a path,
 * another extension or anything outside [A-Za-z0-9_.-] is refused: user.json, the accounts and a
 * play key can never be read or deleted this way.
 *
 * Never in a match, nor while the game's next files load: the game itself is read from the same
 * card, and a transfer then could hitch it. A request then is answered "busy" and the computer
 * asks again later (the rule of the problem reports' writes, so_logfile.c). */
#ifndef SO_FILESERVE_H
#define SO_FILESERVE_H

#include "global.h"

enum {
	SO_FS_FOLDER_REPLAYS = 0,	/* /Slippi, *.slp */
	SO_FS_FOLDER_LOGS = 1,		/* /slippwii/logs, *.txt */
	SO_FS_FOLDERS = 2
};

enum {
	SO_FS_OK = 0,
	SO_FS_BUSY = 1,		/* a match or a load: ask again after it */
	SO_FS_REFUSED = 2,	/* not one of the two folders' files */
	SO_FS_NOT_FOUND = 3,
	SO_FS_FAILED = 4	/* the card failed the read or the delete */
};

enum {
	SO_FS_REQ_LIST = 10,	/* folder, start: up to SO_FS_LIST_MOST names from the start-th */
	SO_FS_REQ_READ = 11,	/* folder, offset, name: up to the buffer's size from offset */
	SO_FS_REQ_DELETE = 12,	/* folder, name */
	SO_FS_REQ_SPACE = 13,	/* folder: the free and whole space of its drive, in KB */
	SO_FS_REQ_CHECK = 14,	/* folder, name: the file's CRC-32 (IEEE) and size, read whole; never in a match */
	SO_FS_REQ_HELLO = 15	/* the protocol's version, what is served, SlippWii's version: first on a connection;
				 * answered in a match too (no card) */
};

/* What a Wii serves, in the hello */
#define SO_FS_CAN_CHECK 1	/* SO_FS_REQ_CHECK */
#define SO_FS_CAN_IN_MATCH 2	/* files in a match too (fileserve_in_match), paced */

/* An entry's flags */
#define SO_FS_IN_PROGRESS 1	/* the replay of the game being played: still being written */

#define SO_FS_NAME_MOST 64
#define SO_FS_LIST_MOST 64

/* The card, as the service sees it (so_fileserve_wii.c; a test's own in memory). */
typedef struct SoFileOps {
	/* each file (not folder) in `dir` on the folder's drive; the count, or < 0 */
	int (*list)(int folder, const char *dir, void (*fn)(const char *name, u32 size, void *ctx), void *ctx);
	/* up to `size` bytes from `offset`; the count (0 at the end), or < 0 (-1: no such file) */
	int (*read_at)(int folder, const char *path, u32 offset, u8 *out, u32 size, u32 *file_size);
	/* 0, or < 0 (-1: no such file) */
	int (*remove)(int folder, const char *path);
	/* 1 when the card may be used now (no match, no load) */
	int (*quiet)(void);
	/* the name of the file in `folder` being written now, or NULL */
	const char *(*writing)(int folder);
	/* the drive's free and whole space in KB; 0, or < 0 */
	int (*space)(int folder, u32 *free_kb, u32 *total_kb);
	/* for the hello: the protocol's version, what is served (SO_FS_CAN_*), SlippWii's version */
	u8 protocol;
	u8 can;
	const char *version;
} SoFileOps;

typedef struct SoFsEntry {
	char name[SO_FS_NAME_MOST];
	u32 size;
	u8 flags;	/* SO_FS_IN_PROGRESS */
} SoFsEntry;

/* A request as it comes: the kind, then (big-endian) folder (1 byte), a number (4 bytes: the
 * list's start or the read's offset), the name's length (1 byte) and the name. */
typedef struct SoFsRequest {
	u8 kind;
	u8 folder;
	u32 number;
	char name[SO_FS_NAME_MOST];
} SoFsRequest;

typedef struct SoFsReply {
	u8 kind;	/* the request's */
	u8 status;	/* SO_FS_* */
	u8 folder;
	u32 number;	/* the list's start, the read's offset */
	char name[SO_FS_NAME_MOST];
	/* a list: the entries from `number`, and how many files the folder has in all */
	SoFsEntry *entries;
	u32 entry_count, total;
	/* a read: the bytes (in the caller's buffer) and the whole file's size */
	u32 data_len, file_size;
	/* space: the drive's, in KB; check: the file's CRC-32 (and its size in file_size) */
	u32 free_kb, total_kb, crc;
} SoFsReply;

/* Reads a request from `body` (after the message's header); 0, or < 0 when it is malformed. */
int so_fs_parse(const u8 *body, u32 len, SoFsRequest *req);

/* CRC-32 (IEEE 802.3, as zlib's) of `len` bytes, going on from `crc` (0 to start) */
u32 so_fs_crc32(u32 crc, const u8 *p, u32 len);

/* The mirror's next send: how many bytes (0: not now). In a match, a mirror that is behind (one
 * connecting mid-game is sent the game so far) catches up in small pieces, one every 16 ms: sent
 * 25 KB at a time back to back, it held the game's own sends up to 246 ms (2026-12-02, two
 * launcher restarts mid-match: 25 and 16 stalls). Live (less than 4 KB behind), and outside a
 * match, as before: everything there is, up to `most`. */
#define SO_MIRROR_BEHIND	4096
#define SO_MIRROR_PIECE		2048
#define SO_MIRROR_EVERY_MS	16
u32 so_mirror_piece(int in_match, u32 behind, u32 since_last_ms, u32 most);

/* 1 when `name` may be served from `folder`: a plain name, the folder's extension. */
int so_fs_name_ok(int folder, const char *name);

/* Answers a request. `entries` holds SO_FS_LIST_MOST entries; `data` takes a read's bytes, up to
 * `data_size`. */
void so_fs_handle(const SoFileOps *ops, const SoFsRequest *req, SoFsEntry *entries, u8 *data, u32 data_size,
		  SoFsReply *reply);

/* The whole exchange: a request's body (after its 4 bytes of length) in, the reply out, built in
 * `scratch` (its length, and *out where it starts). The reply, every number big-endian: its length
 * (4 bytes, not counting these 4), the request's kind, the status, the folder, the request's number
 * (4 bytes), the name (1 byte of length, its bytes); then for a list the folder's total (4 bytes),
 * the count here (1 byte) and each entry (1 byte of length, the name, its size in 4 bytes, its
 * flags in 1); for a read the file's size (4 bytes), the bytes here (4 bytes) and those bytes; for
 * space the free and the whole space in KB (4 bytes each); for a check the file's CRC-32 and size (4
 * bytes each); for a hello the protocol, what is served (1 byte each) and SlippWii's version (1 byte of
 * length, its bytes). 0: a malformed request
 * (hang up). `scratch` needs SO_FS_SCRATCH_MOST bytes; a read gives at most SO_FS_READ_MOST. */
#define SO_FS_HEAD_ROOM 96
#define SO_FS_READ_MOST 16384
#define SO_FS_SCRATCH_MOST (SO_FS_HEAD_ROOM + SO_FS_READ_MOST + 8 + SO_FS_LIST_MOST * (u32)sizeof(SoFsEntry))
/* `read_most`: a read's most bytes this time (at most SO_FS_READ_MOST; smaller in a match, to pace it) */
u32 so_fs_serve(const SoFileOps *ops, const u8 *body, u32 len, u8 *scratch, u32 read_most, u8 **out);

/* The folder's path on its drive ("/Slippi", "/slippwii/logs"), or NULL. */
const char *so_fs_folder_dir(int folder);

#endif
