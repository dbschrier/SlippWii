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

/** Which kind of code a copied text is, if it is one of ours */
export function codeKindOf(text: string): CodeKind | null {
  const t = text.trim();
  return /^SWS[12]\./.test(t) ? "share" : /^SWJ[12]\./.test(t) ? "join" : null;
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

/** `name`: the Wii's, in an invite, so the friend's launcher can ask "Watch SchrierWII?" */
export async function encodeCode(
  kind: CodeKind,
  description: { type: string; sdp: string },
  name?: string,
): Promise<string> {
  const short = packSdp(description.sdp, name);
  if (short) {
    return SHORT[kind] + b64url(short);
  }
  const json = new TextEncoder().encode(JSON.stringify({ t: description.type, s: description.sdp, n: name }));
  return LONG[kind] + b64url(await pipe(json, new CompressionStream("deflate-raw")));
}

/** A code back into a connection description; throws on a code of the other kind or a damaged one */
export async function decodeCode(
  kind: CodeKind,
  code: string,
): Promise<{ type: RTCSdpType; sdp: string; name?: string }> {
  const trimmed = code.replace(/\s+/g, "");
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
      return { type, sdp, ...(n ? { name: n } : {}) };
    }
    const raw = await pipe(unb64url(trimmed.slice(LONG[kind].length)), new DecompressionStream("deflate-raw"));
    const { t, s, n } = JSON.parse(new TextDecoder().decode(raw));
    const name = clean(n);
    return { type: t, sdp: s, ...(name ? { name } : {}) };
  } catch {
    throw new Error("That code is incomplete or damaged: copy it again, whole");
  }
}
