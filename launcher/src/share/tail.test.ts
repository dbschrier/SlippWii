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
  it("writes pieces in order, skips repeats, refuses a gap", async () => {
    const out = new FileAssembler(path.join(dir, "joined.slp"));
    await out.open();
    expect(await out.write(0, Buffer.from("ABC"))).toBe(true);
    expect(await out.write(1, Buffer.from("BCD"))).toBe(true); // overlap: only D
    expect(await out.write(0, Buffer.from("AB"))).toBe(false); // already had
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
});
