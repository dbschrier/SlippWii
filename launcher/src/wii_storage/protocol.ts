/**
 * The SlippWii file service's protocol (the Wii side: Nintendont/kernel/slippi_online/so_fileserve.h
 * in SlippWii). TCP port 51442; every number big-endian.
 *
 * A request: its length (4 bytes), then the kind, the folder (1 byte each), a number (4 bytes: a
 * list's start or a read's offset), the name's length (1 byte) and the name.
 *
 * A reply: its length (4 bytes, not counting these 4), the request's kind, the status, the folder,
 * the request's number (4 bytes), the name (1 byte of length, its bytes); then for a list the
 * folder's total (4 bytes), the count here (1 byte) and each entry (1 byte of length, the name, its
 * size in 4 bytes, its flags in 1); for a read the file's size (4 bytes), the bytes here (4 bytes)
 * and those bytes; for space the free and the whole space in KB (4 bytes each).
 */

export const FILE_SERVICE_PORT = 51442;

export enum WiiFolder {
  REPLAYS = 0,
  LOGS = 1,
}

export enum RequestKind {
  LIST = 10,
  READ = 11,
  DELETE = 12,
  SPACE = 13,
  CHECK = 14,
}

export enum Status {
  OK = 0,
  BUSY = 1,
  REFUSED = 2,
  NOT_FOUND = 3,
  FAILED = 4,
}

export const IN_PROGRESS = 1;

export type WiiFileEntry = { name: string; size: number; inProgress: boolean };

export type Reply =
  | { kind: RequestKind.LIST; status: Status; total: number; entries: WiiFileEntry[] }
  | { kind: RequestKind.READ; status: Status; offset: number; fileSize: number; data: Buffer }
  | { kind: RequestKind.DELETE; status: Status; name: string }
  | { kind: RequestKind.SPACE; status: Status; freeKb: number; totalKb: number }
  | { kind: RequestKind.CHECK; status: Status; crc: number; size: number };

/** CRC-32 (IEEE, as zlib's and the Wii's so_fs_crc32), going on from `crc` (0 to start) */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[i] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Buffer, crc = 0): number {
  let c = ~crc >>> 0;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return ~c >>> 0;
}

export function encodeRequest(kind: RequestKind, folder: WiiFolder, num = 0, name = ""): Buffer {
  const nameBytes = Buffer.from(name, "ascii");
  if (nameBytes.length > 63) {
    throw new Error(`A file name longer than 63 characters: ${name}`);
  }
  const body = Buffer.alloc(7 + nameBytes.length);
  body[0] = kind;
  body[1] = folder;
  body.writeUInt32BE(num >>> 0, 2);
  body[6] = nameBytes.length;
  nameBytes.copy(body, 7);
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length, 0);
  return Buffer.concat([head, body]);
}

/** A reply's body (after its 4 bytes of length). */
export function decodeReply(body: Buffer): Reply {
  const kind = body[0] as RequestKind;
  const status = body[1] as Status;
  const num = body.readUInt32BE(3);
  const nameLen = body[7];
  const name = body.subarray(8, 8 + nameLen).toString("ascii");
  let at = 8 + nameLen;
  const ok = status === Status.OK;
  switch (kind) {
    case RequestKind.LIST: {
      if (!ok) {
        return { kind, status, total: 0, entries: [] };
      }
      const total = body.readUInt32BE(at);
      const count = body[at + 4];
      at += 5;
      const entries: WiiFileEntry[] = [];
      for (let i = 0; i < count; i++) {
        const nl = body[at];
        const entryName = body.subarray(at + 1, at + 1 + nl).toString("ascii");
        const size = body.readUInt32BE(at + 1 + nl);
        const flags = body[at + 5 + nl];
        entries.push({ name: entryName, size, inProgress: (flags & IN_PROGRESS) !== 0 });
        at += 6 + nl;
      }
      return { kind, status, total, entries };
    }
    case RequestKind.READ: {
      if (!ok) {
        return { kind, status, offset: num, fileSize: 0, data: Buffer.alloc(0) };
      }
      const fileSize = body.readUInt32BE(at);
      const n = body.readUInt32BE(at + 4);
      return { kind, status, offset: num, fileSize, data: Buffer.from(body.subarray(at + 8, at + 8 + n)) };
    }
    case RequestKind.CHECK:
      return ok
        ? { kind, status, crc: body.readUInt32BE(at), size: body.readUInt32BE(at + 4) }
        : { kind, status, crc: 0, size: 0 };
    case RequestKind.SPACE:
      return ok
        ? { kind, status, freeKb: body.readUInt32BE(at), totalKb: body.readUInt32BE(at + 4) }
        : { kind, status, freeKb: 0, totalKb: 0 };
    default:
      return { kind: RequestKind.DELETE, status, name };
  }
}
