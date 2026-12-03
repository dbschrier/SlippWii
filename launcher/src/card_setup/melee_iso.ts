/**
 * Melee on this computer, for watching a Wii's games here (Dolphin plays a mirrored game with the
 * disc image): taken from Slippi Launcher's settings when it has one, as a player of Slippi Online
 * usually does; else chosen once in Wii Setup.
 */
import fs from "fs";
import os from "os";
import path from "path";

export function slippiLauncherSettingsPaths(
  platform = process.platform,
  home = os.homedir(),
  env = process.env,
): string[] {
  if (platform === "darwin") {
    return [path.join(home, "Library", "Application Support", "Slippi Launcher", "Settings")];
  }
  if (platform === "win32") {
    const appData = env.APPDATA ?? path.join(home, "AppData", "Roaming");
    return [path.join(appData, "Slippi Launcher", "Settings")];
  }
  const config = env.XDG_CONFIG_HOME ?? path.join(home, ".config");
  return [path.join(config, "Slippi Launcher", "Settings")];
}

/** Slippi Launcher's disc image, if it has one and the file is there */
export async function findMeleeIso(paths = slippiLauncherSettingsPaths()): Promise<string | null> {
  for (const p of paths) {
    try {
      const iso = JSON.parse(await fs.promises.readFile(p, "utf8"))?.settings?.isoPath;
      if (typeof iso === "string" && iso && fs.existsSync(iso)) {
        return iso;
      }
    } catch {
      // (not there, or not readable)
    }
  }
  return null;
}

export const MELEE_EXTENSIONS = ["iso", "gcm", "ciso", "gcz", "rvz"];
