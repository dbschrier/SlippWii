import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";

import { installPlan, installRelease, readManifest, releaseFileAllowed, zipMatches } from "./release";

const REAL = fs.readFileSync(path.join(__dirname, "fixtures", "update-1.8.3.txt"), "utf8");

describe("readManifest", () => {
  it("reads SlippWii 1.8.3's real, signed manifest", () => {
    const m = readManifest(REAL);
    expect(m.version).toBe("1.8.3");
    expect(m.size).toBe(1990951);
    expect(m.sha256).toBe("54e222f589152ae46c64bb6d2e562d3a56eb2d37b2f9960c5a673aabafa9617e");
    expect(m.zipUrl).toBe("https://github.com/2gifts/SlippWii/releases/download/v1.8.3/SlippWii-v1.8.3.zip");
    expect(m.notes.length).toBe(2);
  });

  it("refuses a manifest changed after signing (another zip's hash)", () => {
    const forged = REAL.replace("sha256=54e2", "sha256=0000");
    expect(() => readManifest(forged)).toThrow(/signature/);
  });

  it("refuses one with no signature, or not a manifest at all", () => {
    expect(() => readManifest(REAL.slice(0, REAL.indexOf("sig=")))).toThrow();
    expect(() => readManifest("hello")).toThrow();
  });
});

describe("releaseFileAllowed (as a Wii's Check for Updates)", () => {
  it("takes the app, Slippi's files and the top-level notes", () => {
    for (const n of [
      "apps/SlippWii/boot.dol",
      "apps/SlippWii/meta.xml",
      "slippwii/netplay.gct",
      "slippwii/files/MnSlChr.usd",
      "README.txt",
      "Copy my Slippi account to SD.bat",
    ]) {
      expect(releaseFileAllowed(n), n).toBe(true);
    }
  });
  it("never the account, settings, replays, or anything outside", () => {
    for (const n of [
      "slippwii/user.json",
      "slippwii/accounts/x.json",
      "slippwii/config.ini",
      "Slippi/Game_1.slp",
      "../x.txt",
      "/abs.txt",
      "apps/SlippWii/sub/x",
      "apps/Other/boot.dol",
      "x.exe",
    ]) {
      expect(releaseFileAllowed(n), n).toBe(false);
    }
  });
});

describe("installRelease", () => {
  const makeZip = async (files: Record<string, string>): Promise<Buffer> => {
    // (a zip written by Python's zipfile, as a release's is: on every system, Windows too)
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-zip-"));
    for (const [n, c] of Object.entries(files)) {
      await fs.promises.mkdir(path.dirname(path.join(dir, n)), { recursive: true });
      await fs.promises.writeFile(path.join(dir, n), c);
    }
    const { execFileSync } = await import("child_process");
    execFileSync(
      process.platform === "win32" ? "python" : "python3",
      [
        "-c",
        "import sys, zipfile\nwith zipfile.ZipFile('r.zip', 'w', zipfile.ZIP_DEFLATED) as z:\n    [z.write(n) for n in sys.argv[1:]]",
        ...Object.keys(files),
      ],
      { cwd: dir },
    );
    const zip = await fs.promises.readFile(path.join(dir, "r.zip"));
    await fs.promises.rm(dir, { recursive: true, force: true });
    return zip;
  };

  it("writes the allowed files and leaves the card's own alone", async () => {
    const zip = await makeZip({
      "apps/SlippWii/boot.dol": "NEW",
      "slippwii/netplay.gct": "GCT",
      "slippwii/user.json": "{evil}",
      "README.txt": "hi",
    });
    const card = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-card-"));
    await fs.promises.mkdir(path.join(card, "slippwii", "accounts"), { recursive: true });
    await fs.promises.writeFile(path.join(card, "slippwii", "user.json"), "{mine}");
    await fs.promises.writeFile(path.join(card, "slippwii", "accounts", "BOB-0.json"), "{bob}");
    const plan = await installPlan(zip);
    expect(plan.refused).toEqual(["slippwii/user.json"]);
    await installRelease(zip, card, 1e9);
    expect(fs.readFileSync(path.join(card, "apps", "SlippWii", "boot.dol"), "utf8")).toBe("NEW");
    expect(fs.readFileSync(path.join(card, "slippwii", "user.json"), "utf8")).toBe("{mine}");
    expect(fs.readFileSync(path.join(card, "slippwii", "accounts", "BOB-0.json"), "utf8")).toBe("{bob}");
    expect(fs.readdirSync(path.join(card, "apps", "SlippWii")).some((f) => f.endsWith(".new"))).toBe(false);
    await fs.promises.rm(card, { recursive: true, force: true });
  });

  it("refuses a card without the room, writing nothing", async () => {
    const zip = await makeZip({ "apps/SlippWii/boot.dol": "x".repeat(1000) });
    const card = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-card-"));
    await expect(installRelease(zip, card, 1024 * 1024)).rejects.toThrow(/MB free/);
    expect(fs.readdirSync(card)).toEqual([]);
    await fs.promises.rm(card, { recursive: true, force: true });
  });

  it("checks a zip against the manifest's size and SHA-256", () => {
    const m = readManifest(REAL);
    expect(zipMatches(Buffer.alloc(m.size), m)).toBe(false);
  });
});
