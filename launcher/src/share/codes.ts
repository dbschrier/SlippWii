/**
 * The codes two launchers swap to connect directly (WebRTC, peer to peer, no server): a connection
 * description compressed and written as text that pastes anywhere. "SWS1." is a Share code (the
 * one sharing), "SWJ1." a Join code (the one watching, answering it).
 */
export type CodeKind = "share" | "join";

/** Which kind of code a copied text is, if it is one of ours */
export function codeKindOf(text: string): CodeKind | null {
  const t = text.trim();
  return t.startsWith("SWS1.") ? "share" : t.startsWith("SWJ1.") ? "join" : null;
}

const PREFIX: Record<CodeKind, string> = { share: "SWS1.", join: "SWJ1." };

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
  const json = new TextEncoder().encode(JSON.stringify({ t: description.type, s: description.sdp, n: name }));
  return PREFIX[kind] + b64url(await pipe(json, new CompressionStream("deflate-raw")));
}

/** A code back into a connection description; throws on a code of the other kind or a damaged one */
export async function decodeCode(
  kind: CodeKind,
  code: string,
): Promise<{ type: RTCSdpType; sdp: string; name?: string }> {
  const trimmed = code.replace(/\s+/g, "");
  if (!trimmed.startsWith(PREFIX[kind])) {
    throw new Error(kind === "share" ? "That is not an invite" : "That is not a reply");
  }
  try {
    const raw = await pipe(unb64url(trimmed.slice(PREFIX[kind].length)), new DecompressionStream("deflate-raw"));
    const { t, s, n } = JSON.parse(new TextDecoder().decode(raw));
    const name = typeof n === "string" ? n.replace(/[^\p{L}\p{N} _.'-]/gu, "").slice(0, 32) : undefined;
    return { type: t, sdp: s, ...(name ? { name } : {}) };
  } catch {
    throw new Error("That code is incomplete or damaged: copy it again, whole");
  }
}
