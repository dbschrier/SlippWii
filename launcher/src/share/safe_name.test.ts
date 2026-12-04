import { describe, expect, it } from "vitest";

import { safeName } from "./safe_name";

describe("safeName", () => {
  it("keeps a plain name", () => {
    expect(safeName("SchrierWII")).toBe("SchrierWII");
    expect(safeName("Game_20261203T020048.slp")).toBe("Game_20261203T020048.slp");
  });
  it("never leaves its folder", () => {
    expect(safeName("..")).toBe("Wii");
    expect(safeName(".")).toBe("Wii");
    expect(safeName("../../etc")).toBe("....etc");
    expect(safeName("a/../b")).toBe("a..b");
    expect(safeName("C:\\\\Windows")).toBe("CWindows");
    expect(safeName("")).toBe("Wii");
  });
});
