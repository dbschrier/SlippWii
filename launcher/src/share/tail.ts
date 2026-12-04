import fs from "fs";

/** Where a .slp keeps its raw data's length: 0 while the game is recorded, set when it ends (the
 * writer goes back and fills it in). Dolphin treats a replay with 0 there as still being played. */
const SLP_LENGTH_AT = 11;
const SLP_LENGTH_SIZE = 4;

/**
 * Follows a file as it grows (the mirror's replay of the game being played), handing on each new
 * piece from `from` on. Reads only what was added since the last look; a short poll, as the file is
 * written by another process a frame at a time. Also the one place written again after the fact,
 * the .slp header's length (SLP_LENGTH_AT): handed on again whenever it changes, so the copy at the
 * other end is finished when the game is.
 */
export class FileTail {
  private offset: number;
  private timer: NodeJS.Timeout | null = null;
  private reading = false;
  private lengthSent: Buffer | null = null;

  constructor(
    readonly path: string,
    private readonly onChunk: (offset: number, bytes: Buffer) => void,
    from = 0,
    private readonly everyMs = 50,
    private readonly mostBytes = 64 * 1024,
  ) {
    this.offset = from;
  }

  start() {
    if (!this.timer) {
      this.timer = setInterval(() => void this.look(), this.everyMs);
      void this.look();
    }
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  get position() {
    return this.offset;
  }

  /** One look: everything added since the last, in pieces of mostBytes at most */
  async look(): Promise<void> {
    if (this.reading) {
      return;
    }
    this.reading = true;
    try {
      const size = (await fs.promises.stat(this.path)).size;
      const headerSent = this.offset >= SLP_LENGTH_AT + SLP_LENGTH_SIZE;
      if (size <= this.offset && !headerSent) {
        return;
      }
      const fh = await fs.promises.open(this.path, "r");
      try {
        // (the header's length, once its first copy went: again when the writer has changed it)
        if (headerSent) {
          const now = Buffer.alloc(SLP_LENGTH_SIZE);
          await fh.read(now, 0, SLP_LENGTH_SIZE, SLP_LENGTH_AT);
          // (unknown, e.g. a follow that began past the header: sent once, which does no harm)
          if (!this.lengthSent || !now.equals(this.lengthSent)) {
            this.lengthSent = now;
            this.onChunk(SLP_LENGTH_AT, now);
          }
        }
        while (this.offset < size) {
          const n = Math.min(this.mostBytes, size - this.offset);
          const buf = Buffer.alloc(n);
          const { bytesRead } = await fh.read(buf, 0, n, this.offset);
          if (!bytesRead) {
            break;
          }
          const at = this.offset;
          this.offset += bytesRead;
          if (at <= SLP_LENGTH_AT && this.offset >= SLP_LENGTH_AT + SLP_LENGTH_SIZE) {
            this.lengthSent = Buffer.from(buf.subarray(SLP_LENGTH_AT - at, SLP_LENGTH_AT - at + SLP_LENGTH_SIZE));
          }
          this.onChunk(at, buf.subarray(0, bytesRead));
        }
      } finally {
        await fh.close();
      }
    } catch {
      // (not there yet, or gone: looked at again next time)
    } finally {
      this.reading = false;
    }
  }
}

/**
 * The receiving side's file: pieces written at their offsets, in order; one already had, or one
 * past a gap, is left out (the sender's next pieces fill in what follows).
 */
export class FileAssembler {
  private written = 0;
  private fh: fs.promises.FileHandle | null = null;

  constructor(readonly path: string) {}

  async open() {
    this.fh = await fs.promises.open(this.path, "w");
  }

  get size() {
    return this.written;
  }

  /** true when the piece was written: one that begins where the file ends, overlaps it, or lies
   * inside it (the header's length, filled in when the game ends) — never one past a gap. Pieces are
   * written one after another in the order they came, however quickly they come. */
  write(offset: number, bytes: Uint8Array): Promise<boolean> {
    const done = this.queue.then(() => this.writeNow(offset, bytes));
    this.queue = done.catch(() => false);
    return done;
  }

  private queue: Promise<unknown> = Promise.resolve();

  private async writeNow(offset: number, bytes: Uint8Array): Promise<boolean> {
    if (!this.fh || offset > this.written) {
      return false;
    }
    await this.fh.write(bytes, 0, bytes.length, offset);
    this.written = Math.max(this.written, offset + bytes.length);
    return true;
  }

  async close() {
    await this.queue;
    await this.fh?.close();
    this.fh = null;
  }
}
