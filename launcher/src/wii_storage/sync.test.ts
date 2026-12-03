import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { WiiFileClient } from "./client";
import { FakeWii } from "./fake_wii";
import { crc32, decodeReply, encodeRequest, RequestKind, WiiFolder } from "./protocol";
import {
  deleteFromWii,
  ensureWiiFolder,
  fileStates,
  moveToComputer,
  syncFolder,
  wiiFolderName,
  withRetries,
} from "./sync";
import { LOGS_FOLDER } from "./layout";

const replay = (n: number, fill: number) => Buffer.alloc(n, fill);
const MAC = "00:22:4c:00:4b:76";

let wii: FakeWii;
let client: WiiFileClient;
let root: string;

beforeEach(async () => {
  wii = new FakeWii();
  wii.files[WiiFolder.REPLAYS].set("Game_A.slp", replay(40000, 1));
  wii.files[WiiFolder.REPLAYS].set("Game_B.slp", replay(70000, 2));
  wii.files[WiiFolder.LOGS].set("desync-1.txt", Buffer.from("a report"));
  const port = await wii.start();
  client = new WiiFileClient("127.0.0.1", { port, busyRetryMs: 5 });
  await client.connect();
  root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "slippwii-storage-"));
});

afterEach(async () => {
  client.close();
  await wii.stop();
  await fs.promises.rm(root, { recursive: true, force: true });
});

describe("protocol", () => {
  it("writes a request as the Wii reads it", () => {
    const b = encodeRequest(RequestKind.READ, WiiFolder.REPLAYS, 0x010203, "a.slp");
    expect([...b]).toEqual([0, 0, 0, 12, 11, 0, 0, 1, 2, 3, 5, 0x61, 0x2e, 0x73, 0x6c, 0x70]);
  });

  it("reads a list reply as the Wii writes it (the kernel's test_fileserve_wire bytes)", () => {
    // kind 10, ok, logs, number 0, no name; total 1, here 1: "desync-1.txt", 17 bytes, no flags
    const name = Buffer.from("desync-1.txt");
    const body = Buffer.concat([
      Buffer.from([10, 0, 1, 0, 0, 0, 0, 0]),
      Buffer.from([0, 0, 0, 1, 1, name.length]),
      name,
      Buffer.from([0, 0, 0, 17, 0]),
    ]);
    const r = decodeReply(body);
    expect(r).toEqual({
      kind: 10,
      status: 0,
      total: 1,
      entries: [{ name: "desync-1.txt", size: 17, inProgress: false }],
    });
  });

  it("refuses a name too long for the Wii", () => {
    expect(() => encodeRequest(RequestKind.READ, WiiFolder.REPLAYS, 0, "a".repeat(64) + ".slp")).toThrow();
  });
});

describe("a Wii's folder", () => {
  it("is named by the Wii's name and the end of its address", () => {
    expect(wiiFolderName({ name: "SchrierWII", mac: MAC })).toBe("SchrierWII-004B76");
    expect(wiiFolderName({ name: "Setup 4 / Stream", mac: MAC })).toBe("Setup-4-Stream-004B76");
    expect(wiiFolderName({ mac: MAC })).toBe("Wii-004B76");
    expect(() => wiiFolderName({ name: "x", mac: "nope" })).toThrow();
  });

  it("is never made for a Wii the launcher has not connected to", async () => {
    await expect(ensureWiiFolder(root, { name: "Found", mac: MAC }, false)).rejects.toThrow();
    expect(await fs.promises.readdir(root)).toEqual([]);
  });

  it("is the same folder after the Wii is renamed (found by its address)", async () => {
    const first = await ensureWiiFolder(root, { name: "SchrierWII", mac: MAC }, true);
    const renamed = await ensureWiiFolder(root, { name: "Setup 4", mac: MAC }, true);
    expect(renamed).toBe(first);
    const other = await ensureWiiFolder(root, { name: "SchrierWII", mac: "00:22:4c:00:00:01" }, true);
    expect(other).not.toBe(first);
  });

  it("is made, with its logs folder, once connected", async () => {
    const dir = await ensureWiiFolder(root, { name: "SchrierWII", mac: MAC }, true);
    expect(fs.existsSync(path.join(dir, LOGS_FOLDER))).toBe(true);
  });
});

describe("sync", () => {
  it("brings every file whole, then has nothing more to do", async () => {
    const dir = await ensureWiiFolder(root, { name: "W", mac: MAC }, true);
    const first = await syncFolder(client, WiiFolder.REPLAYS, dir);
    expect(first.downloaded.sort()).toEqual(["Game_A.slp", "Game_B.slp"]);
    expect(fs.readFileSync(path.join(dir, "Game_B.slp")).equals(replay(70000, 2))).toBe(true);
    const again = await syncFolder(client, WiiFolder.REPLAYS, dir);
    expect(again.downloaded).toEqual([]);
    expect(again.alreadyHere.length).toBe(2);
    const logs = await syncFolder(client, WiiFolder.LOGS, path.join(dir, "logs"));
    expect(logs.downloaded).toEqual(["desync-1.txt"]);
  });

  it("leaves the game being played for the next sync", async () => {
    wii.writing = "Game_B.slp";
    const dir = await ensureWiiFolder(root, { name: "W", mac: MAC }, true);
    const r = await syncFolder(client, WiiFolder.REPLAYS, dir);
    expect(r.inProgress).toEqual(["Game_B.slp"]);
    expect(fs.existsSync(path.join(dir, "Game_B.slp"))).toBe(false);
    wii.writing = null;
    expect((await syncFolder(client, WiiFolder.REPLAYS, dir)).downloaded).toEqual(["Game_B.slp"]);
  });

  it("continues a file after the connection drops part-way, from where it stopped", async () => {
    const dir = await ensureWiiFolder(root, { name: "W", mac: MAC }, true);
    wii.dropAfterBytes = 40000 + 20000; // Game_A whole, then part of Game_B
    await expect(syncFolder(client, WiiFolder.REPLAYS, dir)).rejects.toThrow();
    const part = path.join(dir, "Game_B.slp.part");
    expect(fs.existsSync(part)).toBe(true);
    expect(fs.existsSync(path.join(dir, "Game_B.slp"))).toBe(false);
    const states = await fileStates(
      await (async () => {
        client = new WiiFileClient("127.0.0.1", { port: wii.port, busyRetryMs: 5 });
        await client.connect();
        return client.list(WiiFolder.REPLAYS);
      })(),
      dir,
    );
    expect(states.find((s) => s.entry.name === "Game_B.slp")?.state).toBe("partial");
    const before = fs.statSync(part).size;
    wii.requests = [];
    const r = await syncFolder(client, WiiFolder.REPLAYS, dir);
    expect(r.downloaded).toEqual(["Game_B.slp"]);
    expect(wii.requests.find((q) => q.kind === RequestKind.READ)?.num).toBe(before);
    expect(fs.readFileSync(path.join(dir, "Game_B.slp")).equals(replay(70000, 2))).toBe(true);
  });

  it("asks for several pieces at once, and the file comes out exact", async () => {
    const dir = await ensureWiiFolder(root, { name: "W", mac: MAC }, true);
    wii.files[WiiFolder.REPLAYS].set("Game_C.slp", Buffer.from(Array.from({ length: 200000 }, (_, i) => i % 251)));
    await syncFolder(client, WiiFolder.REPLAYS, dir);
    expect(fs.readFileSync(path.join(dir, "Game_C.slp")).equals(wii.files[WiiFolder.REPLAYS].get("Game_C.slp")!)).toBe(
      true,
    );
  });

  it("takes smaller pieces than asked (a Wii pacing a match) and still gets the file exact", async () => {
    const dir = await ensureWiiFolder(root, { name: "W", mac: MAC }, true);
    wii.readMost = 4096;
    wii.files[WiiFolder.REPLAYS].set("Game_C.slp", Buffer.from(Array.from({ length: 50000 }, (_, i) => i % 249)));
    await syncFolder(client, WiiFolder.REPLAYS, dir);
    expect(fs.readFileSync(path.join(dir, "Game_C.slp")).equals(wii.files[WiiFolder.REPLAYS].get("Game_C.slp")!)).toBe(
      true,
    );
    expect(fs.readFileSync(path.join(dir, "Game_B.slp")).equals(replay(70000, 2))).toBe(true);
  });

  it("waits out a busy Wii (a match) and goes on", async () => {
    const dir = await ensureWiiFolder(root, { name: "W", mac: MAC }, true);
    wii.busy = 5;
    const r = await syncFolder(client, WiiFolder.REPLAYS, dir);
    expect(r.downloaded.length).toBe(2);
  });
});

describe("move and delete", () => {
  it("moves: deletes the Wii's copy only once the copy here is whole", async () => {
    const dir = await ensureWiiFolder(root, { name: "W", mac: MAC }, true);
    const r = await moveToComputer(client, WiiFolder.REPLAYS, ["Game_A.slp"], dir);
    expect(r.moved).toEqual(["Game_A.slp"]);
    expect(fs.statSync(path.join(dir, "Game_A.slp")).size).toBe(40000);
    expect(wii.files[WiiFolder.REPLAYS].has("Game_A.slp")).toBe(false);
    expect(wii.files[WiiFolder.REPLAYS].has("Game_B.slp")).toBe(true);
  });

  it("never deletes the Wii's file over a copy that differs: fetches it again first", async () => {
    const dir = await ensureWiiFolder(root, { name: "W", mac: MAC }, true);
    // a copy here of the right size but wrong bytes (a bad disk, an older file of the same name)
    fs.writeFileSync(path.join(dir, "Game_A.slp"), replay(40000, 9));
    const r = await moveToComputer(client, WiiFolder.REPLAYS, ["Game_A.slp"], dir);
    expect(r.moved).toEqual(["Game_A.slp"]);
    expect(fs.readFileSync(path.join(dir, "Game_A.slp")).equals(replay(40000, 1))).toBe(true);
  });

  it("keeps the Wii's file when the copy still differs after fetching it again", async () => {
    const dir = await ensureWiiFolder(root, { name: "W", mac: MAC }, true);
    const real = wii.files[WiiFolder.REPLAYS].get("Game_A.slp")!;
    // the Wii's check says one thing, its reads another (a card returning bad data)
    const orig = (wii as any).answer.bind(wii);
    (wii as any).answer = (body: Buffer) => {
      if (body[0] === RequestKind.READ) {
        wii.files[WiiFolder.REPLAYS].set("Game_A.slp", replay(40000, 7));
        const out = orig(body);
        wii.files[WiiFolder.REPLAYS].set("Game_A.slp", real);
        return out;
      }
      return orig(body);
    };
    const r = await moveToComputer(client, WiiFolder.REPLAYS, ["Game_A.slp"], dir);
    expect(r.moved).toEqual([]);
    expect(r.kept[0].reason).toMatch(/does not match/);
    expect(wii.files[WiiFolder.REPLAYS].has("Game_A.slp")).toBe(true);
  });

  it("computes CRC-32 as zlib (and the Wii) does", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
    expect(crc32(Buffer.from("56789"), crc32(Buffer.from("1234")))).toBe(0xcbf43926);
  });

  it("never moves the game being played", async () => {
    wii.writing = "Game_B.slp";
    const dir = await ensureWiiFolder(root, { name: "W", mac: MAC }, true);
    const r = await moveToComputer(client, WiiFolder.REPLAYS, ["Game_B.slp"], dir);
    expect(r.moved).toEqual([]);
    expect(r.kept[0].reason).toMatch(/being played/);
    expect(wii.files[WiiFolder.REPLAYS].has("Game_B.slp")).toBe(true);
  });

  it("keeps the Wii's copy when the download is cut off", async () => {
    const dir = await ensureWiiFolder(root, { name: "W", mac: MAC }, true);
    wii.dropAfterBytes = 30000;
    const r = await moveToComputer(client, WiiFolder.REPLAYS, ["Game_B.slp"], dir);
    expect(r.moved).toEqual([]);
    expect(wii.files[WiiFolder.REPLAYS].has("Game_B.slp")).toBe(true);
  });

  it("deletes what was chosen, and says what it could not", async () => {
    const r = await deleteFromWii(client, WiiFolder.REPLAYS, ["Game_A.slp", "Game_missing.slp", "../user.json"]);
    expect(r.deleted).toEqual(["Game_A.slp"]);
    expect(r.kept.map((k) => k.name)).toEqual(["Game_missing.slp", "../user.json"]);
  });

  it("reads the card's free space", async () => {
    expect(await client.space(WiiFolder.REPLAYS)).toEqual({ freeBytes: 946976 * 1024, totalBytes: 1920704 * 1024 });
  });
});

describe("the connection", () => {
  it("stays open while idle (no request, no time limit)", async () => {
    const idle = new WiiFileClient("127.0.0.1", { port: wii.port, timeoutMs: 100 });
    await idle.connect();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(idle.connected).toBe(true);
    expect((await idle.list(WiiFolder.REPLAYS)).length).toBe(2);
    idle.close();
  });
});

describe("a Wii without the file service", () => {
  it("says to update SlippWii, not a raw connection error", async () => {
    const net = await import("net");
    const probe = net.createServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = (probe.address() as { port: number }).port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    const old = new WiiFileClient("127.0.0.1", { port });
    await expect(old.connect()).rejects.toThrow(/update SlippWii/);
  });
});

describe("withRetries", () => {
  it("goes again after a hang-up, waiting longer each time, and gives the result", async () => {
    const waits: number[] = [];
    let calls = 0;
    const r = await withRetries(
      async () => {
        calls++;
        if (calls < 3) {
          throw new Error("The Wii hung up");
        }
        return "copied";
      },
      4,
      async (ms) => void waits.push(ms),
    );
    expect(r).toBe("copied");
    expect(waits).toEqual([2000, 4000]);
  });

  it("gives up after the last try, with the Wii's error", async () => {
    await expect(
      withRetries(
        async () => {
          throw new Error("The Wii hung up");
        },
        3,
        async () => undefined,
      ),
    ).rejects.toThrow("hung up");
  });
});
