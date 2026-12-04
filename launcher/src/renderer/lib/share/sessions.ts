import { ConnectionStatus } from "@console/types";
import { codeKindOf, decodeCode, encodeCode } from "@share/codes";
import type { Control } from "@share/protocol";
import { packChunk, parseControl, unpackChunk } from "@share/protocol";
import { create } from "zustand";

import { useConsoleDiscoveryStore } from "@/lib/hooks/use_console_discovery";

/**
 * Share (a friend far away watches your Wii) and Join (you watch a friend's), peer to peer: the
 * two launchers connect directly (WebRTC), after swapping two codes; no server carries the game.
 * A public STUN server only tells each side its address on the internet (no game data, no account).
 * Sessions live here, not in a panel: closing the panel does not stop a share.
 */

const ICE: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
const BUFFER_MOST = 4 * 1024 * 1024; // (pieces wait while this much is still unsent)

export type ShareState =
  | { stage: "code"; code: string } // waiting for the friend's Join code
  | { stage: "connecting" }
  | { stage: "live"; watching: boolean }
  | { stage: "failed"; reason: string }
  | { stage: "stopped" };

export type JoinState =
  | { stage: "code"; code: string } // send this Join code back
  | { stage: "connecting" }
  | { stage: "watching"; wii: string; game?: string; file?: string }
  | { stage: "failed"; reason: string }
  | { stage: "stopped" }
  // (it ended without the spectator asking: why, for the pop-up)
  | { stage: "ended"; wii: string; why: "wii" | "stopped" | "lost" };

type Store = {
  shares: Record<string, ShareState>; // by the Wii's IP
  join: JoinState | null;
  /** the watch panel: open, with an invite already in it (copied, and noticed) */
  joinPanel: { open: boolean; invite?: string; wii?: string };
  /** the latest invite made, for a reply noticed on the clipboard */
  lastInviteIp: string | null;
};

export const useShareStore = create<Store>(() => ({
  shares: {},
  join: null,
  joinPanel: { open: false },
  lastInviteIp: null,
}));

export const openJoinPanel = (invite?: string, wii?: string) =>
  useShareStore.setState({ joinPanel: { open: true, invite, wii } });
export const closeJoinPanel = () => useShareStore.setState({ joinPanel: { open: false } });
const setShare = (ip: string, s: ShareState) => useShareStore.setState((st) => ({ shares: { ...st.shares, [ip]: s } }));
const setJoin = (s: JoinState | null) => useShareStore.setState({ join: s });

const unreachable =
  "Couldn't connect directly: one of your networks blocks it (some hotspots, school or office networks). Share your screen instead.";

/** Waits until the connection description has all its addresses (no trickling: it goes in a code) */
function gathered(pc: RTCPeerConnection, ms = 5000): Promise<void> {
  if (pc.iceGatheringState === "complete") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(t);
        resolve();
      }
    });
  });
}

const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

// ---- Share -------------------------------------------------------------------------------------

type ShareSession = { pc: RTCPeerConnection; stop: (sayBye: boolean) => void };
const shareSessions = new Map<string, ShareSession>();

/** Starts sharing a connected Wii: the Share code to send is in the store when ready */
export async function startShare(ip: string, wiiName: string): Promise<void> {
  stopShare(ip);
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const dc = pc.createDataChannel("slippwii-share", { ordered: true });
  dc.binaryType = "arraybuffer";
  dc.bufferedAmountLowThreshold = BUFFER_MOST / 4;
  const share = window.electron.share;
  let followId: string | null = null;
  let followedPath: string | null = null;
  const cleanups: (() => void)[] = [];

  const send = async (data: string | ArrayBuffer) => {
    while (dc.readyState === "open" && dc.bufferedAmount > BUFFER_MOST) {
      await new Promise((resolve) => dc.addEventListener("bufferedamountlow", resolve, { once: true }));
    }
    if (dc.readyState === "open") {
      dc.send(data as any);
    }
  };
  const control = (m: Control) => void send(JSON.stringify(m));

  // the game being played: a new file each game (the mirror's), followed as it grows
  const follow = async (path: string | null | undefined) => {
    if (path === followedPath) {
      return;
    }
    if (followId) {
      await share.stopFollowing(followId);
      followId = null;
      control({ t: "end" });
    }
    followedPath = path ?? null;
    if (path) {
      control({ t: "game", name: path.split(/[\\/]/).pop()! });
      followId = await share.follow(path, 0);
    }
  };
  cleanups.push(
    share.onChunk((c) => {
      if (c.id === followId) {
        void send(packChunk(c.offset, fromBase64(c.data)));
      }
    }),
  );

  // (the Wii left this launcher: the friend is told, and sharing stops)
  cleanups.push(
    useConsoleDiscoveryStore.subscribe((st) => {
      const status = st.connectedConsoles[ip]?.status;
      if (status === ConnectionStatus.DISCONNECTED && shareSessions.has(ip)) {
        control({ t: "bye", reason: "wii" });
        setTimeout(() => stopShare(ip, false), 500);
      }
    }),
  );

  dc.onopen = () => {
    setShare(ip, { stage: "live", watching: true });
    control({ t: "hello", wii: wiiName, app: "SlippWii Launcher" });
    void follow(useConsoleDiscoveryStore.getState().connectedConsoles[ip]?.filePath);
    cleanups.push(useConsoleDiscoveryStore.subscribe((st) => void follow(st.connectedConsoles[ip]?.filePath)));
  };
  dc.onclose = () => {
    if (shareSessions.has(ip)) {
      setShare(ip, { stage: "live", watching: false });
    }
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed") {
      setShare(ip, { stage: "failed", reason: unreachable });
    }
  };

  const stop = (sayBye: boolean) => {
    if (sayBye && dc.readyState === "open") {
      dc.send(JSON.stringify({ t: "bye", reason: "stopped" } satisfies Control));
    }
    cleanups.forEach((c) => c());
    if (followId) {
      void share.stopFollowing(followId);
    }
    // (a moment for the bye to leave before the connection closes)
    setTimeout(() => pc.close(), sayBye ? 300 : 0);
  };
  shareSessions.set(ip, { pc, stop });

  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc);
  const code = await encodeCode("share", pc.localDescription!, wiiName);
  noticed.add(code);
  await navigator.clipboard.writeText(code).catch(() => undefined);
  setShare(ip, { stage: "code", code });
  useShareStore.setState({ lastInviteIp: ip });
}

/** The friend's Join code: the two launchers connect */
export async function acceptJoinCode(ip: string, joinCode: string): Promise<void> {
  const session = shareSessions.get(ip);
  if (!session) {
    throw new Error("Press Share again");
  }
  // (a reply for a connection already answered: a second paste, or one noticed twice: nothing to do)
  if (session.pc.signalingState !== "have-local-offer") {
    return;
  }
  const answer = await decodeCode("join", joinCode);
  setShare(ip, { stage: "connecting" });
  await session.pc.setRemoteDescription(answer);
}

export function stopShare(ip: string, sayBye = true) {
  shareSessions.get(ip)?.stop(sayBye);
  shareSessions.delete(ip);
  setShare(ip, { stage: "stopped" });
}

// ---- Join --------------------------------------------------------------------------------------

let joinSession: { pc: RTCPeerConnection; stop: () => void; watch: () => Promise<void> } | null = null;

/** Watch: the friend's game in Dolphin now, and each of their games after it */
export async function watchFriend(): Promise<void> {
  await joinSession?.watch();
}

/** Joins with a friend's Share code: the Join code to send back is in the store when ready */
export async function startJoin(shareCode: string): Promise<void> {
  stopJoin();
  const offer = await decodeCode("share", shareCode);
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const share = window.electron.share;
  // (the invite names the Wii; the friend's hello confirms it once connected)
  let wii = offer.name ?? "a friend's Wii";
  let file: string | null = null;
  // (Dolphin opens only when the spectator presses Watch; after that, it follows each game)
  let wantsDolphin = false;
  let dolphinOn: string | null = null;
  const showInDolphin = async () => {
    if (wantsDolphin && file && dolphinOn !== file) {
      dolphinOn = file;
      await share.joinWatch(file, wii);
    }
  };
  // messages handled one after another, in the order they came
  let chain: Promise<unknown> = Promise.resolve();

  const handle = async (data: string | ArrayBuffer) => {
    if (typeof data === "string") {
      const m = parseControl(data);
      if (m?.t === "hello") {
        wii = m.wii;
        setJoin({ stage: "watching", wii });
      } else if (m?.t === "game") {
        if (file) {
          await share.joinEnd(file);
        }
        file = await share.joinBegin(wii, m.name);
        setJoin({ stage: "watching", wii, game: m.name, file });
      } else if (m?.t === "end" && file) {
        await share.joinEnd(file);
        file = null;
      } else if (m?.t === "bye") {
        await endJoin(m.reason);
      }
      return;
    }
    if (!file) {
      return;
    }
    const { offset, bytes } = unpackChunk(data);
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    await share.joinWrite(file, offset, btoa(s));
    await showInDolphin();
  };

  pc.ondatachannel = (ev) => {
    const dc = ev.channel;
    dc.binaryType = "arraybuffer";
    dc.onmessage = (e) => {
      chain = chain.then(() => handle(e.data)).catch(() => undefined);
    };
    dc.onopen = () => setJoin({ stage: "watching", wii });
    // (closed without a bye: the friend's launcher quit or the connection broke)
    dc.onclose = () => void endJoin("lost");
  };
  // Everything stops: the game's file closed, Dolphin closed, the connection closed; the reason kept
  // for the pop-up. Once.
  let ended = false;
  const endJoin = async (why: "wii" | "stopped" | "lost") => {
    if (ended || joinSession?.pc !== pc) {
      return;
    }
    ended = true;
    const wasWatching = useShareStore.getState().join?.stage === "watching";
    if (file) {
      await share.joinEnd(file).catch(() => undefined);
      file = null;
    }
    await share.joinClose(wii).catch(() => undefined);
    joinSession = null;
    pc.close();
    setJoin(wasWatching || why !== "lost" ? { stage: "ended", wii, why } : { stage: "failed", reason: unreachable });
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "connecting") {
      setJoin({ stage: "connecting" });
    } else if (pc.connectionState === "failed") {
      if (useShareStore.getState().join?.stage === "watching") {
        void endJoin("lost");
      } else {
        setJoin({ stage: "failed", reason: unreachable });
      }
    }
  };

  joinSession = {
    pc,
    watch: async () => {
      wantsDolphin = true;
      dolphinOn = null; // (pressed again after Dolphin was closed: opened again)
      await showInDolphin();
    },
    stop: () => {
      ended = true;
      if (file) {
        void share.joinEnd(file);
      }
      void share.joinClose(wii).catch(() => undefined);
      pc.close();
    },
  };
  await pc.setRemoteDescription(offer);
  await pc.setLocalDescription(await pc.createAnswer());
  await gathered(pc);
  const reply = await encodeCode("join", pc.localDescription!);
  noticed.add(reply);
  await navigator.clipboard.writeText(reply).catch(() => undefined);
  setJoin({ stage: "code", code: reply });
}

export function stopJoin() {
  joinSession?.stop();
  joinSession = null;
  setJoin(null);
}

/** The pop-up after an ended session was read */
export function dismissEnded() {
  if (useShareStore.getState().join?.stage === "ended") {
    setJoin(null);
  }
}

// ---- Codes noticed on the clipboard --------------------------------------------------------------

// Codes made here or already acted on, kept across reloads of the window (else an invite of one's
// own, still on the clipboard, read as a friend's after a reload): their hashes, the last 50
const SEEN_KEY = "slippwii.share.seenCodes";
const hashOf = (code: string) => {
  let h = 2166136261;
  for (let i = 0; i < code.length; i++) {
    h = Math.imul(h ^ code.charCodeAt(i), 16777619);
  }
  return (h >>> 0).toString(36);
};
const noticed = {
  has(code: string): boolean {
    try {
      return (JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[]).includes(hashOf(code));
    } catch {
      return false;
    }
  },
  add(code: string) {
    try {
      const seen = (JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[]).filter((h) => h !== hashOf(code));
      localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, hashOf(code)].slice(-50)));
    } catch {
      // (not kept: it may be noticed once more)
    }
  },
};

/**
 * Called when the app comes to the front: an invite or reply just copied (from a chat) is acted
 * on, once. Only our own codes are looked at; nothing else on the clipboard is kept or sent.
 * Returns what happened, for a message.
 */
export async function noticeClipboard(): Promise<
  { kind: "invite"; wii?: string } | { kind: "reply"; wii: string } | null
> {
  let text = "";
  try {
    text = (await navigator.clipboard.readText()).trim();
  } catch {
    return null;
  }
  const kind = codeKindOf(text);
  if (!kind || noticed.has(text)) {
    return null;
  }
  noticed.add(text);
  const st = useShareStore.getState();
  if (kind === "join") {
    // (a reply: for the latest invite still waiting for one)
    const ip = st.lastInviteIp;
    if (!ip || st.shares[ip]?.stage !== "code" || st.shares[ip] === undefined) {
      return null;
    }
    // (our own reply, made here, is not someone else's)
    if (st.join?.stage === "code" && st.join.code === text) {
      return null;
    }
    await acceptJoinCode(ip, text);
    return { kind: "reply", wii: ip };
  }
  // an invite: not one made here
  if (Object.values(st.shares).some((s) => s.stage === "code" && s.code === text)) {
    return null;
  }
  if (st.join && st.join.stage !== "stopped" && st.join.stage !== "failed") {
    return null;
  }
  const wii = await decodeCode("share", text)
    .then((d) => d.name)
    .catch(() => undefined);
  openJoinPanel(text, wii);
  return { kind: "invite", wii };
}
