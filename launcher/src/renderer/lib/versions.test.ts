import { describe, expect, it } from "vitest";

import { older, wiiVersionState } from "./versions";

describe("versions", () => {
  it("compares as numbers", () => {
    expect(older("1.8.3", "1.9.0")).toBe(true);
    expect(older("1.10.0", "1.9.0")).toBe(false);
    expect(older("1.9", "1.9.0")).toBe(false);
    expect(older("1.9.0-test", "1.9.1")).toBe(false);
  });

  it("says what a Wii's SlippWii is, and an update only when a newer release exists", () => {
    expect(wiiVersionState("1.8.3", false, "1.9.0")).toEqual({
      kind: "update",
      version: "1.8.3",
      exact: true,
      latest: "1.9.0",
    });
    expect(wiiVersionState("1.9.0", false, "1.9.0")).toEqual({ kind: "current", version: "1.9.0", exact: true });
    // (one that does not announce its version: 1.8.3 or older; no update while 1.8.3 is the newest)
    expect(wiiVersionState(undefined, true, "1.8.3")).toEqual({ kind: "current", version: "1.8.3", exact: false });
    expect(wiiVersionState(undefined, true, "1.9.0")).toEqual({
      kind: "update",
      version: "1.8.3",
      exact: false,
      latest: "1.9.0",
    });
    expect(wiiVersionState(undefined, false, null)).toEqual({ kind: "unknown" });
  });
});
