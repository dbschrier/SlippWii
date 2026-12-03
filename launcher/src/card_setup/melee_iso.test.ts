import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";

import { findMeleeIso, slippiLauncherSettingsPaths } from "./melee_iso";

describe("Melee on this computer", () => {
  it("looks where Slippi Launcher keeps its settings, on each system", () => {
    expect(slippiLauncherSettingsPaths("darwin", "/Users/a")[0]).toBe(
      "/Users/a/Library/Application Support/Slippi Launcher/Settings",
    );
    expect(
      slippiLauncherSettingsPaths("win32", "C:\\\\Users\\\\a", {
        APPDATA: "C:\\\\Users\\\\a\\\\AppData\\\\Roaming",
      })[0],
    ).toContain("Slippi Launcher");
    expect(slippiLauncherSettingsPaths("linux", "/home/a", {})[0]).toBe("/home/a/.config/Slippi Launcher/Settings");
  });

  it("takes Slippi Launcher's disc image only when the file is there", async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-iso-"));
    const iso = path.join(dir, "melee.iso");
    const settings = path.join(dir, "Settings");
    fs.writeFileSync(settings, JSON.stringify({ settings: { isoPath: iso } }));
    expect(await findMeleeIso([settings])).toBeNull(); // (no file yet)
    fs.writeFileSync(iso, "x");
    expect(await findMeleeIso([settings])).toBe(iso);
    expect(await findMeleeIso([path.join(dir, "none")])).toBeNull();
    await fs.promises.rm(dir, { recursive: true, force: true });
  });
});
