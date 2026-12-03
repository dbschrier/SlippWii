/**
 * Puts the SlippWii release this launcher is paired with (package.json "slippwii.release") in
 * assets/slippwii-release/, for the installer to carry: its signed manifest and zip, checked here
 * exactly as Wii Setup checks them (the maintainer's signature, the zip's size and SHA-256).
 *
 *   npx ts-node scripts/fetch-slippwii-release.ts
 */
import fs from "fs";
import path from "path";

import { readManifest, zipMatches } from "../src/card_setup/release";

const root = path.join(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const version: string = pkg.slippwii?.release;
const repo: string = pkg.slippwii?.repo ?? "2gifts/SlippWii";
if (!version) {
  throw new Error('package.json has no "slippwii": { "release": "x.y.z" }');
}

async function main() {
  const out = path.join(root, "assets", "slippwii-release");
  const base = `https://github.com/${repo}/releases/download/v${version}`;
  const res = await fetch(`${base}/update.txt`);
  if (!res.ok) {
    throw new Error(`${base}/update.txt: HTTP ${res.status}`);
  }
  const text = await res.text();
  const manifest = readManifest(text); // (throws unless the maintainer signed it)
  if (manifest.version !== version) {
    throw new Error(`the manifest is for ${manifest.version}, not ${version}`);
  }
  const zipRes = await fetch(manifest.zipUrl);
  if (!zipRes.ok) {
    throw new Error(`${manifest.zipUrl}: HTTP ${zipRes.status}`);
  }
  const zip = Buffer.from(await zipRes.arrayBuffer());
  if (!zipMatches(zip, manifest)) {
    throw new Error("the zip is not the signed release");
  }
  await fs.promises.rm(out, { recursive: true, force: true });
  await fs.promises.mkdir(out, { recursive: true });
  await fs.promises.writeFile(path.join(out, "update.txt"), text);
  await fs.promises.writeFile(path.join(out, path.basename(new URL(manifest.zipUrl).pathname)), zip);
  console.log(`SlippWii ${version}: signed, ${zip.length} bytes, sha256 ${manifest.sha256.slice(0, 12)}... -> ${out}`);
}

main().catch((err) => {
  console.error(`fetch-slippwii-release: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
