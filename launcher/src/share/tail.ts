import fs from "fs";

/**
 * Follows a file as it grows (the mirror's replay of the game being played), handing on each new
 * piece from `from` on. Reads only what was added since the last look; a short poll, as the file is
 * written by another process a frame at a time.
 */
export class FileTail {
  private offset: number;
  private timer: NodeJS.Timeout | null = null;
  private reading = false;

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
      if (size <= this.offset) {
        return;
      }
      const fh = await fs.promises.open(this.path, "r");
      try {
        while (this.offset < size) {
          const n = Math.min(this.mostBytes, size - this.offset);
          const buf = Buffer.alloc(n);
          const { bytesRead } = await fh.read(buf, 0, n, this.offset);
          if (!bytesRead) {
            break;
          }
          const at = this.offset;
          this.offset += bytesRead;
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

  /** true when the piece was written (it began where the file ends, or overlapped it). Pieces are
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
    const skip = this.written - offset;
    if (skip >= bytes.length) {
      return false;
    }
    const part = bytes.subarray(skip);
    await this.fh.write(part, 0, part.length, this.written);
    this.written += part.length;
    return true;
  }

  async close() {
    await this.queue;
    await this.fh?.close();
    this.fh = null;
  }
}
