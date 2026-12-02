/* The Wii's file service (so_fileserve.c): what may be served, and each request's answer, against
 * a card in memory. */
#include "test.h"

#include "so_fileserve.h"

typedef struct FakeFile {
	int folder;
	const char *path;
	const char *data;
	int deleted;
} FakeFile;

static FakeFile files[] = {
	{ SO_FS_FOLDER_REPLAYS, "/Slippi/Game_00224C004B76_20261130T235248.slp", "SLPDATA-ONE", 0 },
	{ SO_FS_FOLDER_REPLAYS, "/Slippi/Game_00224C004B76_20261201T001500.slp", "SLPDATA-TWO-LONGER", 0 },
	{ SO_FS_FOLDER_REPLAYS, "/Slippi/notes.txt", "not a replay", 0 },
	{ SO_FS_FOLDER_LOGS, "/slippwii/logs/desync-1.txt", "a desync's report", 0 },
	{ SO_FS_FOLDER_LOGS, "/slippwii/logs/user.json", "{\"playKey\":\"never\"}", 0 },
};
#define FILES ((int)(sizeof(files) / sizeof(files[0])))

static int card_quiet = 1, card_fails;

static FakeFile *find(int folder, const char *path)
{
	int i;
	for (i = 0; i < FILES; i++)
		if (files[i].folder == folder && !files[i].deleted && !strcmp(files[i].path, path))
			return &files[i];
	return NULL;
}

static int fake_list(int folder, const char *dir, void (*fn)(const char *, u32, void *), void *ctx)
{
	int i, n = 0;
	size_t dl = strlen(dir);
	for (i = 0; i < FILES; i++)
		if (files[i].folder == folder && !files[i].deleted && !strncmp(files[i].path, dir, dl) &&
		    files[i].path[dl] == '/') {
			fn(files[i].path + dl + 1, (u32)strlen(files[i].data), ctx);
			n++;
		}
	return n;
}

static int fake_read(int folder, const char *path, u32 offset, u8 *out, u32 size, u32 *file_size)
{
	FakeFile *f = find(folder, path);
	u32 len, n;
	if (!f)
		return -1;
	if (card_fails)
		return -2;
	len = (u32)strlen(f->data);
	*file_size = len;
	if (offset >= len)
		return 0;
	n = len - offset < size ? len - offset : size;
	memcpy(out, f->data + offset, n);
	return (int)n;
}

static int fake_remove(int folder, const char *path)
{
	FakeFile *f = find(folder, path);
	if (!f)
		return -1;
	f->deleted = 1;
	return 0;
}

static int fake_quiet(void) { return card_quiet; }

static const char *writing_now;
static const char *fake_writing(int folder) { return folder == SO_FS_FOLDER_REPLAYS ? writing_now : NULL; }

static int fake_space(int folder, u32 *free_kb, u32 *total_kb)
{
	if (folder != SO_FS_FOLDER_REPLAYS)
		return -1;
	*free_kb = 1019000;
	*total_kb = 1953000;
	return 0;
}

static const SoFileOps ops = { fake_list, fake_read, fake_remove, fake_quiet, fake_writing, fake_space, 1, SO_FS_CAN_CHECK, "1.9.0" };

static SoFsEntry entries[SO_FS_LIST_MOST];
static u8 data[8];

static void ask(u8 kind, u8 folder, u32 number, const char *name, SoFsReply *reply)
{
	SoFsRequest req;
	memset(&req, 0, sizeof(req));
	req.kind = kind;
	req.folder = folder;
	req.number = number;
	strcpy(req.name, name);
	so_fs_handle(&ops, &req, entries, data, sizeof(data), reply);
}

static void test_fileserve_names(void)
{
	CHECK(so_fs_name_ok(SO_FS_FOLDER_REPLAYS, "Game_00224C004B76_20261130T235248.slp"));
	CHECK(so_fs_name_ok(SO_FS_FOLDER_REPLAYS, "GAME.SLP"));		/* (FAT names in capitals) */
	CHECK(so_fs_name_ok(SO_FS_FOLDER_LOGS, "desync-1.txt"));
	CHECK(!so_fs_name_ok(SO_FS_FOLDER_LOGS, "user.json"));		/* never the login */
	CHECK(!so_fs_name_ok(SO_FS_FOLDER_REPLAYS, "../slippwii/user.json"));
	CHECK(!so_fs_name_ok(SO_FS_FOLDER_REPLAYS, "a/b.slp"));
	CHECK(!so_fs_name_ok(SO_FS_FOLDER_REPLAYS, "..slp"));
	CHECK(!so_fs_name_ok(SO_FS_FOLDER_REPLAYS, ".slp"));
	CHECK(!so_fs_name_ok(SO_FS_FOLDER_REPLAYS, "game.txt"));		/* each folder its own kind */
	CHECK(!so_fs_name_ok(SO_FS_FOLDER_LOGS, "game.slp"));
	CHECK(!so_fs_name_ok(SO_FS_FOLDER_REPLAYS, "game slp.slp"));
	CHECK(!so_fs_name_ok(2, "game.slp"));				/* no third folder */
	CHECK(!so_fs_name_ok(SO_FS_FOLDER_REPLAYS, ""));
}

static void test_fileserve_parse(void)
{
	static const u8 body[] = { SO_FS_REQ_READ, SO_FS_FOLDER_REPLAYS, 0x00, 0x01, 0x02, 0x03, 5, 'a', '.', 's', 'l', 'p' };
	SoFsRequest req;
	CHECK_INT(so_fs_parse(body, sizeof(body), &req), 0);
	CHECK_INT(req.kind, SO_FS_REQ_READ);
	CHECK_INT(req.folder, SO_FS_FOLDER_REPLAYS);
	CHECK_INT(req.number, 0x010203);
	CHECK_STR(req.name, "a.slp");
	/* a name longer than the message, or than a name may be: refused, not read past */
	CHECK(so_fs_parse(body, sizeof(body) - 1, &req) < 0);
	{
		u8 lng[7 + 70];
		memset(lng, 'a', sizeof(lng));
		lng[6] = 70;
		CHECK(so_fs_parse(lng, sizeof(lng), &req) < 0);
	}
	CHECK(so_fs_parse(body, 3, &req) < 0);
}

static void test_fileserve_requests(void)
{
	SoFsReply r;
	int i;
	for (i = 0; i < FILES; i++)
		files[i].deleted = 0;
	card_quiet = 1;
	card_fails = 0;

	/* a list: the replays only (not notes.txt), with their sizes */
	ask(SO_FS_REQ_LIST, SO_FS_FOLDER_REPLAYS, 0, "", &r);
	CHECK_INT(r.status, SO_FS_OK);
	CHECK_INT(r.total, 2);
	CHECK_INT(r.entry_count, 2);
	CHECK_STR(r.entries[1].name, "Game_00224C004B76_20261201T001500.slp");
	CHECK_INT(r.entries[1].size, 18);
	/* from the second: one */
	ask(SO_FS_REQ_LIST, SO_FS_FOLDER_REPLAYS, 1, "", &r);
	CHECK_INT(r.entry_count, 1);
	CHECK_INT(r.total, 2);
	/* the logs: the report, never user.json */
	ask(SO_FS_REQ_LIST, SO_FS_FOLDER_LOGS, 0, "", &r);
	CHECK_INT(r.total, 1);
	CHECK_STR(r.entries[0].name, "desync-1.txt");

	/* a read, a piece at a time (8 bytes here), to its end */
	ask(SO_FS_REQ_READ, SO_FS_FOLDER_REPLAYS, 0, "Game_00224C004B76_20261201T001500.slp", &r);
	CHECK_INT(r.status, SO_FS_OK);
	CHECK_INT(r.data_len, 8);
	CHECK_INT(r.file_size, 18);
	CHECK(!memcmp(data, "SLPDATA-", 8));
	ask(SO_FS_REQ_READ, SO_FS_FOLDER_REPLAYS, 16, "Game_00224C004B76_20261201T001500.slp", &r);
	CHECK_INT(r.data_len, 2);
	CHECK_INT(r.number, 16);
	ask(SO_FS_REQ_READ, SO_FS_FOLDER_REPLAYS, 18, "Game_00224C004B76_20261201T001500.slp", &r);
	CHECK_INT(r.status, SO_FS_OK);
	CHECK_INT(r.data_len, 0);

	/* refused: the login, a path, a third folder, an unknown kind */
	ask(SO_FS_REQ_READ, SO_FS_FOLDER_LOGS, 0, "user.json", &r);
	CHECK_INT(r.status, SO_FS_REFUSED);
	ask(SO_FS_REQ_DELETE, SO_FS_FOLDER_LOGS, 0, "user.json", &r);
	CHECK_INT(r.status, SO_FS_REFUSED);
	CHECK(find(SO_FS_FOLDER_LOGS, "/slippwii/logs/user.json") != NULL);
	ask(SO_FS_REQ_READ, SO_FS_FOLDER_REPLAYS, 0, "../slippwii/user.json", &r);
	CHECK_INT(r.status, SO_FS_REFUSED);
	ask(SO_FS_REQ_LIST, 5, 0, "", &r);
	CHECK_INT(r.status, SO_FS_REFUSED);
	ask(99, SO_FS_FOLDER_REPLAYS, 0, "a.slp", &r);
	CHECK_INT(r.status, SO_FS_REFUSED);

	/* not there; the card failing */
	ask(SO_FS_REQ_READ, SO_FS_FOLDER_REPLAYS, 0, "Game_missing.slp", &r);
	CHECK_INT(r.status, SO_FS_NOT_FOUND);
	card_fails = 1;
	ask(SO_FS_REQ_READ, SO_FS_FOLDER_REPLAYS, 0, "Game_00224C004B76_20261130T235248.slp", &r);
	CHECK_INT(r.status, SO_FS_FAILED);
	card_fails = 0;

	/* in a match: busy, and nothing deleted */
	card_quiet = 0;
	ask(SO_FS_REQ_DELETE, SO_FS_FOLDER_REPLAYS, 0, "Game_00224C004B76_20261130T235248.slp", &r);
	CHECK_INT(r.status, SO_FS_BUSY);
	CHECK(find(SO_FS_FOLDER_REPLAYS, "/Slippi/Game_00224C004B76_20261130T235248.slp") != NULL);
	ask(SO_FS_REQ_LIST, SO_FS_FOLDER_REPLAYS, 0, "", &r);
	CHECK_INT(r.status, SO_FS_BUSY);
	/* a refused name is refused in a match too (not "busy": asking again won't help) */
	ask(SO_FS_REQ_READ, SO_FS_FOLDER_LOGS, 0, "user.json", &r);
	CHECK_INT(r.status, SO_FS_REFUSED);
	card_quiet = 1;

	/* a delete, then it is gone from the list */
	ask(SO_FS_REQ_DELETE, SO_FS_FOLDER_REPLAYS, 0, "Game_00224C004B76_20261130T235248.slp", &r);
	CHECK_INT(r.status, SO_FS_OK);
	ask(SO_FS_REQ_LIST, SO_FS_FOLDER_REPLAYS, 0, "", &r);
	CHECK_INT(r.total, 1);
	ask(SO_FS_REQ_DELETE, SO_FS_FOLDER_REPLAYS, 0, "Game_00224C004B76_20261130T235248.slp", &r);
	CHECK_INT(r.status, SO_FS_NOT_FOUND);
}

static u32 be32(const u8 *p) { return ((u32)p[0] << 24) | ((u32)p[1] << 16) | ((u32)p[2] << 8) | p[3]; }

/* the bytes on the wire: what the SlippWii Launcher reads (launcher: wii_files.ts) */
static void test_fileserve_wire(void)
{
	static u8 scratch[SO_FS_SCRATCH_MOST];
	u8 *out;
	u32 n, len;
	int i;
	static const char name[] = "Game_00224C004B76_20261201T001500.slp";
	u8 body[7 + sizeof(name)];
	for (i = 0; i < FILES; i++)
		files[i].deleted = 0;
	card_quiet = 1;

	/* a read from offset 8 */
	body[0] = SO_FS_REQ_READ;
	body[1] = SO_FS_FOLDER_REPLAYS;
	body[2] = body[3] = body[4] = 0;
	body[5] = 8;
	body[6] = (u8)(sizeof(name) - 1);
	memcpy(body + 7, name, sizeof(name) - 1);
	n = so_fs_serve(&ops, body, 7 + sizeof(name) - 1, scratch, SO_FS_READ_MOST, &out);
	len = be32(out);
	CHECK_INT(len, n - 4);
	CHECK_INT(out[4], SO_FS_REQ_READ);
	CHECK_INT(out[5], SO_FS_OK);
	CHECK_INT(out[6], SO_FS_FOLDER_REPLAYS);
	CHECK_INT(be32(out + 7), 8);
	CHECK_INT(out[11], sizeof(name) - 1);
	CHECK(!memcmp(out + 12, name, sizeof(name) - 1));
	{
		const u8 *p = out + 12 + sizeof(name) - 1;
		CHECK_INT(be32(p), 18);		/* the file's size */
		CHECK_INT(be32(p + 4), 10);	/* the bytes here: 18 - 8 */
		CHECK(!memcmp(p + 8, "TWO-LONGER", 10));	/* ("SLPDATA-" skipped) */
		CHECK_INT((u32)(p + 8 + 10 - out), n);
	}

	/* a list of the logs: one entry */
	body[0] = SO_FS_REQ_LIST;
	body[1] = SO_FS_FOLDER_LOGS;
	body[5] = 0;
	body[6] = 0;
	n = so_fs_serve(&ops, body, 7, scratch, SO_FS_READ_MOST, &out);
	CHECK_INT(be32(out), n - 4);
	CHECK_INT(out[5], SO_FS_OK);
	CHECK_INT(out[11], 0);			/* no name */
	CHECK_INT(be32(out + 12), 1);		/* the total */
	CHECK_INT(out[16], 1);			/* here */
	CHECK_INT(out[17], 12);
	CHECK(!memcmp(out + 18, "desync-1.txt", 12));
	CHECK_INT(be32(out + 30), 17);
	CHECK_INT(out[34], 0);			/* its flags */
	CHECK_INT(n, 35);

	/* the space of the replays' drive */
	body[0] = SO_FS_REQ_SPACE;
	body[1] = SO_FS_FOLDER_REPLAYS;
	body[6] = 0;
	n = so_fs_serve(&ops, body, 7, scratch, SO_FS_READ_MOST, &out);
	CHECK_INT(out[5], SO_FS_OK);
	CHECK_INT(be32(out + 12), 1019000);
	CHECK_INT(be32(out + 16), 1953000);
	CHECK_INT(n, 20);
	body[1] = SO_FS_FOLDER_LOGS;
	n = so_fs_serve(&ops, body, 7, scratch, SO_FS_READ_MOST, &out);
	CHECK_INT(out[5], SO_FS_FAILED);

	/* refused: the head alone */
	body[0] = SO_FS_REQ_READ;
	body[6] = 9;
	memcpy(body + 7, "user.json", 9);
	n = so_fs_serve(&ops, body, 16, scratch, SO_FS_READ_MOST, &out);
	CHECK_INT(out[5], SO_FS_REFUSED);
	CHECK_INT(be32(out), n - 4);
	CHECK_INT(n, 12 + 9);

	/* a smaller piece when asked (the pace in a match): 4 bytes from offset 8 */
	body[0] = SO_FS_REQ_READ;
	body[1] = SO_FS_FOLDER_REPLAYS;
	body[5] = 8;
	body[6] = (u8)(sizeof(name) - 1);
	memcpy(body + 7, name, sizeof(name) - 1);
	n = so_fs_serve(&ops, body, 7 + sizeof(name) - 1, scratch, 4, &out);
	CHECK_INT(be32(out + 12 + sizeof(name) - 1 + 4), 4);
	CHECK_INT(n, 12 + sizeof(name) - 1 + 8 + 4);

	/* the hello: protocol 1, it can check, SlippWii 1.9.0; in a match too */
	body[0] = SO_FS_REQ_HELLO;
	body[1] = 0;
	body[2] = body[3] = body[4] = body[5] = 0;
	body[6] = 0;
	card_quiet = 0;
	n = so_fs_serve(&ops, body, 7, scratch, SO_FS_READ_MOST, &out);
	card_quiet = 1;
	CHECK_INT(out[5], SO_FS_OK);
	CHECK_INT(out[12], 1);
	CHECK_INT(out[13], SO_FS_CAN_CHECK);
	CHECK_INT(out[14], 5);
	CHECK(!memcmp(out + 15, "1.9.0", 5));
	CHECK_INT(n, 20);

	/* malformed: 0, hang up */
	CHECK_INT(so_fs_serve(&ops, body, 3, scratch, SO_FS_READ_MOST, &out), 0);
}

/* the replay of the game being played: marked, read as far as it is, never deleted */
static void test_fileserve_in_progress(void)
{
	SoFsReply r;
	int i;
	for (i = 0; i < FILES; i++)
		files[i].deleted = 0;
	card_quiet = 1;
	writing_now = "Game_00224C004B76_20261201T001500.slp";
	ask(SO_FS_REQ_LIST, SO_FS_FOLDER_REPLAYS, 0, "", &r);
	CHECK_INT(r.entries[0].flags, 0);
	CHECK_INT(r.entries[1].flags, SO_FS_IN_PROGRESS);
	ask(SO_FS_REQ_READ, SO_FS_FOLDER_REPLAYS, 0, writing_now, &r);
	CHECK_INT(r.status, SO_FS_OK);
	ask(SO_FS_REQ_DELETE, SO_FS_FOLDER_REPLAYS, 0, writing_now, &r);
	CHECK_INT(r.status, SO_FS_BUSY);
	CHECK(find(SO_FS_FOLDER_REPLAYS, "/Slippi/Game_00224C004B76_20261201T001500.slp") != NULL);
	writing_now = NULL;
	ask(SO_FS_REQ_DELETE, SO_FS_FOLDER_REPLAYS, 0, "Game_00224C004B76_20261201T001500.slp", &r);
	CHECK_INT(r.status, SO_FS_OK);
}

/* the check: the CRC-32 of the whole file, as zlib's ("123456789" is 0xCBF43926), read in pieces */
static void test_fileserve_check(void)
{
	SoFsReply r;
	int i;
	for (i = 0; i < FILES; i++)
		files[i].deleted = 0;
	card_quiet = 1;
	CHECK_INT(so_fs_crc32(0, (const u8 *)"123456789", 9), 0xCBF43926u);
	CHECK_INT(so_fs_crc32(so_fs_crc32(0, (const u8 *)"1234", 4), (const u8 *)"56789", 5), 0xCBF43926u);
	ask(SO_FS_REQ_CHECK, SO_FS_FOLDER_REPLAYS, 0, "Game_00224C004B76_20261201T001500.slp", &r);
	CHECK_INT(r.status, SO_FS_OK);
	CHECK_INT(r.file_size, 18);
	CHECK_INT(r.crc, so_fs_crc32(0, (const u8 *)"SLPDATA-TWO-LONGER", 18));	/* (read 8 bytes at a time) */
	ask(SO_FS_REQ_CHECK, SO_FS_FOLDER_LOGS, 0, "user.json", &r);
	CHECK_INT(r.status, SO_FS_REFUSED);
	card_quiet = 0;
	ask(SO_FS_REQ_CHECK, SO_FS_FOLDER_REPLAYS, 0, "Game_00224C004B76_20261201T001500.slp", &r);
	CHECK_INT(r.status, SO_FS_BUSY);
	card_quiet = 1;
}

static void test_mirror_pacing(void)
{
	/* outside a match, and live in one: everything there is, at once */
	CHECK(so_mirror_piece(0, 900000, 0, 25000) == 25000);
	CHECK(so_mirror_piece(1, 784, 0, 25000) == 25000);
	CHECK(so_mirror_piece(1, SO_MIRROR_BEHIND, 0, 25000) == 25000);
	/* catching up in a match: small pieces, paced */
	CHECK(so_mirror_piece(1, 1500000, 3, 25000) == 0);
	CHECK(so_mirror_piece(1, 1500000, 16, 25000) == SO_MIRROR_PIECE);
	CHECK(so_mirror_piece(1, 1500000, 400, 1000) == 1000);
	/* 2 minutes of a game (about 1.5 MB) caught up in under 15 s */
	CHECK(1500000 / SO_MIRROR_PIECE * SO_MIRROR_EVERY_MS < 15000);
}

void test_fileserve(void)
{
	test_mirror_pacing();
	test_fileserve_check();
	test_fileserve_in_progress();
	test_fileserve_wire();
	test_fileserve_names();
	test_fileserve_parse();
	test_fileserve_requests();
}
