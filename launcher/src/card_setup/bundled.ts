/**
 * The SlippWii release that comes with this launcher (its installer carries it): a fresh SD card is
 * set up without the internet, and a launcher update brings its SlippWii. Wii Setup installs the
 * newer of this and the newest one online; the maintainer's signature is checked either way.
 *
 *   <resources>/slippwii-release/update.txt   the release's signed manifest
 *   <resources>/slippwii-release/SlippWii-vX.zip
 */
import fs from "fs";
import path from "path";

import type { ReleaseManifest } from "./release";
import { readManifest, zipMatches } from "./release";

export type ReleaseSource = { manifest: ReleaseManifest; from: "bundled" | "saved" | "online"; zip?: Buffer };

export async function readBundledRelease(
  dir: string,
  from: "bundled" | "saved" = "bundled",
): Promise<ReleaseSource | null> {
  try {
    const manifest = readManifest(await fs.promises.readFile(path.join(dir, "update.txt"), "utf8"));
    const zip = await fs.promises.readFile(path.join(dir, path.basename(new URL(manifest.zipUrl).pathname)));
    if (!zipMatches(zip, manifest)) {
      return null; // (not the release that was signed: not used)
    }
    return { manifest, from, zip };
  } catch {
    return null;
  }
}

const parts = (v: string) => v.split(".").map((n) => parseInt(n, 10) || 0);
const newer = (a: string, b: string) => {
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) {
      return (pa[i] ?? 0) > (pb[i] ?? 0);
    }
  }
  return false;
};

/**
 * The release to install: the newest of those given; of the same version, one already here (the
 * first given) before one to download
 */
export function chooseRelease(...sources: (ReleaseSource | null)[]): ReleaseSource | null {
  let best: ReleaseSource | null = null;
  for (const s of sources) {
    if (s && (!best || newer(s.manifest.version, best.manifest.version))) {
      best = s;
    }
  }
  return best;
}

/**
 * A release downloaded from online, kept on this computer (its signed manifest and its zip), so a
 * card is updated to it later without the internet: <dir>/<version>/
 */
export async function saveRelease(dir: string, manifestText: string, zip: Buffer): Promise<string> {
  const manifest = readManifest(manifestText);
  if (!zipMatches(zip, manifest)) {
    throw new Error("not the signed release: not kept");
  }
  const to = path.join(dir, manifest.version);
  await fs.promises.mkdir(to, { recursive: true });
  await fs.promises.writeFile(path.join(to, path.basename(new URL(manifest.zipUrl).pathname)), zip);
  await fs.promises.writeFile(path.join(to, "update.txt"), manifestText); // (last: a whole one only)
  return to;
}

/** The newest release kept on this computer (each checked again: signature and zip) */
export async function readSavedReleases(dir: string): Promise<ReleaseSource | null> {
  const versions = await fs.promises.readdir(dir).catch(() => [] as string[]);
  const found = await Promise.all(versions.map((v) => readBundledRelease(path.join(dir, v), "saved")));
  return chooseRelease(...found);
}
