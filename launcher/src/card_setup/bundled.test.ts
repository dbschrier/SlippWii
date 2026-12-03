import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";

import type { ReleaseSource } from "./bundled";
import { chooseRelease, readBundledRelease, readSavedReleases, saveRelease } from "./bundled";

const src = (version: string, from: "bundled" | "saved" | "online"): ReleaseSource =>
  ({ manifest: { version, zipUrl: "", size: 1, sha256: "", notes: [] }, from } as ReleaseSource);

describe("the release Wii Setup installs", () => {
  it("is the newer of the launcher's own and the newest online", () => {
    expect(chooseRelease(src("1.8.3", "bundled"), src("1.9.0", "online"))?.from).toBe("online");
    expect(chooseRelease(src("1.9.0", "bundled"), src("1.8.3", "online"))?.from).toBe("bundled");
    expect(chooseRelease(src("1.9.0", "bundled"), src("1.9.0", "online"))?.from).toBe("bundled"); // (no download)
    expect(chooseRelease(src("1.9.0", "bundled"), null)?.from).toBe("bundled"); // (offline)
    expect(chooseRelease(null, src("1.9.0", "online"))?.from).toBe("online");
    expect(chooseRelease(null, null)).toBeNull();
    // (three places: the launcher's own, one kept here, online)
    expect(chooseRelease(src("1.8.3", "bundled"), src("1.9.0", "saved"), src("1.9.0", "online"))?.from).toBe("saved");
    expect(chooseRelease(src("1.8.3", "bundled"), src("1.9.0", "saved"), src("1.9.1", "online"))?.from).toBe("online");
  });

  it("uses a bundled release only when its signature and zip check out", async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-bundled-"));
    expect(await readBundledRelease(dir)).toBeNull(); // (nothing there)
    fs.copyFileSync(path.join(__dirname, "fixtures", "update-1.8.3.txt"), path.join(dir, "update.txt"));
    fs.writeFileSync(path.join(dir, "SlippWii-v1.8.3.zip"), "not the release");
    expect(await readBundledRelease(dir)).toBeNull(); // (signed manifest, wrong zip)
    await fs.promises.rm(dir, { recursive: true, force: true });
  });
});

// The real signed release, when this computer has fetched it (npm run fetch:slippwii)
const REAL = path.join(__dirname, "..", "..", "assets", "slippwii-release");
const haveReal = fs.existsSync(path.join(REAL, "update.txt"));

describe.skipIf(!haveReal)("releases kept on this computer", () => {
  it("a downloaded release is kept, checked, and found again (offline)", async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-saved-"));
    const text = fs.readFileSync(path.join(REAL, "update.txt"), "utf8");
    const zipName = fs.readdirSync(REAL).find((n) => n.endsWith(".zip"))!;
    const zip = fs.readFileSync(path.join(REAL, zipName));
    expect(await readSavedReleases(dir)).toBeNull();
    await saveRelease(dir, text, zip);
    const found = await readSavedReleases(dir);
    expect(found?.from).toBe("saved");
    expect(found?.zip?.equals(zip)).toBe(true);
    // (one tampered with afterwards is not used)
    fs.writeFileSync(path.join(dir, found!.manifest.version, zipName), Buffer.concat([zip, Buffer.from("x")]));
    expect(await readSavedReleases(dir)).toBeNull();
    await fs.promises.rm(dir, { recursive: true, force: true });
  });

  it("a zip that is not the signed release is never kept", async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-saved-"));
    const text = fs.readFileSync(path.join(REAL, "update.txt"), "utf8");
    await expect(saveRelease(dir, text, Buffer.from("not it"))).rejects.toThrow(/not the signed release/);
    expect(fs.readdirSync(dir)).toEqual([]);
    await fs.promises.rm(dir, { recursive: true, force: true });
  });
});
