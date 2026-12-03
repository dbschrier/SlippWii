import { describe, expect, it } from "vitest";

import { meterParts, size } from "./storage_meter_parts";

const MB = 1024 * 1024;
const f = (state: string, mb: number) => ({ name: "g.slp", size: mb * MB, state } as any);

describe("the drive meter", () => {
  it("splits what is used: copied here, only on the Wii, other", () => {
    const p = meterParts({
      totalBytes: 2000 * MB,
      freeBytes: 900 * MB,
      replays: [f("on-pc", 400), f("wii-only", 300), f("in-progress", 100)],
    });
    expect(p.copied).toBe(400 * MB);
    expect(p.wiiOnly).toBe(400 * MB);
    expect(p.other).toBe(300 * MB);
    expect(p.moreGames).toBe(Math.floor(900 / 350)); // (finished games' average: 350 MB)
    expect(p.level).toBe("ok");
  });

  it("warns as it fills", () => {
    expect(meterParts({ totalBytes: 1000 * MB, freeBytes: 100 * MB, replays: [] }).level).toBe("low");
    expect(meterParts({ totalBytes: 1000 * MB, freeBytes: 30 * MB, replays: [] }).level).toBe("full");
    expect(meterParts({ totalBytes: 1000 * MB, freeBytes: 30 * MB, replays: [] }).moreGames).toBeNull();
  });

  it("reads sizes as people do", () => {
    expect(size(925 * MB)).toBe("925 MB");
    expect(size(1876 * MB)).toBe("1.8 GB");
  });
});
