/**
 * SD cards (and USB drives) plugged into this computer, on every OS, and what a card holds.
 *
 * Only removable drives are offered: macOS's external, ejectable volumes (diskutil), Windows'
 * removable drives (DriveType 2), Linux's removable or hot-plugged mounted partitions (lsblk).
 * The system's own disk is never listed. Nothing here writes.
 */
import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";

const run = promisify(execFile);

export type Card = {
  /** where it is mounted: "/Volumes/WII", "E:\\", "/media/me/WII" */
  root: string;
  label: string;
  fileSystem?: string;
  totalBytes: number;
  freeBytes: number;
};

/** macOS: a volume from `diskutil info -plist` is an SD card or USB drive when not internal */
export function macIsRemovable(plist: string): boolean {
  const flag = (key: string) => {
    const m = new RegExp(`<key>${key}</key>\\s*<(true|false)/>`).exec(plist);
    return m ? m[1] === "true" : undefined;
  };
  return flag("Internal") === false || flag("RemovableMediaOrExternalDevice") === true || flag("Removable") === true;
}

/** Windows: `Get-CimInstance Win32_LogicalDisk` as JSON, removable drives only */
export function windowsCards(json: string): Card[] {
  if (!json.trim()) {
    return [];
  }
  const parsed = JSON.parse(json);
  const disks: any[] = Array.isArray(parsed) ? parsed : [parsed];
  return disks
    .filter((d) => d.DriveType === 2 && d.Size)
    .map((d) => ({
      root: `${d.DeviceID}\\`,
      label: d.VolumeName || d.DeviceID,
      fileSystem: d.FileSystem ?? undefined,
      totalBytes: Number(d.Size),
      freeBytes: Number(d.FreeSpace),
    }));
}

/** Linux: `lsblk -J -b -o NAME,RM,HOTPLUG,MOUNTPOINT,SIZE,LABEL,FSTYPE`, mounted removable partitions */
export function linuxMounts(json: string): { root: string; label: string; fileSystem?: string }[] {
  const out: { root: string; label: string; fileSystem?: string }[] = [];
  const walk = (devs: any[], removable: boolean) => {
    for (const d of devs ?? []) {
      const rm = removable || d.rm === true || d.rm === "1" || d.hotplug === true || d.hotplug === "1";
      if (d.mountpoint && rm && d.mountpoint !== "/" && !d.mountpoint.startsWith("/boot")) {
        out.push({ root: d.mountpoint, label: d.label || d.name, fileSystem: d.fstype ?? undefined });
      }
      walk(d.children, rm);
    }
  };
  walk(JSON.parse(json).blockdevices, false);
  return out;
}

async function space(root: string): Promise<{ totalBytes: number; freeBytes: number }> {
  const s = await fs.promises.statfs(root);
  return { totalBytes: s.blocks * s.bsize, freeBytes: s.bavail * s.bsize };
}

/** The SD cards and USB drives plugged in now */
export async function listCards(platform = process.platform): Promise<Card[]> {
  try {
    if (platform === "win32") {
      const { stdout } = await run("powershell.exe", [
        "-NoProfile",
        "-Command",
        "Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,VolumeName,DriveType,FileSystem,Size,FreeSpace | ConvertTo-Json",
      ]);
      return windowsCards(stdout);
    }
    if (platform === "darwin") {
      const cards: Card[] = [];
      for (const name of await fs.promises.readdir("/Volumes")) {
        const root = path.join("/Volumes", name);
        try {
          const { stdout } = await run("diskutil", ["info", "-plist", root]);
          if (!macIsRemovable(stdout)) {
            continue;
          }
          const fsType = /<key>FilesystemType<\/key>\s*<string>([^<]*)<\/string>/.exec(stdout)?.[1];
          cards.push({ root, label: name, fileSystem: fsType, ...(await space(root)) });
        } catch {
          // (a volume diskutil does not know, a disk image being unmounted: not a card)
        }
      }
      return cards;
    }
    const { stdout } = await run("lsblk", ["-J", "-b", "-o", "NAME,RM,HOTPLUG,MOUNTPOINT,SIZE,LABEL,FSTYPE"]);
    return Promise.all(linuxMounts(stdout).map(async (m) => ({ ...m, ...(await space(m.root)) })));
  } catch {
    return [];
  }
}

export type CardContents = {
  /** SlippWii's version on the card (apps/SlippWii/meta.xml), or null when it has none */
  slippwiiVersion: string | null;
  /** the connect codes of the accounts saved on it */
  accounts: string[];
  /** the connect code signed in, if any */
  signedIn: string | null;
  /** a Melee disc image in its games folder */
  hasMelee: boolean;
  /** replays on it (Slippi/*.slp) */
  replays: number;
};

async function codeOf(file: string): Promise<string | null> {
  try {
    const a = JSON.parse(await fs.promises.readFile(file, "utf8"));
    return typeof a.connectCode === "string" ? a.connectCode : null;
  } catch {
    return null;
  }
}

const list = async (dir: string) => fs.promises.readdir(dir).catch(() => [] as string[]);

/** What a card holds (connect codes only from its accounts: never a play key) */
export async function inspectCard(root: string): Promise<CardContents> {
  let slippwiiVersion: string | null = null;
  try {
    const meta = await fs.promises.readFile(path.join(root, "apps", "SlippWii", "meta.xml"), "utf8");
    slippwiiVersion = /<version>\s*v?([^<\s]+)\s*<\/version>/.exec(meta)?.[1] ?? "unknown";
  } catch {
    // (no SlippWii)
  }
  const accDir = path.join(root, "slippwii", "accounts");
  const accounts = (
    await Promise.all((await list(accDir)).filter((f) => f.endsWith(".json")).map((f) => codeOf(path.join(accDir, f))))
  ).filter((c): c is string => !!c);
  const games = path.join(root, "games");
  let hasMelee = false;
  for (const g of await list(games)) {
    const inside = await list(path.join(games, g));
    if (/\.(iso|gcm|ciso)$/i.test(g) || inside.some((f) => /\.(iso|gcm|ciso)$/i.test(f))) {
      hasMelee = true;
      break;
    }
  }
  return {
    slippwiiVersion,
    accounts,
    signedIn: await codeOf(path.join(root, "slippwii", "user.json")),
    hasMelee,
    replays: (await list(path.join(root, "Slippi"))).filter((f) => f.endsWith(".slp")).length,
  };
}
