import { describe, expect, it } from "vitest";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { makeIco, makeIcns, ICNS_TYPES } = require("../scripts/icon_containers");

// Not real PNGs: the containers only copy the bytes, so any bytes show where they land
const fakePng = (n: number, fill: number) => Buffer.alloc(n, fill);

describe("makeIco", () => {
  it("writes the header, one entry per image and the images in order", () => {
    const a = fakePng(10, 1);
    const b = fakePng(20, 2);
    const ico: Buffer = makeIco([
      { size: 16, png: a },
      { size: 256, png: b },
    ]);
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1); // an icon
    expect(ico.readUInt16LE(4)).toBe(2); // two images
    // entry 1: 16 px, its bytes after the 6 + 2 * 16 bytes of header
    expect(ico.readUInt8(6)).toBe(16);
    expect(ico.readUInt32LE(6 + 8)).toBe(10);
    expect(ico.readUInt32LE(6 + 12)).toBe(38);
    // entry 2: 256 px is written as 0, its bytes right after the first image's
    expect(ico.readUInt8(22)).toBe(0);
    expect(ico.readUInt32LE(22 + 12)).toBe(48);
    expect(ico.subarray(38, 48).equals(a)).toBe(true);
    expect(ico.subarray(48, 68).equals(b)).toBe(true);
    expect(ico.length).toBe(68);
  });
});

describe("makeIcns", () => {
  it("writes the header with the whole length and each image with its type and length", () => {
    const a = fakePng(10, 1);
    const b = fakePng(30, 2);
    const icns: Buffer = makeIcns([
      { size: 16, png: a },
      { size: 1024, png: b },
    ]);
    expect(icns.toString("ascii", 0, 4)).toBe("icns");
    expect(icns.readUInt32BE(4)).toBe(icns.length);
    expect(icns.toString("ascii", 8, 12)).toBe(ICNS_TYPES[16]);
    expect(icns.readUInt32BE(12)).toBe(18);
    expect(icns.subarray(16, 26).equals(a)).toBe(true);
    expect(icns.toString("ascii", 26, 30)).toBe("ic10");
    expect(icns.readUInt32BE(30)).toBe(38);
    expect(icns.length).toBe(8 + 18 + 38);
  });

  it("leaves out a size macOS has no type for", () => {
    const icns: Buffer = makeIcns([
      { size: 24, png: fakePng(5, 1) },
      { size: 32, png: fakePng(5, 2) },
    ]);
    expect(icns.length).toBe(8 + 13);
    expect(icns.toString("ascii", 8, 12)).toBe("icp5");
  });
});
