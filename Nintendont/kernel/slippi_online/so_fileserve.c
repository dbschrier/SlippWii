/* SlippWii: the Wii's replays and problem reports over the network (so_fileserve.h). What may be
 * served and how a request is answered; the card itself is behind SoFileOps. */
#if defined(__arm__)
/* (in Thumb: the kernel's code region is nearly full) */
#pragma GCC target("thumb")
#endif

#include "so_fileserve.h"

#include <string.h>

static const char *const dirs[SO_FS_FOLDERS] = { "/Slippi", "/slippwii/logs" };
static const char *const exts[SO_FS_FOLDERS] = { ".slp", ".txt" };

const char *so_fs_folder_dir(int folder)
{
	return folder >= 0 && folder < SO_FS_FOLDERS ? dirs[folder] : NULL;
}

int so_fs_name_ok(int folder, const char *name)
{
	u32 n, i, ext;
	if (folder < 0 || folder >= SO_FS_FOLDERS || !name)
		return 0;
	n = (u32)strlen(name);
	ext = (u32)strlen(exts[folder]);
	if (n <= ext || n >= SO_FS_NAME_MOST || name[0] == '.')
		return 0;
	for (i = 0; i < n; i++) {
		char c = name[i];
		if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' ||
		      c == '-' || c == '.'))
			return 0;
	}
	/* (the extension in any case: FAT names) */
	for (i = 0; i < ext; i++) {
		char a = name[n - ext + i], b = exts[folder][i];
		if (a >= 'A' && a <= 'Z')
			a = (char)(a - 'A' + 'a');
		if (a != b)
			return 0;
	}
	return 1;
}

int so_fs_parse(const u8 *body, u32 len, SoFsRequest *req)
{
	u32 name_len;
	memset(req, 0, sizeof(*req));
	if (len < 7)
		return -1;
	req->kind = body[0];
	req->folder = body[1];
	req->number = ((u32)body[2] << 24) | ((u32)body[3] << 16) | ((u32)body[4] << 8) | body[5];
	name_len = body[6];
	if (name_len >= SO_FS_NAME_MOST || 7 + name_len > len)
		return -1;
	memcpy(req->name, body + 7, name_len);
	req->name[name_len] = 0;
	return 0;
}

typedef struct ListCtx {
	SoFsEntry *entries;
	u32 start, seen, count;
	int folder;
	const char *writing;
} ListCtx;

static void list_one(const char *name, u32 size, void *arg)
{
	ListCtx *c = (ListCtx *)arg;
	if (!so_fs_name_ok(c->folder, name))
		return;
	if (c->seen >= c->start && c->count < SO_FS_LIST_MOST) {
		strncpy(c->entries[c->count].name, name, SO_FS_NAME_MOST - 1);
		c->entries[c->count].name[SO_FS_NAME_MOST - 1] = 0;
		c->entries[c->count].size = size;
		c->entries[c->count].flags = c->writing && !strcmp(c->writing, name) ? SO_FS_IN_PROGRESS : 0;
		c->count++;
	}
	c->seen++;
}

void so_fs_handle(const SoFileOps *ops, const SoFsRequest *req, SoFsEntry *entries, u8 *data, u32 data_size,
		  SoFsReply *reply)
{
	char path[96];
	const char *dir = so_fs_folder_dir(req->folder);
	memset(reply, 0, sizeof(*reply));
	reply->kind = req->kind;
	reply->folder = req->folder;
	reply->number = req->number;
	memcpy(reply->name, req->name, sizeof(reply->name));

	if (req->kind == SO_FS_REQ_HELLO) {
		reply->status = SO_FS_OK;	/* (no card, no folder: in a match too) */
		return;
	}
	if (!dir || req->kind < SO_FS_REQ_LIST || req->kind > SO_FS_REQ_CHECK) {
		reply->status = SO_FS_REFUSED;
		return;
	}
	if (req->kind != SO_FS_REQ_LIST && req->kind != SO_FS_REQ_SPACE && !so_fs_name_ok(req->folder, req->name)) {
		reply->status = SO_FS_REFUSED;
		return;
	}
	if (ops->quiet && !ops->quiet()) {
		reply->status = SO_FS_BUSY;
		return;
	}

	if (req->kind == SO_FS_REQ_LIST) {
		ListCtx c;
		c.entries = entries;
		c.start = req->number;
		c.seen = c.count = 0;
		c.folder = req->folder;
		c.writing = ops->writing ? ops->writing(req->folder) : NULL;
		if (ops->list(req->folder, dir, list_one, &c) < 0) {
			/* (no folder yet: nothing written there, an empty list) */
			reply->status = SO_FS_OK;
			return;
		}
		reply->entries = entries;
		reply->entry_count = c.count;
		reply->total = c.seen;
		reply->status = SO_FS_OK;
		return;
	}

	if (req->kind == SO_FS_REQ_SPACE) {
		reply->status = ops->space && ops->space(req->folder, &reply->free_kb, &reply->total_kb) == 0 ? SO_FS_OK
													     : SO_FS_FAILED;
		return;
	}
	{
		/* (the kernel's string.h has no strcat) */
		u32 dl = (u32)strlen(dir), nl = (u32)strlen(req->name);
		memcpy(path, dir, dl);
		path[dl] = '/';
		memcpy(path + dl + 1, req->name, nl + 1);
	}
	if (req->kind == SO_FS_REQ_CHECK) {
		/* (the whole file, a buffer at a time: only when the card may be used, as every request) */
		u32 off = 0, crc = 0;
		for (;;) {
			int got = ops->read_at(req->folder, path, off, data, data_size, &reply->file_size);
			if (got < 0) {
				reply->status = got == -1 ? SO_FS_NOT_FOUND : SO_FS_FAILED;
				return;
			}
			if (!got)
				break;
			crc = so_fs_crc32(crc, data, (u32)got);
			off += (u32)got;
		}
		reply->crc = crc;
		reply->status = off == reply->file_size ? SO_FS_OK : SO_FS_FAILED;
		return;
	}
	if (req->kind == SO_FS_REQ_READ) {
		int got = ops->read_at(req->folder, path, req->number, data, data_size, &reply->file_size);
		if (got < 0) {
			reply->status = got == -1 ? SO_FS_NOT_FOUND : SO_FS_FAILED;
			return;
		}
		reply->data_len = (u32)got;
		reply->status = SO_FS_OK;
		return;
	}
	{
		const char *w = ops->writing ? ops->writing(req->folder) : NULL;
		int res;
		if (w && !strcmp(w, req->name)) {
			/* (the game being played: deleted after it, if still wanted) */
			reply->status = SO_FS_BUSY;
			return;
		}
		res = ops->remove(req->folder, path);
		reply->status = res == 0 ? SO_FS_OK : res == -1 ? SO_FS_NOT_FOUND : SO_FS_FAILED;
	}
}

static u32 put32(u8 *p, u32 v)
{
	p[0] = (u8)(v >> 24);
	p[1] = (u8)(v >> 16);
	p[2] = (u8)(v >> 8);
	p[3] = (u8)v;
	return 4;
}

u32 so_fs_serve(const SoFileOps *ops, const u8 *body, u32 len, u8 *scratch, u32 read_most, u8 **out)
{
	SoFsRequest req;
	SoFsReply r;
	/* (the entries word-aligned, whatever the scratch's own alignment) */
	SoFsEntry *entries = (SoFsEntry *)(((unsigned long)(scratch + SO_FS_HEAD_ROOM + SO_FS_READ_MOST) + 7) & ~7UL);
	u8 *data = scratch + SO_FS_HEAD_ROOM;	/* a read's bytes, and a list's encoding */
	u8 head[SO_FS_HEAD_ROOM];
	u32 n = 4, m = 0, nl, i;
	if (so_fs_parse(body, len, &req) < 0)
		return 0;
	so_fs_handle(ops, &req, entries, data, read_most && read_most < SO_FS_READ_MOST ? read_most : SO_FS_READ_MOST, &r);
	head[n++] = r.kind;
	head[n++] = r.status;
	head[n++] = r.folder;
	n += put32(head + n, r.number);
	nl = (u32)strlen(r.name);
	head[n++] = (u8)nl;
	memcpy(head + n, r.name, nl);
	n += nl;
	if (r.status == SO_FS_OK && r.kind == SO_FS_REQ_READ) {
		n += put32(head + n, r.file_size);
		n += put32(head + n, r.data_len);
		m = r.data_len;
	} else if (r.status == SO_FS_OK && r.kind == SO_FS_REQ_LIST) {
		n += put32(head + n, r.total);
		head[n++] = (u8)r.entry_count;
		for (i = 0; i < r.entry_count; i++) {
			u32 el = (u32)strlen(entries[i].name);
			data[m++] = (u8)el;
			memcpy(data + m, entries[i].name, el);
			m += el;
			m += put32(data + m, entries[i].size);
			data[m++] = entries[i].flags;
		}
	} else if (r.status == SO_FS_OK && r.kind == SO_FS_REQ_HELLO) {
		u32 vl = ops->version ? (u32)strlen(ops->version) : 0;
		if (vl > 31)
			vl = 31;
		head[n++] = ops->protocol;
		head[n++] = ops->can;
		head[n++] = (u8)vl;
		memcpy(head + n, ops->version, vl);
		n += vl;
	} else if (r.status == SO_FS_OK && r.kind == SO_FS_REQ_CHECK) {
		n += put32(head + n, r.crc);
		n += put32(head + n, r.file_size);
	} else if (r.status == SO_FS_OK && r.kind == SO_FS_REQ_SPACE) {
		n += put32(head + n, r.free_kb);
		n += put32(head + n, r.total_kb);
	}
	put32(head, n - 4 + m);
	*out = data - n;
	memcpy(*out, head, n);
	return n + m;
}

u32 so_fs_crc32(u32 crc, const u8 *p, u32 len)
{
	/* (bitwise: no 1 KB table in the kernel's tight memory; a 3 MB replay in a fraction of a second) */
	u32 i;
	int k;
	crc = ~crc;
	for (i = 0; i < len; i++) {
		crc ^= p[i];
		for (k = 0; k < 8; k++)
			crc = (crc >> 1) ^ (0xEDB88320u & (0u - (crc & 1)));
	}
	return ~crc;
}

u32 so_mirror_piece(int in_match, u32 behind, u32 since_last_ms, u32 most)
{
	if (!in_match || behind <= SO_MIRROR_BEHIND)
		return most;
	if (since_last_ms < SO_MIRROR_EVERY_MS)
		return 0;
	return most < SO_MIRROR_PIECE ? most : SO_MIRROR_PIECE;
}
