/**
 * SlippWii's releases, for setting up an SD card: the signed manifest (update.txt), the zip it
 * names, and which of the zip's files may go on a card. All as a Wii's own Check for Updates does
 * (SlippWii: Nintendont/loader/source/update/upd_core.c, tools/make_release.py): the launcher puts
 * on a card only a release signed with SlippWii's release key, and only the files a Wii itself
 * would install.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import yauzl from "yauzl";

/**
 * Whose signed SlippWii releases are installed, each only from its own releases on GitHub: a key
 * vouches for zips at its own place and nowhere else. ECDSA P-256 public keys: 04, X, Y.
 */
const SIGNERS = [
  {
    // SlippWii's release key (2gifts/SlippWii: Nintendont/loader/source/update/upd_key.h)
    name: "SlippWii",
    key: "04E87DBF0B0136ED5217BB8DB3C58E8EAD936A6BAD7411A323996B9ED16F31A1DA682BA807D6D931F58D173B442B5BF5BDB6A42C6B4D82A7DE052EA9FF88B71FB5",
    zipPrefix: "https://github.com/2gifts/SlippWii/releases/download/",
  },
  {
    // dbschrier/SlippWii: the launcher's test releases, until SlippWii's own release carries them
    name: "dbschrier/SlippWii",
    key: "0405D198894468619B654828EB6867DA1DE0D8E4607CE3BB1724383BEE63E233362EE18909059BE43FA6D2E3459F55FA1E497DA859AF8CACD24822E1D3F09D064B",
    zipPrefix: "https://github.com/dbschrier/SlippWii/releases/download/",
  },
].map((s) => {
  const raw = Buffer.from(s.key, "hex");
  const key = crypto.createPublicKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: raw.subarray(1, 33).toString("base64url"),
      y: raw.subarray(33, 65).toString("base64url"),
    },
    format: "jwk",
  });
  return { ...s, key };
});
export const LATEST_MANIFEST_URL = "https://github.com/2gifts/SlippWii/releases/latest/download/update.txt";
const HEAD = "SlippWii update 1\n";

export type ReleaseManifest = { version: string; zipUrl: string; size: number; sha256: string; notes: string[] };

/**
 * A manifest, read only if SlippWii's release key signed it (an ECDSA P-256 signature, DER, over
 * the SHA-256 of everything before its "sig=" line). Throws on anything else.
 */
export function readManifest(text: string): ReleaseManifest {
  if (!text.startsWith(HEAD)) {
    throw new Error("Not a SlippWii release manifest");
  }
  const body = text.endsWith("\n") ? text.slice(0, -1) : text;
  const sigAt = body.lastIndexOf("\n") + 1;
  if (!body.startsWith("sig=", sigAt)) {
    throw new Error("The release manifest is not signed");
  }
  const signed = Buffer.from(text.slice(0, sigAt), "utf8");
  const sig = Buffer.from(body.slice(sigAt + 4), "hex");
  const signer = SIGNERS.find((k) => crypto.verify("sha256", signed, k.key, sig));
  if (!signer) {
    throw new Error("The release manifest's signature is not SlippWii's: not installed");
  }
  const m: ReleaseManifest = { version: "", zipUrl: "", size: 0, sha256: "", notes: [] };
  for (const line of text.slice(HEAD.length, sigAt).split("\n").filter(Boolean)) {
    const eq = line.indexOf("=");
    const [k, v] = [line.slice(0, eq), line.slice(eq + 1)];
    if (k === "version") {
      m.version = v;
    } else if (k === "zip") {
      m.zipUrl = v;
    } else if (k === "size") {
      m.size = Number(v);
    } else if (k === "sha256") {
      m.sha256 = v.toLowerCase();
    } else if (k === "note") {
      m.notes.push(v);
    }
  }
  if (
    !/^\d/.test(m.version) ||
    !m.zipUrl.startsWith(signer.zipPrefix) ||
    !(m.size > 0) ||
    !/^[0-9a-f]{64}$/.test(m.sha256)
  ) {
    throw new Error("The release manifest is incomplete");
  }
  return m;
}

/** The files a release may put on a card (make_release.py update_allows; upd_core.c upd_name_allowed) */
const SLIPPWII_FILES = ["netplay.gct", "NOTICE.txt", "LICENSE.txt", "PUT user.json HERE.txt", "copy-account.ps1"];

export function releaseFileAllowed(name: string): boolean {
  if (
    !name ||
    name.length > 100 ||
    name.startsWith("/") ||
    name.endsWith("/") ||
    name.includes("..") ||
    name.includes("//")
  ) {
    return false;
  }
  if ([...name].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) > 0x7e || '\\:*?"<>|'.includes(c))) {
    return false;
  }
  for (const prefix of ["apps/SlippWii/", "slippwii/files/", "slippwii/patches/"]) {
    if (name.startsWith(prefix)) {
      return !name.slice(prefix.length).includes("/");
    }
  }
  if (name.startsWith("slippwii/")) {
    return SLIPPWII_FILES.includes(name.slice(9));
  }
  if (name.includes("/")) {
    return false;
  }
  return name.length > 4 && (name.endsWith(".txt") || name.endsWith(".bat"));
}

/** A downloaded zip is the manifest's: its size and SHA-256 */
export function zipMatches(zip: Buffer, m: ReleaseManifest): boolean {
  return zip.length === m.size && crypto.createHash("sha256").update(zip).digest("hex") === m.sha256;
}

export type ZipEntry = { name: string; size: number; read: () => Promise<Buffer> };

export function zipEntries(zip: Buffer): Promise<ZipEntry[]> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(zip, { lazyEntries: true }, (err, z) => {
      if (err || !z) {
        reject(err ?? new Error("Not a zip"));
        return;
      }
      const out: ZipEntry[] = [];
      z.on("entry", (e: yauzl.Entry) => {
        if (!e.fileName.endsWith("/")) {
          out.push({
            name: e.fileName,
            size: e.uncompressedSize,
            read: () =>
              new Promise<Buffer>((_resolve, _reject) =>
                z.openReadStream(e, (e2, s) => {
                  if (e2 || !s) {
                    _reject(e2 ?? new Error("Unreadable"));
                    return;
                  }
                  const parts: Buffer[] = [];
                  s.on("data", (d: Buffer) => parts.push(d));
                  s.on("end", () => _resolve(Buffer.concat(parts)));
                  s.on("error", _reject);
                }),
              ),
          });
        }
        z.readEntry();
      });
      z.on("end", () => resolve(out));
      z.on("error", reject);
      z.readEntry();
    });
  });
}

export type InstallPlan = { files: { name: string; size: number }[]; bytes: number; refused: string[] };

/** What a zip would put on a card, and the space it needs */
export async function installPlan(zip: Buffer): Promise<InstallPlan> {
  const entries = await zipEntries(zip);
  const files = entries.filter((e) => releaseFileAllowed(e.name)).map((e) => ({ name: e.name, size: e.size }));
  return {
    files,
    bytes: files.reduce((n, f) => n + f.size, 0),
    refused: entries.filter((e) => !releaseFileAllowed(e.name)).map((e) => e.name),
  };
}

/** Room a card keeps over a release, for the account, codes and the first replays */
export const SPARE_BYTES = 20 * 1024 * 1024;

/**
 * Puts a release's allowed files on a card at `root`: each written beside its place and renamed
 * over it, so a card pulled out midway keeps whole files. Never touches anything else on the card
 * (accounts, user.json, replays, settings). Refuses a card without the room.
 */
export async function installRelease(
  zip: Buffer,
  root: string,
  freeBytes: number,
  onFile?: (name: string, done: number, total: number) => void,
): Promise<{ written: number }> {
  const plan = await installPlan(zip);
  if (freeBytes < plan.bytes + SPARE_BYTES) {
    throw new Error(
      `The card has ${Math.floor(freeBytes / 1048576)} MB free; SlippWii needs ${Math.ceil(
        (plan.bytes + SPARE_BYTES) / 1048576,
      )} MB`,
    );
  }
  const entries = (await zipEntries(zip)).filter((e) => releaseFileAllowed(e.name));
  let i = 0;
  for (const e of entries) {
    const target = path.join(root, ...e.name.split("/"));
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    const tmp = target + ".new";
    await fs.promises.writeFile(tmp, await e.read());
    await fs.promises.rename(tmp, target);
    onFile?.(e.name, ++i, entries.length);
  }
  return { written: entries.length };
}
