import net from "net";

import type { Reply, WiiFileEntry, WiiFolder } from "./protocol";
import { decodeReply, encodeRequest, FILE_SERVICE_PORT, RequestKind, Status } from "./protocol";

export class WiiFileError extends Error {
  constructor(message: string, readonly status?: Status) {
    super(message);
  }
}

const STATUS_TEXT: Record<number, string> = {
  [Status.REFUSED]: "refused by the Wii",
  [Status.NOT_FOUND]: "not on the Wii",
  [Status.FAILED]: "the Wii's card failed",
};

export type WiiFileClientOptions = {
  port?: number;
  /** a request answered "busy" (a match, if the Wii pauses transfers in one) is asked again after this */
  busyRetryMs?: number;
  /** how long to keep asking a busy Wii before giving up */
  busyGiveUpMs?: number;
  timeoutMs?: number;
};

/**
 * One connection to a Wii's file service. Several requests may be in flight at once (the Wii
 * answers them in order, so a download need not wait a round trip per piece); a "busy" answer is
 * asked again until the Wii allows it (or busyGiveUpMs passes).
 */
export class WiiFileClient {
  private socket: net.Socket | null = null;
  private buffered = Buffer.alloc(0);
  /** replies come in the order the requests went: one waiter per request in flight */
  private waiting: { resolve: (b: Buffer) => void; reject: (e: Error) => void }[] = [];
  private readonly opts: Required<WiiFileClientOptions>;

  constructor(readonly ip: string, options: WiiFileClientOptions = {}) {
    this.opts = {
      port: FILE_SERVICE_PORT,
      busyRetryMs: 500,
      busyGiveUpMs: 15 * 60 * 1000,
      timeoutMs: 10000,
      ...options,
    };
  }

  async connect(): Promise<void> {
    if (this.socket) {
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const s = net.createConnection({ host: this.ip, port: this.opts.port });
      s.setNoDelay(true);
      // (no time limit while nothing is asked: an idle connection is fine; see exchange)
      s.setTimeout(0);
      s.once("connect", () => {
        this.socket = s;
        resolve();
      });
      s.on("data", (d) => this.onData(d));
      s.on("timeout", () =>
        s.destroy(
          new Error(
            "The Wii did not answer: it serves one computer at a time, and another may be using it. Trying again shortly.",
          ),
        ),
      );
      s.on("error", (err: NodeJS.ErrnoException) => {
        // (the Wii answers, but nothing listens on the file service's port: a SlippWii before it)
        const e =
          err.code === "ECONNREFUSED"
            ? new WiiFileError(
                "This Wii's SlippWii has no file service: update SlippWii on the Wii to see its files here. (Mirroring still works.)",
              )
            : err;
        reject(e);
        this.fail(e);
      });
      s.on("close", () => this.fail(new Error("The Wii hung up")));
    });
  }

  close() {
    this.socket?.destroy();
    this.socket = null;
  }

  get connected() {
    return this.socket !== null;
  }

  async list(folder: WiiFolder): Promise<WiiFileEntry[]> {
    const out: WiiFileEntry[] = [];
    for (;;) {
      const r = await this.ask(RequestKind.LIST, folder, out.length);
      if (r.kind !== RequestKind.LIST) {
        throw new WiiFileError("A reply of the wrong kind");
      }
      out.push(...r.entries);
      if (r.entries.length === 0 || out.length >= r.total) {
        return out;
      }
    }
  }

  async readAt(folder: WiiFolder, name: string, offset: number): Promise<{ fileSize: number; data: Buffer }> {
    const r = await this.ask(RequestKind.READ, folder, offset, name);
    if (r.kind !== RequestKind.READ) {
      throw new WiiFileError("A reply of the wrong kind");
    }
    return { fileSize: r.fileSize, data: r.data };
  }

  async delete(folder: WiiFolder, name: string): Promise<void> {
    await this.ask(RequestKind.DELETE, folder, 0, name);
  }

  /** the Wii's CRC-32 and size of a whole file (the Wii reads it: not in a match) */
  async check(folder: WiiFolder, name: string): Promise<{ crc: number; size: number }> {
    const r = await this.ask(RequestKind.CHECK, folder, 0, name);
    if (r.kind !== RequestKind.CHECK) {
      throw new WiiFileError("A reply of the wrong kind");
    }
    return { crc: r.crc, size: r.size };
  }

  async space(folder: WiiFolder): Promise<{ freeBytes: number; totalBytes: number }> {
    const r = await this.ask(RequestKind.SPACE, folder);
    if (r.kind !== RequestKind.SPACE) {
      throw new WiiFileError("A reply of the wrong kind");
    }
    return { freeBytes: r.freeKb * 1024, totalBytes: r.totalKb * 1024 };
  }

  private ask(kind: RequestKind, folder: WiiFolder, num = 0, name = ""): Promise<Reply> {
    const run = async (): Promise<Reply> => {
      const started = Date.now();
      for (;;) {
        const body = await this.exchange(encodeRequest(kind, folder, num, name));
        const reply = decodeReply(body);
        if (reply.status === Status.OK) {
          return reply;
        }
        if (reply.status !== Status.BUSY) {
          throw new WiiFileError(`${name || "request"}: ${STATUS_TEXT[reply.status] ?? reply.status}`, reply.status);
        }
        if (Date.now() - started > this.opts.busyGiveUpMs) {
          throw new WiiFileError(`${name || "request"}: the Wii stayed busy`, Status.BUSY);
        }
        await new Promise((resolve) => setTimeout(resolve, this.opts.busyRetryMs));
      }
    };
    return run();
  }

  private exchange(request: Buffer): Promise<Buffer> {
    if (!this.socket) {
      return Promise.reject(new Error("Not connected to the Wii"));
    }
    return new Promise<Buffer>((resolve, reject) => {
      this.waiting.push({ resolve, reject });
      this.socket!.setTimeout(this.opts.timeoutMs);
      this.socket!.write(request);
    });
  }

  private onData(d: Buffer) {
    this.buffered = Buffer.concat([this.buffered, d]);
    this.drain();
  }

  private drain() {
    while (this.waiting.length && this.buffered.length >= 4) {
      const n = this.buffered.readUInt32BE(0);
      if (this.buffered.length < 4 + n) {
        return;
      }
      const body = Buffer.from(this.buffered.subarray(4, 4 + n));
      this.buffered = this.buffered.subarray(4 + n);
      this.waiting.shift()!.resolve(body);
      if (!this.waiting.length) {
        this.socket?.setTimeout(0);
      }
    }
  }

  private fail(err: Error) {
    this.socket = null;
    const all = this.waiting;
    this.waiting = [];
    all.forEach((w) => w.reject(err));
  }
}
