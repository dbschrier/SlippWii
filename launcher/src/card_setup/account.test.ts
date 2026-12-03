import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addAccountToCard, codeBytes, findSlippiAccounts, historyBytes, slippiAccountPaths } from "./account";

// The cases of SlippWii's tools/test_copy_account.py (copy-account.ps1's own tests), here.
const account = (name: string, code: string) =>
  JSON.stringify({ uid: `uid-${code}`, playKey: `key-${code}`, connectCode: code, displayName: name });
const fullWidth = (code: string) =>
  [...code].map((c) => (c >= "!" && c <= "~" ? String.fromCharCode(c.charCodeAt(0) + 0xfee0) : c)).join("");
const history = (...codes: string[]) => historyBytes(codes.map((c) => codeBytes(c)!));
const ALICE = account("Alice", "ALIC#123");
const BOB = account("Bob", "BOBB#456");

let tmp: string;
beforeEach(async () => {
  tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-account-"));
});
afterEach(async () => {
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

async function setup(
  pcAccount: string,
  opts: {
    direct?: [string, number][] | string;
    teams?: [string, number][];
    card?: Record<string, Buffer | string>;
  } = {},
) {
  const launcher = path.join(tmp, "pc", "Slippi");
  await fs.promises.mkdir(launcher, { recursive: true });
  await fs.promises.writeFile(path.join(launcher, "user.json"), pcAccount);
  for (const [name, v] of [
    ["direct-codes.json", opts.direct],
    ["teams-codes.json", opts.teams],
  ] as const) {
    if (typeof v === "string") {
      await fs.promises.writeFile(path.join(launcher, name), v);
    } else if (v) {
      await fs.promises.writeFile(
        path.join(launcher, name),
        JSON.stringify(v.map(([c, t]) => ({ connectCode: fullWidth(c), lastPlayed: t }))),
      );
    }
  }
  const card = path.join(tmp, "card");
  await fs.promises.mkdir(path.join(card, "slippwii"), { recursive: true });
  for (const [rel, data] of Object.entries(opts.card ?? {})) {
    await fs.promises.mkdir(path.dirname(path.join(card, rel)), { recursive: true });
    await fs.promises.writeFile(path.join(card, rel), data);
  }
  const [acc] = await findSlippiAccounts([path.join(launcher, "user.json")]);
  return { acc, card, s: path.join(card, "slippwii") };
}

const read = (p: string) => fs.readFileSync(p);

describe("addAccountToCard (copy-account.ps1's cases)", () => {
  it("a card with nobody signed in: saved, signed in, its codes in place (newest first)", async () => {
    const { acc, s, card } = await setup(ALICE, {
      direct: [
        ["OLDD#001", 100],
        ["NEWW#002", 300],
        ["MIDD#003", 200],
      ],
      teams: [["TEAM#001", 50]],
    });
    const r = await addAccountToCard(acc, card);
    expect(read(path.join(s, "accounts/ALIC-123.json")).toString()).toBe(ALICE);
    expect(read(path.join(s, "user.json")).toString()).toBe(ALICE);
    expect(read(path.join(s, "direct-codes.bin")).equals(history("NEWW#002", "MIDD#003", "OLDD#001"))).toBe(true);
    expect(read(path.join(s, "teams-codes.bin")).equals(history("TEAM#001"))).toBe(true);
    expect(r.codes).toBe(4);
    expect(r.signedIn).toBe(true);
  });

  it("someone else signed in: saved beside them, not signed in; says who is", async () => {
    const { acc, s, card } = await setup(ALICE, {
      direct: [["NEWW#002", 300]],
      card: { "slippwii/user.json": BOB, "slippwii/direct-codes.bin": history("BOBS#999") },
    });
    const r = await addAccountToCard(acc, card);
    expect(read(path.join(s, "user.json")).toString()).toBe(BOB);
    expect(read(path.join(s, "direct-codes.bin")).equals(history("BOBS#999"))).toBe(true);
    expect(read(path.join(s, "accounts/ALIC-123.json")).toString()).toBe(ALICE);
    expect(read(path.join(s, "accounts/ALIC-123.direct.bin")).equals(history("NEWW#002"))).toBe(true);
    expect(r.otherSignedIn).toBe("Bob (BOBB#456)");
  });

  it("the account signed in, again: the PC's codes after the Wii's, no repeats, 8 at most", async () => {
    const pc: [string, number][] = [
      ...Array.from({ length: 10 }, (_, i) => [`PCPC#${String(i).padStart(3, "0")}`, 1000 - i] as [string, number]),
      ["WIII#002", 5000],
    ];
    const { acc, s, card } = await setup(ALICE, {
      direct: pc,
      card: { "slippwii/user.json": ALICE, "slippwii/direct-codes.bin": history("WIII#001", "WIII#002") },
    });
    await addAccountToCard(acc, card);
    const expected = history(
      "WIII#001",
      "WIII#002",
      ...Array.from({ length: 6 }, (_, i) => `PCPC#${String(i).padStart(3, "0")}`),
    );
    expect(read(path.join(s, "direct-codes.bin")).equals(expected)).toBe(true);
  });

  it("an account saved already: its file is updated, not a second one made", async () => {
    const { acc, s, card } = await setup(ALICE, { card: { "slippwii/accounts/alice-from-wii.json": ALICE } });
    await addAccountToCard(acc, card);
    expect(fs.readdirSync(path.join(s, "accounts")).sort()).toEqual(["alice-from-wii.json"]);
  });

  it("a damaged direct-codes.json on the PC: the account still copied, its codes left out", async () => {
    const { acc, s, card } = await setup(ALICE, { direct: "{not json" });
    const r = await addAccountToCard(acc, card);
    expect(read(path.join(s, "user.json")).toString()).toBe(ALICE);
    expect(fs.existsSync(path.join(s, "direct-codes.bin"))).toBe(false);
    expect(r.unreadable).toEqual(["direct-codes.json"]);
  });

  it("never leaves a half-written file (.new) behind", async () => {
    const { acc, s, card } = await setup(ALICE);
    await addAccountToCard(acc, card);
    const all = fs.readdirSync(s, { recursive: true }).map(String);
    expect(all.some((f) => f.endsWith(".new"))).toBe(false);
  });
});

describe("finding Slippi's login", () => {
  it("looks where Slippi keeps it on each OS", () => {
    expect(slippiAccountPaths("darwin", "/Users/x")[0]).toBe(
      "/Users/x/Library/Application Support/com.project-slippi.dolphin/Slippi/user.json",
    );
    expect(slippiAccountPaths("win32", "C:\\\\Users\\\\x", { APPDATA: "C:\\\\AppData" })[0]).toContain(
      "Slippi Launcher",
    );
    expect(slippiAccountPaths("linux", "/home/x", {})[0]).toBe("/home/x/.config/SlippiOnline/Slippi/user.json");
  });

  it("returns no play key, and each account once", async () => {
    const a = path.join(tmp, "a.json");
    await fs.promises.writeFile(a, ALICE);
    const found = await findSlippiAccounts([a, a, path.join(tmp, "missing.json")]);
    expect(found.length).toBe(1);
    expect(JSON.stringify(found)).not.toContain("key-");
  });
});
