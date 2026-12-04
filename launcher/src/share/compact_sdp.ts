/**
 * A data channel's connection description (SDP) in about 90 bytes instead of about 850 characters:
 * only what the other side needs to reach this one and to know it is this one; the rest of the SDP
 * is the same for every SlippWii share and is written back by unpackSdp.
 *
 *   flags (1)        bits 0-1 the DTLS role (actpass, active, passive), bit 2 a name follows,
 *                    bit 3 the SCTP port and largest message follow (else 5000 and 262144)
 *   ice-ufrag        length (1), the characters
 *   ice-pwd          length (1), the characters
 *   fingerprint (32) the SHA-256 of this side's certificate: what keeps anyone between the two out
 *   [sctp-port (2), max-message-size (4)]
 *   candidates       count (1), then each: kind (1: bits 0-1 host, srflx, prflx, relay; bit 2
 *                    IPv6), the address (4 or 16), the port (2). UDP only: the TCP candidate a
 *                    browser adds ("tcptype active", port 9) can't be connected to, so it is left out
 *   [name]           length (1), UTF-8: the Wii's, in an invite
 *
 * A description it can't hold (another fingerprint hash, a host name for an address, no UDP
 * candidate) gives null: the caller writes the long form instead. Numbers are big-endian.
 */

const ROLES = ["actpass", "active", "passive"] as const;
const TYPES = ["host", "srflx", "prflx", "relay"] as const;
/** each type's usual priority, as a browser gives it (only the order matters) */
const PRIORITY: Record<(typeof TYPES)[number], number> = {
  host: 2122260223,
  srflx: 1686052607,
  prflx: 1845501695,
  relay: 41885439,
};
const SCTP_PORT = 5000;
const MAX_MESSAGE = 262144;
const FLAG_NAME = 4;
const FLAG_SCTP = 8;

const line = (sdp: string, key: string) =>
  sdp
    .split(/\r?\n/)
    .find((l) => l.startsWith(`a=${key}:`))
    ?.slice(key.length + 3)
    .trim();

function ipv4(s: string): number[] | null {
  const p = s.split(".").map(Number);
  return p.length === 4 && p.every((n, i) => Number.isInteger(n) && n >= 0 && n <= 255 && s.split(".")[i] !== "")
    ? p
    : null;
}

function ipv6(s: string): number[] | null {
  if (!/^[0-9a-f:]+$/i.test(s) || !s.includes(":")) {
    return null;
  }
  const [head, tail = ""] = s.split("::");
  const h = head ? head.split(":") : [];
  const t = s.includes("::") ? (tail ? tail.split(":") : []) : [];
  if (!s.includes("::") && h.length !== 8) {
    return null;
  }
  const groups = [...h, ...Array(8 - h.length - t.length).fill("0"), ...t];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) {
    return null;
  }
  return groups.flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255]);
}

const ipv6Text = (b: Uint8Array) =>
  Array.from({ length: 8 }, (_, i) => ((b[i * 2] << 8) | b[i * 2 + 1]).toString(16)).join(":");

export function packSdp(sdp: string, name?: string): Uint8Array | null {
  const ufrag = line(sdp, "ice-ufrag");
  const pwd = line(sdp, "ice-pwd");
  const fp = line(sdp, "fingerprint");
  const role = ROLES.indexOf((line(sdp, "setup") ?? "") as (typeof ROLES)[number]);
  if (!ufrag || !pwd || !fp || role < 0 || ufrag.length > 255 || pwd.length > 255) {
    return null;
  }
  const [hash, hex] = fp.split(" ");
  const fingerprint = hex?.split(":").map((h) => parseInt(h, 16));
  if (hash.toLowerCase() !== "sha-256" || fingerprint?.length !== 32 || fingerprint.some((n) => !(n >= 0))) {
    return null;
  }
  const sctp = Number(line(sdp, "sctp-port") ?? SCTP_PORT);
  const maxMessage = Number(line(sdp, "max-message-size") ?? MAX_MESSAGE);

  const candidates: number[][] = [];
  for (const l of sdp.split(/\r?\n/).filter((x) => x.startsWith("a=candidate:"))) {
    // a=candidate:<foundation> <component> <protocol> <priority> <address> <port> typ <type> ...
    const f = l.slice(12).split(" ");
    const type = TYPES.indexOf(f[7] as (typeof TYPES)[number]);
    if (f[1] !== "1" || f[2].toLowerCase() !== "udp" || f[6] !== "typ" || type < 0) {
      continue;
    }
    const port = Number(f[5]);
    const v4 = ipv4(f[4]);
    const v6 = v4 ? null : ipv6(f[4]);
    if ((!v4 && !v6) || !(port > 0 && port < 65536)) {
      continue; // (a host name, e.g. a browser hiding its address: not kept)
    }
    candidates.push([type | (v6 ? 4 : 0), ...(v4 ?? v6!), port >> 8, port & 255]);
  }
  if (!candidates.length || candidates.length > 255) {
    return null;
  }

  const nameBytes = name ? new TextEncoder().encode(name).slice(0, 64) : null;
  const custom = sctp !== SCTP_PORT || maxMessage !== MAX_MESSAGE;
  const out: number[] = [role | (nameBytes ? FLAG_NAME : 0) | (custom ? FLAG_SCTP : 0)];
  const text = (s: string) => out.push(s.length, ...Array.from(s, (c) => c.charCodeAt(0) & 255));
  text(ufrag);
  text(pwd);
  out.push(...fingerprint);
  if (custom) {
    out.push(
      sctp >> 8,
      sctp & 255,
      (maxMessage >>> 24) & 255,
      (maxMessage >> 16) & 255,
      (maxMessage >> 8) & 255,
      maxMessage & 255,
    );
  }
  out.push(candidates.length, ...candidates.flat());
  if (nameBytes) {
    out.push(nameBytes.length, ...nameBytes);
  }
  return Uint8Array.from(out);
}

/** The bytes back into an SDP a browser takes, of `type` (offer or answer); throws on damage */
export function unpackSdp(bytes: Uint8Array, type: "offer" | "answer"): { sdp: string; name?: string } {
  let i = 0;
  const take = (n: number) => {
    if (i + n > bytes.length) {
      throw new Error("short");
    }
    const b = bytes.subarray(i, i + n);
    i += n;
    return b;
  };
  const text = () => String.fromCharCode(...take(take(1)[0]));
  const flags = take(1)[0];
  const role = ROLES[flags & 3];
  if (!role) {
    throw new Error("role");
  }
  const ufrag = text();
  const pwd = text();
  const fp = Array.from(take(32), (b) => b.toString(16).toUpperCase().padStart(2, "0")).join(":");
  let sctp = SCTP_PORT;
  let maxMessage = MAX_MESSAGE;
  if (flags & FLAG_SCTP) {
    const b = take(6);
    sctp = (b[0] << 8) | b[1];
    maxMessage = ((b[2] << 24) >>> 0) + (b[3] << 16) + (b[4] << 8) + b[5];
  }
  const count = take(1)[0];
  const candidates: string[] = [];
  for (let n = 0; n < count; n++) {
    const kind = take(1)[0];
    const t = TYPES[kind & 3];
    const addr = kind & 4 ? ipv6Text(take(16)) : Array.from(take(4)).join(".");
    const p = take(2);
    const port = (p[0] << 8) | p[1];
    // (a related address is part of the grammar for all but host; its value is never used to connect)
    const rel = t === "host" ? "" : " raddr 0.0.0.0 rport 0";
    candidates.push(`a=candidate:${n + 1} 1 udp ${PRIORITY[t] - n} ${addr} ${port} typ ${t}${rel} generation 0`);
  }
  const name = flags & FLAG_NAME ? new TextDecoder().decode(take(take(1)[0])) : undefined;
  if (i !== bytes.length || !ufrag || !pwd) {
    throw new Error("length");
  }
  const sdp = [
    "v=0",
    `o=- ${type === "offer" ? 1 : 2} 2 IN IP4 127.0.0.1`,
    "s=-",
    "t=0 0",
    "a=group:BUNDLE 0",
    "a=msid-semantic: WMS",
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
    "c=IN IP4 0.0.0.0",
    ...candidates,
    `a=ice-ufrag:${ufrag}`,
    `a=ice-pwd:${pwd}`,
    "a=ice-options:trickle",
    `a=fingerprint:sha-256 ${fp}`,
    `a=setup:${role}`,
    "a=mid:0",
    `a=sctp-port:${sctp}`,
    `a=max-message-size:${maxMessage}`,
    "",
  ].join("\r\n");
  return { sdp, ...(name ? { name } : {}) };
}
