import { describe, expect, it } from "vitest";

import { consoleNickname, MENU_COMMAND, slippWiiPart } from "./console_nickname";

const announcement = (name: Buffer) => {
  const msg = Buffer.alloc(48);
  msg.write("SLIP_READY", 0, "ascii");
  name.copy(msg, 16, 0, Math.min(name.length, 32));
  return msg;
};

describe("consoleNickname", () => {
  it("reads the name up to its first zero", () => {
    expect(consoleNickname(announcement(Buffer.from("SchrierWII", "ascii")))).toBe("SchrierWII");
  });

  it("keeps only printable ASCII, so no stray bytes show as another script", () => {
    expect(consoleNickname(announcement(Buffer.from([0x53, 0x57, 0xe4, 0xb8, 0xad, 0x01, 0x69])))).toBe("SWi");
  });

  it("gives undefined for an empty or unprintable name (the address is shown instead)", () => {
    expect(consoleNickname(announcement(Buffer.alloc(0)))).toBeUndefined();
    expect(consoleNickname(announcement(Buffer.from([0xff, 0xfe, 0x80])))).toBeUndefined();
  });

  it("takes all 32 bytes of a name with no zero", () => {
    expect(consoleNickname(announcement(Buffer.from("A".repeat(40), "ascii")))).toBe("A".repeat(32));
  });
});

const withPart = (command: string, files: number, state: number, version: string) => {
  const msg = Buffer.alloc(69);
  msg.write(command, 0, "ascii");
  msg.write("SchrierWII", 16, "ascii");
  msg.write("SLPWII", 48, "ascii");
  msg[54] = 1;
  msg[55] = files;
  msg[56] = state;
  msg.write(version, 57, "ascii");
  return msg;
};

describe("slippWiiPart", () => {
  it("reads the version, the file service and where the Wii is", () => {
    expect(slippWiiPart(withPart("SLIP_READY", 1, 3, "1.9.0"))).toEqual({ version: "1.9.0", files: 1, state: "match" });
    expect(slippWiiPart(withPart(MENU_COMMAND, 1, 1, "1.9.0"))?.state).toBe("menu");
  });
  it("is undefined for Slippi Nintendont's (or an older SlippWii's) 48 bytes", () => {
    expect(slippWiiPart(announcement(Buffer.from("SchrierWII")))).toBeUndefined();
  });
  it("is undefined for an unknown state or format", () => {
    expect(slippWiiPart(withPart("SLIP_READY", 1, 9, "1.9.0"))).toBeUndefined();
    const m = withPart("SLIP_READY", 1, 2, "1.9.0");
    m[54] = 0;
    expect(slippWiiPart(m)).toBeUndefined();
  });
});
