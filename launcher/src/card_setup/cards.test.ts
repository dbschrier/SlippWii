import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";

import { inspectCard, linuxMounts, macIsRemovable, windowsCards } from "./cards";

describe("which drives are cards", () => {
  it("macOS: external or removable, never the system disk", () => {
    expect(macIsRemovable("<key>Internal</key>\n\t<false/>")).toBe(true);
    expect(macIsRemovable("<key>Internal</key><true/><key>RemovableMediaOrExternalDevice</key><false/>")).toBe(false);
    expect(macIsRemovable("<key>Internal</key><true/><key>Removable</key><true/>")).toBe(true); // a built-in SD slot
  });

  it("Windows: removable drives only (DriveType 2)", () => {
    const json = JSON.stringify([
      { DeviceID: "C:", VolumeName: "OS", DriveType: 3, FileSystem: "NTFS", Size: 5e11, FreeSpace: 1e11 },
      { DeviceID: "E:", VolumeName: "WII", DriveType: 2, FileSystem: "FAT32", Size: 2e9, FreeSpace: 1e9 },
    ]);
    expect(windowsCards(json)).toEqual([
      { root: "E:\\", label: "WII", fileSystem: "FAT32", totalBytes: 2e9, freeBytes: 1e9 },
    ]);
    expect(windowsCards(JSON.stringify({ DeviceID: "C:", DriveType: 3, Size: 1 }))).toEqual([]);
  });

  it("Linux: mounted partitions of removable or hot-plugged disks", () => {
    const json = JSON.stringify({
      blockdevices: [
        {
          name: "nvme0n1",
          rm: false,
          hotplug: false,
          children: [{ name: "nvme0n1p2", rm: false, mountpoint: "/", fstype: "ext4" }],
        },
        {
          name: "sdb",
          rm: true,
          hotplug: true,
          children: [{ name: "sdb1", rm: true, mountpoint: "/media/me/WII", label: "WII", fstype: "vfat" }],
        },
      ],
    });
    expect(linuxMounts(json)).toEqual([{ root: "/media/me/WII", label: "WII", fileSystem: "vfat" }]);
  });
});

describe("inspectCard", () => {
  it("says what is on a SlippWii card, and never reads out a play key", async () => {
    const card = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-inspect-"));
    const w = async (rel: string, data: string) => {
      await fs.promises.mkdir(path.dirname(path.join(card, rel)), { recursive: true });
      await fs.promises.writeFile(path.join(card, rel), data);
    };
    await w("apps/SlippWii/meta.xml", "<app><name>SlippWii</name><version>1.8.3</version></app>");
    await w("slippwii/accounts/BOB-0.json", JSON.stringify({ uid: "u", playKey: "SECRET", connectCode: "BOB#0" }));
    await w("slippwii/user.json", JSON.stringify({ uid: "u", playKey: "SECRET", connectCode: "BOB#0" }));
    await w("games/GALE01/game.iso", "x");
    await w("Slippi/Game_1.slp", "x");
    const c = await inspectCard(card);
    expect(c).toEqual({ slippwiiVersion: "1.8.3", accounts: ["BOB#0"], signedIn: "BOB#0", hasMelee: true, replays: 1 });
    expect(JSON.stringify(c)).not.toContain("SECRET");
    const empty = await inspectCard(await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-empty-")));
    expect(empty).toEqual({ slippwiiVersion: null, accounts: [], signedIn: null, hasMelee: false, replays: 0 });
    await fs.promises.rm(card, { recursive: true, force: true });
  });
});
