/**
 * The codes two launchers swap to connect directly (WebRTC, peer to peer, no server), written as
 * text that pastes anywhere. "SWS" is a Share code (the one sharing), "SWJ" a Join code (the one
 * watching, answering it).
 *
 *   SWS2. / SWJ2.  the short form (about 125 characters): only what connecting needs (compact_sdp.ts)
 *   SWS1. / SWJ1.  the long form (about 710): the whole description, compressed. Written when the
 *                  short form can't hold one; read always (codes from SlippWii Launcher 1.0.0)
 */
import { packSdp, unpackSdp } from "./compact_sdp";

export type CodeKind = "share" | "join";

const LONG: Record<CodeKind, string> = { share: "SWS1.", join: "SWJ1." };
const SHORT: Record<CodeKind, string> = { share: "SWS2.", join: "SWJ2." };

/**
 * Which kind of code a copied text holds, if one of ours is anywhere in it: a chat message may add
 * words, quotes or backticks around the code, or break it across lines
 */
export function codeKindOf(text: string): CodeKind | null {
  const m = /SW([SJ])[12]\./.exec(text);
  return m ? (m[1] === "S" ? "share" : "join") : null;
}

/**
 * The code itself, from a text that holds it: the possible ways the pieces after its start join up
 * (a chat app may have broken it across lines, and words may follow it), longest first. The one
 * that reads whole is the code (a short code checks its own length; a long one its compression).
 */
function codeCandidates(kind: CodeKind, text: string): string[] {
  const at = text.search(kind === "share" ? /SWS[12]\./ : /SWJ[12]\./);
  if (at < 0) {
    return [];
  }
  const pieces = text.slice(at).split(/\s+/).slice(0, 40);
  const out: string[] = [];
  let joined = "";
  for (const piece of pieces) {
    const clean = /^[A-Za-z0-9_.-]*/.exec(piece)![0];
    if (!clean) {
      break;
    }
    joined += clean;
    out.push(joined);
    if (clean.length < piece.length) {
      break; // (a quote, a backtick, a comma: the code ends there)
    }
  }
  return out.reverse();
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

const b64url = (b: Uint8Array) =>
  btoa(String.fromCharCode(...b))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const unb64url = (s: string) => {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

/**
 * `name`: the Wii's, in an invite, so the friend's launcher can ask "Watch SchrierWII?".
 * `long`: the long form, for a friend whose launcher reads only that (it sent a long invite: 1.0.0)
 */
export async function encodeCode(
  kind: CodeKind,
  description: { type: string; sdp: string },
  name?: string,
  long = false,
): Promise<string> {
  const short = long ? null : packSdp(description.sdp, name);
  if (short) {
    return SHORT[kind] + b64url(short);
  }
  const json = new TextEncoder().encode(JSON.stringify({ t: description.type, s: description.sdp, n: name }));
  return LONG[kind] + b64url(await pipe(json, new CompressionStream("deflate-raw")));
}

/** A code back into a connection description; throws on a code of the other kind or a damaged one */
export async function decodeCode(
  kind: CodeKind,
  text: string,
): Promise<{ type: RTCSdpType; sdp: string; name?: string; short: boolean }> {
  const candidates = codeCandidates(kind, text);
  if (!candidates.length) {
    const other = codeKindOf(text);
    throw new Error(
      other
        ? kind === "share"
          ? "That's a reply, not an invite: paste the invite your friend sent"
          : "That's an invite, not a reply: paste the reply your friend sent back"
        : kind === "share"
        ? "No invite in that: copy the whole code your friend sent (it starts with SWS)"
        : "No reply in that: copy the whole code your friend sent back (it starts with SWJ)",
    );
  }
  for (const code of candidates) {
    try {
      return await readCode(kind, code);
    } catch {
      // (not this join of the pieces: the next, shorter one)
    }
  }
  throw new Error("That code is incomplete or damaged: copy it again, whole");
}

async function readCode(
  kind: CodeKind,
  trimmed: string,
): Promise<{ type: RTCSdpType; sdp: string; name?: string; short: boolean }> {
  const short = trimmed.startsWith(SHORT[kind]);
  if (!short && !trimmed.startsWith(LONG[kind])) {
    throw new Error(kind === "share" ? "That is not an invite" : "That is not a reply");
  }
  const clean = (n: unknown) =>
    typeof n === "string" ? n.replace(/[^\p{L}\p{N} _.'-]/gu, "").slice(0, 32) || undefined : undefined;
  try {
    if (short) {
      const type = kind === "share" ? "offer" : "answer";
      const { sdp, name } = unpackSdp(unb64url(trimmed.slice(SHORT[kind].length)), type);
      const n = clean(name);
      return { type, sdp, short: true, ...(n ? { name: n } : {}) };
    }
    const raw = await pipe(unb64url(trimmed.slice(LONG[kind].length)), new DecompressionStream("deflate-raw"));
    const { t, s, n } = JSON.parse(new TextDecoder().decode(raw));
    if (typeof s !== "string" || (t !== "offer" && t !== "answer")) {
      throw new Error("not a description");
    }
    const name = clean(n);
    return { type: t, sdp: s, short: false, ...(name ? { name } : {}) };
  } catch {
    throw new Error("That code is incomplete or damaged: copy it again, whole");
  }
}
