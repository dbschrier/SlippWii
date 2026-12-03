import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { getPath: () => "/tmp" } }));

describe("SlippWii defaults", () => {
  it("connects to saved Wiis by itself", async () => {
    const { defaultAppSettings } = await import("./default_settings");
    expect(defaultAppSettings.settings.enableConsoleAutoConnect).toBe(true);
  });
});
