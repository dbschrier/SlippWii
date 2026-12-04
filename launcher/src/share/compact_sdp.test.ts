import { describe, expect, it } from "vitest";

import { decodeCode, encodeCode } from "./codes";
import { packSdp, unpackSdp } from "./compact_sdp";

// (an offer as Electron makes it for a data channel, its addresses made up)
const OFFER = [
  "v=0",
  "o=- 807220548531298874 2 IN IP4 127.0.0.1",
  "s=-",
  "t=0 0",
  "a=group:BUNDLE 0",
  "a=extmap-allow-mixed",
  "a=msid-semantic: WMS",
  "m=application 49239 UDP/DTLS/SCTP webrtc-datachannel",
  "c=IN IP4 203.0.113.7",
  "a=candidate:2677363277 1 udp 2122260223 192.168.2.253 49239 typ host generation 0 network-id 1 network-cost 10",
  "a=candidate:9 1 udp 2122197247 2001:db8::1:2 49240 typ host generation 0 network-id 2",
  "a=candidate:1583023367 1 udp 1686052607 203.0.113.7 49239 typ srflx raddr 192.168.2.253 rport 49239 generation 0 network-id 1 network-cost 10",
  "a=candidate:1631553241 1 tcp 1518280447 192.168.2.253 9 typ host tcptype active generation 0 network-id 1 network-cost 10",
  "a=ice-ufrag:7LCC",
  "a=ice-pwd:aB3dEf6hIj9kLm2nOp5qRs8t",
  "a=ice-options:trickle",
  "a=fingerprint:sha-256 E3:38:DF:35:B9:D0:ED:94:8C:3E:A9:A0:2A:A8:8E:83:7F:9B:7E:00:6E:B7:23:B4:19:F1:BA:1A:C8:54:50:FF",
  "a=setup:actpass",
  "a=mid:0",
  "a=sctp-port:5000",
  "a=max-message-size:262144",
  "",
].join("\r\n");

const get = (sdp: string, key: string) =>
  sdp
    .split("\r\n")
    .filter((l) => l.startsWith(`a=${key}`))
    .map((l) => l.split(":").slice(1).join(":"));

describe("compact SDP", () => {
  it("keeps everything connecting needs, and drops the TCP candidate", () => {
    const { sdp, name } = unpackSdp(packSdp(OFFER, "SchrierWII")!, "offer");
    expect(name).toBe("SchrierWII");
    for (const key of ["ice-ufrag", "ice-pwd", "fingerprint", "setup", "sctp-port", "max-message-size"]) {
      expect(get(sdp, key)).toEqual(get(OFFER, key));
    }
    const where = (s: string) =>
      get(s, "candidate")
        .map((c) => c.split(" "))
        .map((f) => `${f[4]} ${f[5]} ${f[7]}`);
    expect(where(sdp)).toEqual([
      "192.168.2.253 49239 host",
      "2001:db8:0:0:0:0:1:2 49240 host",
      "203.0.113.7 49239 srflx",
    ]);
  });

  it("is about 125 characters as a code, against about 710 before", async () => {
    const code = await encodeCode("share", { type: "offer", sdp: OFFER }, "SchrierWII");
    expect(code.startsWith("SWS2.")).toBe(true);
    expect(code.length).toBeLessThan(160);
    expect((await decodeCode("share", code)).name).toBe("SchrierWII");
  });

  it("an answer's role comes back as it was", async () => {
    const answer = OFFER.replace("a=setup:actpass", "a=setup:active");
    const back = await decodeCode("join", await encodeCode("join", { type: "answer", sdp: answer }));
    expect(back.type).toBe("answer");
    expect(get(back.sdp, "setup")).toEqual(["active"]);
  });

  it("gives null for what it can't hold, so the long form is written", () => {
    expect(packSdp(OFFER.replace("sha-256", "sha-1"))).toBeNull();
    expect(
      packSdp(
        OFFER.split("\r\n")
          .filter((l) => !l.includes(" udp "))
          .join("\r\n"),
      ),
    ).toBeNull();
  });

  it("refuses a damaged code", async () => {
    const code = await encodeCode("share", { type: "offer", sdp: OFFER });
    await expect(decodeCode("share", code.slice(0, code.length - 8))).rejects.toThrow(/incomplete/);
  });

  it("finds the code in whatever a chat app copied around it", async () => {
    const code = await encodeCode("share", { type: "offer", sdp: OFFER }, "StationWii");
    const long = await encodeCode("share", { type: "offer", sdp: OFFER }, "StationWii", true);
    const broken = (c: string) => c.slice(0, 40) + "\n" + c.slice(40, 90) + "\r\n" + c.slice(90);
    for (const c of [code, long]) {
      for (const text of [
        c,
        `  ${c}  `,
        `here's my code: ${c}`,
        "`" + c + "`",
        `"${c}"`,
        `${c} thanks!`,
        `${c}\nlet me know when you're in`,
        broken(c),
        `ok:\n${broken(c)}\nthanks`,
      ]) {
        const got = await decodeCode("share", text);
        expect(got.name).toBe("StationWii");
        expect(got.short).toBe(c === code);
      }
    }
  });

  it("says when a code of the other kind, or none, was pasted", async () => {
    const reply = await encodeCode("join", { type: "answer", sdp: OFFER.replace("actpass", "active") });
    await expect(decodeCode("share", reply)).rejects.toThrow(/reply, not an invite/);
    await expect(decodeCode("join", "hello")).rejects.toThrow(/No reply in that/);
  });
});
