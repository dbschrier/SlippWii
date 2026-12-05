import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CardWriteError, cardWriteMessage, writeOver } from "./card_write";

let card: string;
beforeEach(async () => {
  card = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sw-cw-"));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.promises.rm(card, { recursive: true, force: true });
});

const refused = (code: string) => Object.assign(new Error(`${code}: operation not permitted`), { code });

describe("writeOver", () => {
  it("writes a file whole, making its folder, and leaves no .new behind", async () => {
    const f = path.join(card, "apps", "SlippWii", "boot.dol");
    await writeOver(f, Buffer.from("NEW"), card);
    expect(fs.readFileSync(f, "utf8")).toBe("NEW");
    expect(fs.existsSync(f + ".new")).toBe(false);
  });

  it("replaces a read-only file, and a read-only .new left from before", async () => {
    const f = path.join(card, "boot.dol");
    fs.writeFileSync(f, "OLD");
    fs.chmodSync(f, 0o444);
    fs.writeFileSync(f + ".new", "HALF");
    fs.chmodSync(f + ".new", 0o444);
    await writeOver(f, Buffer.from("NEW"), card);
    expect(fs.readFileSync(f, "utf8")).toBe("NEW");
  });

  it("tries again when Windows refuses the rename for a moment (an antivirus scanning it)", async () => {
    const f = path.join(card, "boot.dol");
    fs.writeFileSync(f, "OLD");
    const real = fs.promises.rename.bind(fs.promises);
    let refusals = 2;
    const spy = vi.spyOn(fs.promises, "rename").mockImplementation(async (a, b) => {
      if (refusals-- > 0) {
        throw refused("EPERM");
      }
      return real(a, b);
    });
    await writeOver(f, Buffer.from("NEW"), card);
    expect(spy).toHaveBeenCalledTimes(3);
    expect(fs.readFileSync(f, "utf8")).toBe("NEW");
  });

  it("copies over it when the rename is never allowed", async () => {
    const f = path.join(card, "boot.dol");
    fs.writeFileSync(f, "OLD");
    vi.spyOn(fs.promises, "rename").mockRejectedValue(refused("EPERM"));
    await writeOver(f, Buffer.from("NEW"), card);
    expect(fs.readFileSync(f, "utf8")).toBe("NEW");
    expect(fs.existsSync(f + ".new")).toBe(false);
  }, 10000);

  it("says plainly when the card can't be written at all", async () => {
    vi.spyOn(fs.promises, "writeFile").mockRejectedValue(refused("EPERM"));
    const f = path.join(card, "apps", "SlippWii", "boot.dol");
    await expect(writeOver(f, Buffer.from("NEW"), card)).rejects.toThrow(CardWriteError);
    await expect(writeOver(f, Buffer.from("NEW"), card)).rejects.toThrow(/apps\/SlippWii\/boot\.dol.*lock switch/);
  });
});

describe("cardWriteMessage", () => {
  it("names the file from the card's top and says what to do", () => {
    const f = path.join(card, "slippwii", "user.json");
    expect(cardWriteMessage(refused("EROFS"), f, card)).toMatch(/^The drive is read-only, so slippwii\/user\.json/);
    expect(cardWriteMessage(refused("ENOSPC"), f, card)).toMatch(/full/);
    expect(cardWriteMessage(refused("EACCES"), f, card)).toMatch(/lock switch.*Close any window/);
  });
});
