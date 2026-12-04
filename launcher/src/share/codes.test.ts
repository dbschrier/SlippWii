import { describe, expect, it } from "vitest";

import { codeKindOf, decodeCode, encodeCode } from "./codes";
import { delayMs, packChunk, parseControl, unpackChunk } from "./protocol";

const SDP = "v=0\r\no=- 4611731400430051336 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\na=group:BUNDLE 0\r\n".repeat(8);

describe("codes", () => {
  it("round-trips a connection description, shorter than the description", async () => {
    const code = await encodeCode("share", { type: "offer", sdp: SDP });
    expect(code.startsWith("SWS1.")).toBe(true);
    expect(code.length).toBeLessThan(SDP.length);
    expect(code).toMatch(/^[A-Za-z0-9._-]+$/); // (pastes anywhere)
    expect(await decodeCode("share", code)).toEqual({ type: "offer", sdp: SDP, short: false });
  });

  it("tolerates spaces and line breaks a chat app added", async () => {
    const code = await encodeCode("join", { type: "answer", sdp: SDP });
    const mangled = code.slice(0, 20) + "\n  " + code.slice(20);
    expect((await decodeCode("join", mangled)).sdp).toBe(SDP);
  });

  it("says which code is wanted, and when one is cut short", async () => {
    const code = await encodeCode("share", { type: "offer", sdp: SDP });
    await expect(decodeCode("join", code)).rejects.toThrow(/not a reply/);
    await expect(decodeCode("share", code.slice(0, code.length / 2))).rejects.toThrow(/incomplete/);
  });
});

describe("the Wii's name in an invite", () => {
  it("travels in the invite, cleaned of anything odd", async () => {
    const code = await encodeCode("share", { type: "offer", sdp: SDP }, "SchrierWII<script>");
    expect((await decodeCode("share", code)).name).toBe("SchrierWIIscript");
    expect(codeKindOf(code)).toBe("share");
    expect(codeKindOf("  SWJ1.abc")).toBe("join");
    expect(codeKindOf("hello")).toBeNull();
  });
});

describe("protocol", () => {
  it("packs a piece with its offset", () => {
    const { offset, bytes } = unpackChunk(packChunk(123456, new Uint8Array([1, 2, 3])));
    expect(offset).toBe(123456);
    expect([...bytes]).toEqual([1, 2, 3]);
  });

  it("takes only its own control messages, and safe file names", () => {
    expect(parseControl('{"t":"game","name":"Game_1.slp"}')).toEqual({ t: "game", name: "Game_1.slp" });
    expect(parseControl('{"t":"game","name":"../../evil"}')).toBeNull();
    expect(parseControl('{"t":"end"}')).toEqual({ t: "end" });
    expect(parseControl("not json")).toBeNull();
    expect(parseControl('{"t":"bye","reason":"wii"}')).toEqual({ t: "bye", reason: "wii" });
    expect(parseControl('{"t":"bye","reason":"whatever"}')).toEqual({ t: "bye", reason: "stopped" });
  });
});

describe("delay messages", () => {
  it("reads a ping and a pong, and leaves out what isn't a number", () => {
    expect(parseControl(JSON.stringify({ t: "ping", at: 1234.5, game: "Game_1.slp", frame: 900, rtt: 80 }))).toEqual({
      t: "ping",
      at: 1234.5,
      game: "Game_1.slp",
      frame: 900,
      rtt: 80,
    });
    expect(parseControl(JSON.stringify({ t: "ping", at: 1, game: "../x", frame: "9" }))).toEqual({
      t: "ping",
      at: 1,
      game: null,
      frame: null,
      rtt: null,
    });
    expect(parseControl(JSON.stringify({ t: "pong", at: 1234.5, behind: 6 }))).toEqual({
      t: "pong",
      at: 1234.5,
      behind: 6,
    });
    expect(parseControl(JSON.stringify({ t: "ping" }))).toBeNull();
  });

  it("is frames behind plus half the round trip", () => {
    expect(delayMs(6, 80)).toBeCloseTo(140, 5); // (6 frames = 100 ms, + 40 ms)
    expect(delayMs(0, null)).toBe(0);
    expect(delayMs(-3, 20)).toBe(10); // (never ahead)
    expect(delayMs(null, 80)).toBeNull();
  });
});
