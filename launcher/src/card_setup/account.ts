/**
 * A Slippi account onto a SlippWii card: what release/slippwii/copy-account.ps1 does on Windows,
 * here on every OS, with the same files and the same rules (SlippWii: docs/ACCOUNTS.md):
 *
 *   slippwii/accounts/<CODE>.json           the account (its user.json; one file per account)
 *   slippwii/accounts/<CODE>.direct.bin     its recent Direct codes, while it is not signed in
 *   slippwii/accounts/<CODE>.teams.bin      its recent Teams codes
 *   slippwii/user.json                      the account signed in (only when nobody is)
 *   slippwii/direct-codes.bin, teams-codes.bin   the signed-in account's codes
 *
 * The code histories are the kernel's format (so_exi.c): "SLDC", a count, then per code its length
 * and 16 bytes of Shift-JIS (full-width), newest first, 8 at most. The PC's codes (Slippi
 * Launcher's direct-codes.json) go after the Wii's own, which are newer.
 *
 * The play key in a user.json is copied file to file and never read out, logged or sent.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { writeOver } from "./card_write";

export type SlippiAccount = {
  /** where its user.json is on this computer */
  path: string;
  uid: string;
  connectCode: string;
  displayName?: string;
};

type RawAccount = { uid?: string; playKey?: string; connectCode?: string; displayName?: string };

async function readAccount(file: string): Promise<RawAccount | null> {
  try {
    const a = JSON.parse(await fs.promises.readFile(file, "utf8")) as RawAccount;
    return a.uid && a.playKey && a.connectCode ? a : null;
  } catch {
    return null;
  }
}

/** Where Slippi keeps its login on this computer, by OS (the first that exist are offered) */
export function slippiAccountPaths(platform = process.platform, home = os.homedir(), env = process.env): string[] {
  // (the target system's own separators, whichever system this runs on)
  const p = platform === "win32" ? path.win32 : path.posix;
  if (platform === "win32") {
    const appData = env.APPDATA ?? p.join(home, "AppData", "Roaming");
    return ["netplay", "netplay-beta"].map((sub) =>
      p.join(appData, "Slippi Launcher", sub, "User", "Slippi", "user.json"),
    );
  }
  if (platform === "darwin") {
    const base = p.join(home, "Library", "Application Support", "com.project-slippi.dolphin");
    return [p.join(base, "Slippi", "user.json"), p.join(base, "netplay", "User", "Slippi", "user.json")];
  }
  const config = env.XDG_CONFIG_HOME ?? p.join(home, ".config");
  return [
    p.join(config, "SlippiOnline", "Slippi", "user.json"),
    p.join(config, "Slippi Launcher", "netplay", "User", "Slippi", "user.json"),
    p.join(config, "Slippi Launcher", "netplay-beta", "User", "Slippi", "user.json"),
  ];
}

/** The Slippi accounts this computer is logged in to (each once; no play key in what is returned) */
export async function findSlippiAccounts(paths = slippiAccountPaths()): Promise<SlippiAccount[]> {
  const out: SlippiAccount[] = [];
  for (const p of paths) {
    const a = await readAccount(p);
    if (a && !out.some((o) => o.uid === a.uid)) {
      out.push({ path: p, uid: a.uid!, connectCode: a.connectCode!, displayName: a.displayName });
    }
  }
  return out;
}

/** A connect code as Melee and the Wii keep it: Shift-JIS, 2 bytes a character, or null */
export function codeBytes(code: string): Buffer | null {
  const out: number[] = [];
  for (const ch of code) {
    let c = ch.codePointAt(0)!;
    if (c >= 0xff01 && c <= 0xff5e) {
      c -= 0xfee0;
    }
    let sj: number;
    if (c >= 0x30 && c <= 0x39) {
      sj = 0x824f + c - 0x30;
    } else if (c >= 0x41 && c <= 0x5a) {
      sj = 0x8260 + c - 0x41;
    } else if (c >= 0x61 && c <= 0x7a) {
      sj = 0x8281 + c - 0x61;
    } else if (c === 0x23) {
      sj = 0x8194;
    } else {
      return null;
    }
    out.push(sj >> 8, sj & 0xff);
  }
  return out.length && out.length <= 16 ? Buffer.from(out) : null;
}

export async function readHistory(file: string): Promise<Buffer[]> {
  let b: Buffer;
  try {
    b = await fs.promises.readFile(file);
  } catch {
    return [];
  }
  const codes: Buffer[] = [];
  if (b.length < 5 || b.toString("ascii", 0, 4) !== "SLDC") {
    return codes;
  }
  for (let i = 0; i < b[4] && i < 8 && 5 + (i + 1) * 17 <= b.length; i++) {
    const len = b[5 + i * 17];
    if (!len || len > 16 || len % 2) {
      break;
    }
    codes.push(Buffer.from(b.subarray(6 + i * 17, 6 + i * 17 + len)));
  }
  return codes;
}

export function historyBytes(codes: Uint8Array[]): Buffer {
  const out: Uint8Array[] = [Buffer.from("SLDC"), Buffer.from([codes.length])];
  for (const c of codes) {
    out.push(Buffer.from([c.length]), c, Buffer.alloc(16 - c.length));
  }
  return Buffer.concat(out);
}

/**
 * Slippi Launcher's codes (its direct-codes.json: connectCode, lastPlayed) added after those in
 * `target` (the Wii's, newer), newest first, no repeats, 8 at most. Returns how many came from the
 * PC, or -1 when its file could not be read (then nothing is changed).
 */
export async function mergeHistory(json: string, target: string): Promise<number> {
  let pc: { connectCode?: string; lastPlayed?: number }[];
  try {
    pc = JSON.parse(await fs.promises.readFile(json, "utf8"));
    if (!Array.isArray(pc)) {
      return -1;
    }
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? 0 : -1;
  }
  const codes = await readHistory(target);
  let added = 0;
  for (const e of pc
    .filter((x) => x.connectCode)
    .sort((a, b) => Number(b.lastPlayed ?? 0) - Number(a.lastPlayed ?? 0))) {
    const bytes = codeBytes(e.connectCode!);
    if (!bytes || codes.length >= 8 || codes.some((c) => c.equals(bytes))) {
      continue;
    }
    codes.push(bytes);
    added++;
  }
  if (codes.length) {
    await writeOver(target, historyBytes(codes), path.dirname(target));
  }
  return added;
}

export type AddAccountResult = {
  file: string;
  signedIn: boolean;
  /** the account signed in on the card, when it is another one (the player switches on the Wii) */
  otherSignedIn?: string;
  codes: number;
  /** codes files on the PC that could not be read */
  unreadable: string[];
};

/** Writes `data` beside `target` and renames it over (a card pulled out midway keeps whole files;
 * through what Windows refuses at first: card_write.ts) */
async function writeWhole(target: string, data: Buffer, card: string) {
  await writeOver(target, data, card);
}

/** Puts `account` on the SlippWii card at `card`, as copy-account.ps1 does. */
export async function addAccountToCard(account: SlippiAccount, card: string): Promise<AddAccountResult> {
  const slippwii = path.join(card, "slippwii");
  const saved = path.join(slippwii, "accounts");
  await fs.promises.mkdir(saved, { recursive: true });

  // 1. Its file in accounts/: the one already holding this account, else a new name from its code
  let file: string | undefined;
  for (const f of (await fs.promises.readdir(saved)).filter((n) => n.endsWith(".json"))) {
    if ((await readAccount(path.join(saved, f)))?.uid === account.uid) {
      file = f;
      break;
    }
  }
  if (!file) {
    const stem = account.connectCode.replace(/[^A-Za-z0-9]/g, "-");
    file = `${stem}.json`;
    for (let n = 2; fs.existsSync(path.join(saved, file)); n++) {
      file = `${stem}-${n}.json`;
    }
  }
  const login = await fs.promises.readFile(account.path);
  await writeWhole(path.join(saved, file), login, card);
  const stem = file.slice(0, -5);

  // 2. Its codes: with the signed-in account's in slippwii/, else beside its file in accounts/
  const user = path.join(slippwii, "user.json");
  const current = await readAccount(user);
  const signedIn = current?.uid === account.uid;
  const signIn = !current;
  const launcher = path.dirname(account.path);
  let codes = 0;
  const unreadable: string[] = [];
  for (const kind of ["direct", "teams"]) {
    const target = signedIn ? path.join(slippwii, `${kind}-codes.bin`) : path.join(saved, `${stem}.${kind}.bin`);
    const n = await mergeHistory(path.join(launcher, `${kind}-codes.json`), target);
    if (n < 0) {
      unreadable.push(`${kind}-codes.json`);
    } else {
      codes += n;
    }
  }

  // 3. Signed in when nobody is (with its codes); its login refreshed when it already is
  if (signedIn || signIn) {
    await writeWhole(user, login, card);
  }
  if (signIn) {
    for (const kind of ["direct", "teams"]) {
      const from = path.join(saved, `${stem}.${kind}.bin`);
      const to = path.join(slippwii, `${kind}-codes.bin`);
      if (fs.existsSync(from)) {
        await writeWhole(to, await fs.promises.readFile(from), card);
      } else {
        await fs.promises.rm(to, { force: true });
      }
    }
  }
  return {
    file,
    signedIn: signedIn || signIn,
    otherSignedIn:
      !signedIn && !signIn && current ? `${current.displayName ?? "(no name)"} (${current.connectCode})` : undefined,
    codes,
    unreadable,
  };
}
