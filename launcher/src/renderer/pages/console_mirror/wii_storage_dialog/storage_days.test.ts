import { describe, expect, it } from "vitest";

import { dayHeading, groupByDay } from "./storage_days";
import { replayDateFromName } from "./storage_replay_name";

const now = new Date(2026, 11, 2, 20, 0, 0); // Dec 2, 2026, 8 pm

describe("Storage's days", () => {
  it("names the days", () => {
    expect(dayHeading(new Date(2026, 11, 2, 0, 29), now)).toBe("Today");
    expect(dayHeading(new Date(2026, 11, 1, 23, 59), now)).toBe("Yesterday");
    expect(dayHeading(new Date(2026, 10, 30, 23, 55), now)).toMatch(/Nov/);
    expect(dayHeading(new Date(2025, 4, 20, 23, 16), now)).toMatch(/2025/);
  });

  it("reads a game's name as the Wii's local time (not UTC)", () => {
    const d = replayDateFromName("Game_00224C004B76_20261202T003224.slp")!;
    expect([d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2, 0, 32]);
    expect(replayDateFromName("Game_20261202T023423.slp")!.getHours()).toBe(2);
    expect(replayDateFromName("log-1.txt")).toBeNull();
  });

  it("groups in order, a day's games together, undated last", () => {
    const names = [
      "Game_00224C004B76_20261202T003224.slp",
      "Game_00224C004B76_20261202T002913.slp",
      "Game_00224C004B76_20261201T020011.slp",
      "odd.slp",
    ];
    const g = groupByDay(names, replayDateFromName, now);
    expect(g.map((x) => [x.title, x.items.length])).toEqual([
      ["Today", 2],
      ["Yesterday", 1],
      ["Other", 1],
    ]);
  });
});
