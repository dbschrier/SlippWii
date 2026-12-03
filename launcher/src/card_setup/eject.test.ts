import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";

import { ejectCard, keepSpotlightOff } from "./eject";

describe("ejectCard (macOS)", () => {
  it("tries again while Spotlight holds the card, then ejects", async () => {
    const calls: string[] = [];
    let refused = 2;
    await ejectCard(
      "/Volumes/NO NAME",
      "darwin",
      async (cmd, args) => {
        calls.push(`${cmd} ${args.join(" ")}`);
        if (args[0] === "eject" && refused-- > 0) {
          throw new Error("Unmount was dissented by PID 521 (mds_stores)");
        }
      },
      8,
      1,
    );
    expect(calls.filter((c) => c.startsWith("diskutil eject")).length).toBe(3);
    expect(calls.some((c) => c.includes("force"))).toBe(false);
  });

  it("after all the tries, flushes and forces it", async () => {
    const calls: string[] = [];
    await ejectCard(
      "/Volumes/WII",
      "darwin",
      async (cmd, args) => {
        calls.push(`${cmd} ${args.join(" ")}`);
        if (cmd === "diskutil" && args[0] === "eject" && !calls.some((c) => c.includes("force"))) {
          throw new Error("dissented");
        }
      },
      3,
      1,
    );
    const sync = calls.indexOf("sync ");
    const force = calls.findIndex((c) => c === "diskutil unmount force /Volumes/WII");
    expect(sync).toBeGreaterThan(-1);
    expect(force).toBeGreaterThan(sync);
  });

  it("says so when even forcing fails", async () => {
    await expect(
      ejectCard(
        "/Volumes/WII",
        "darwin",
        async () => {
          throw new Error("no");
        },
        2,
        1,
      ),
    ).rejects.toThrow();
  });
});

describe("keepSpotlightOff", () => {
  it("marks a card never to be indexed, on macOS only", async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-eject-"));
    await keepSpotlightOff(dir, "linux");
    expect(fs.existsSync(path.join(dir, ".metadata_never_index"))).toBe(false);
    await keepSpotlightOff(dir, "darwin");
    expect(fs.existsSync(path.join(dir, ".metadata_never_index"))).toBe(true);
    await fs.promises.rm(dir, { recursive: true, force: true });
  });
});
