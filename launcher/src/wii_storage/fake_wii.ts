import net from "net";

import { crc32, IN_PROGRESS, RequestKind, Status, WiiFolder } from "./protocol";

/**
 * A Wii's file service in memory, speaking the protocol byte for byte as SlippWii's kernel does
 * (so_fileserve.c), for tests: busy answers, the replay being written, a connection dropped
 * part-way through a file, a card that fails.
 */
export class FakeWii {
  files: Record<number, Map<string, Buffer>> = { [WiiFolder.REPLAYS]: new Map(), [WiiFolder.LOGS]: new Map() };
  writing: string | null = null;
  busy = 0; // the next N requests are answered busy
  dropAfterBytes: number | null = null; // hang up once this many file bytes have been sent
  readMost = 16384;
  requests: { kind: RequestKind; name: string; num: number }[] = [];
  private sentBytes = 0;
  private server = net.createServer((s) => this.serve(s));
  port = 0;

  async start(): Promise<number> {
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.port = (this.server.address() as net.AddressInfo).port;
    return this.port;
  }

  async stop() {
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private nameOk(folder: number, name: string): boolean {
    const ext = folder === WiiFolder.REPLAYS ? ".slp" : ".txt";
    return (
      /^[A-Za-z0-9_.-]+$/.test(name) &&
      !name.startsWith(".") &&
      name.toLowerCase().endsWith(ext) &&
      name.length > ext.length
    );
  }

  private serve(s: net.Socket) {
    let buf = Buffer.alloc(0);
    s.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32BE(0)) {
        const n = buf.readUInt32BE(0);
        const body = buf.subarray(4, 4 + n);
        buf = buf.subarray(4 + n);
        const reply = this.answer(body);
        if (reply === null) {
          s.destroy();
          return;
        }
        s.write(reply);
      }
    });
    s.on("error", () => undefined);
  }

  private answer(body: Buffer): Buffer | null {
    const kind = body[0] as RequestKind;
    const folder = body[1];
    const num = body.readUInt32BE(2);
    const name = body.subarray(7, 7 + body[6]).toString("ascii");
    this.requests.push({ kind, name, num });
    const head = (status: Status) => {
      const nb = Buffer.from(name, "ascii");
      const h = Buffer.alloc(8 + nb.length);
      h[0] = kind;
      h[1] = status;
      h[2] = folder;
      h.writeUInt32BE(num, 3);
      h[7] = nb.length;
      nb.copy(h, 8);
      return h;
    };
    const frame = (parts: Buffer[]) => {
      const b = Buffer.concat(parts);
      const l = Buffer.alloc(4);
      l.writeUInt32BE(b.length, 0);
      return Buffer.concat([l, b]);
    };
    const files = this.files[folder];
    if (!files || kind < RequestKind.LIST || kind > RequestKind.CHECK) {
      return frame([head(Status.REFUSED)]);
    }
    if (kind !== RequestKind.LIST && kind !== RequestKind.SPACE && !this.nameOk(folder, name)) {
      return frame([head(Status.REFUSED)]);
    }
    if (this.busy > 0) {
      this.busy--;
      return frame([head(Status.BUSY)]);
    }
    switch (kind) {
      case RequestKind.LIST: {
        const all = [...files.entries()].filter(([n]) => this.nameOk(folder, n));
        const here = all.slice(num, num + 64);
        const parts = [head(Status.OK), Buffer.alloc(5)];
        parts[1].writeUInt32BE(all.length, 0);
        parts[1][4] = here.length;
        for (const [n, data] of here) {
          const nb = Buffer.from(n, "ascii");
          const e = Buffer.alloc(6 + nb.length);
          e[0] = nb.length;
          nb.copy(e, 1);
          e.writeUInt32BE(data.length, 1 + nb.length);
          e[5 + nb.length] = folder === WiiFolder.REPLAYS && n === this.writing ? IN_PROGRESS : 0;
          parts.push(e);
        }
        return frame(parts);
      }
      case RequestKind.READ: {
        const data = files.get(name);
        if (!data) {
          return frame([head(Status.NOT_FOUND)]);
        }
        const piece = data.subarray(Math.min(num, data.length), Math.min(num + this.readMost, data.length));
        if (this.dropAfterBytes !== null && this.sentBytes + piece.length > this.dropAfterBytes) {
          this.dropAfterBytes = null;
          return null;
        }
        this.sentBytes += piece.length;
        const f = Buffer.alloc(8);
        f.writeUInt32BE(data.length, 0);
        f.writeUInt32BE(piece.length, 4);
        return frame([head(Status.OK), f, piece]);
      }
      case RequestKind.CHECK: {
        const data = files.get(name);
        if (!data) {
          return frame([head(Status.NOT_FOUND)]);
        }
        const f = Buffer.alloc(8);
        f.writeUInt32BE(crc32(data), 0);
        f.writeUInt32BE(data.length, 4);
        return frame([head(Status.OK), f]);
      }
      case RequestKind.DELETE: {
        if (folder === WiiFolder.REPLAYS && name === this.writing) {
          return frame([head(Status.BUSY)]);
        }
        return frame([head(files.delete(name) ? Status.OK : Status.NOT_FOUND)]);
      }
      default: {
        const f = Buffer.alloc(8);
        f.writeUInt32BE(946976, 0);
        f.writeUInt32BE(1920704, 4);
        return frame([head(Status.OK), f]);
      }
    }
  }
}
