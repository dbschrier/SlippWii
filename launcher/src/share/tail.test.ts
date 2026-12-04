import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { FileAssembler, FileTail } from "./tail";

let dir: string;
beforeEach(async () => {
  dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-share-"));
});
afterEach(async () => {
  await fs.promises.rm(dir, { recursive: true, force: true });
});

describe("FileTail", () => {
  it("hands on what a growing file gains, once, in order", async () => {
    const src = path.join(dir, "game.slp");
    fs.writeFileSync(src, "AAAA");
    const got: [number, string][] = [];
    const tail = new FileTail(src, (o, b) => got.push([o, b.toString()]), 0, 1000, 3);
    await tail.look();
    fs.appendFileSync(src, "BBBBB");
    await tail.look();
    await tail.look(); // nothing new
    expect(got).toEqual([
      [0, "AAA"],
      [3, "A"],
      [4, "BBB"],
      [7, "BB"],
    ]);
    expect(tail.position).toBe(9);
  });

  it("waits for a file not there yet", async () => {
    const got: number[] = [];
    const tail = new FileTail(path.join(dir, "later.slp"), (o) => got.push(o), 0, 1000);
    await tail.look();
    expect(got).toEqual([]);
  });
});

describe("FileAssembler", () => {
  it("writes pieces in order, takes rewrites in place, refuses a gap", async () => {
    const out = new FileAssembler(path.join(dir, "joined.slp"));
    await out.open();
    expect(await out.write(0, Buffer.from("ABC"))).toBe(true);
    expect(await out.write(1, Buffer.from("BCD"))).toBe(true); // overlap: only D
    expect(await out.write(0, Buffer.from("AB"))).toBe(true); // already had: written again, the same
    expect(await out.write(9, Buffer.from("Z"))).toBe(false); // past a gap
    expect(await out.write(4, Buffer.from("EF"))).toBe(true);
    await out.close();
    expect(fs.readFileSync(path.join(dir, "joined.slp"), "utf8")).toBe("ABCDEF");
  });

  it("puts a followed file back together exactly (tail to assembler)", async () => {
    const src = path.join(dir, "src.slp");
    const data = Buffer.from(Array.from({ length: 300000 }, (_, i) => i % 251));
    fs.writeFileSync(src, data.subarray(0, 100000));
    const out = new FileAssembler(path.join(dir, "dst.slp"));
    await out.open();
    const pending: Promise<boolean>[] = [];
    const tail = new FileTail(src, (o, b) => pending.push(out.write(o, b)), 0, 1000, 16384);
    await tail.look();
    fs.appendFileSync(src, data.subarray(100000));
    await tail.look();
    await Promise.all(pending);
    await out.close();
    expect(fs.readFileSync(path.join(dir, "dst.slp")).equals(data)).toBe(true);
  });

  it("carries the header's length, filled in when the game ends, to the copy", async () => {
    // (as the replay writer does: 0 at byte 11 while recording, the length written there at the end)
    const src = path.join(dir, "game.slp");
    const body = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) % 256));
    body.writeUInt32BE(0, 11);
    fs.writeFileSync(src, body.subarray(0, 2000));
    const out = new FileAssembler(path.join(dir, "game-copy.slp"));
    await out.open();
    const pending: Promise<boolean>[] = [];
    const sent: number[] = [];
    const tail = new FileTail(src, (o, b) => (sent.push(o), pending.push(out.write(o, b))), 0, 1000);
    await tail.look();
    fs.appendFileSync(src, body.subarray(2000));
    await tail.look();
    const fd = fs.openSync(src, "r+");
    fs.writeSync(fd, Buffer.from([0, 0, 0x13, 0x88]), 0, 4, 11); // the game ended
    fs.closeSync(fd);
    await tail.look();
    await tail.look(); // (nothing new: not sent twice)
    await Promise.all(pending);
    await out.close();
    expect(sent.filter((o) => o === 11)).toHaveLength(1);
    expect(fs.readFileSync(path.join(dir, "game-copy.slp")).equals(fs.readFileSync(src))).toBe(true);
    expect(fs.readFileSync(path.join(dir, "game-copy.slp")).readUInt32BE(11)).toBe(0x1388);
  });
});
