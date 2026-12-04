import { ConnectionStatus } from "@console/types";
import { codeKindOf, decodeCode, encodeCode } from "@share/codes";
import type { Control } from "@share/protocol";
import { delayMs, packChunk, parseControl, unpackChunk } from "@share/protocol";
import electronLog from "electron-log";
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
const PING_MS = 2000; // (how often the delay is measured)

const LOG_EVERY_MS = 30000; // (a summary of the delay in the log, not each measurement)
const log = electronLog.scope("share");

/**
 * How far behind the friend watches (protocol.ts), for the log only (never shown): measured every
 * 2 s, written every 30 s as one line, e.g.
 *   share SchrierWII, the friend: 42 ms behind on average, 61 ms at most; round trip 18 ms (15 samples)
 */
function delayLog(label: string) {
  let behind: number[] = [];
  let rtts: number[] = [];
  let since = performance.now();
  const avg = (a: number[]) => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
  return (behindMs: number | null, rttMs: number | null) => {
    if (behindMs != null) {
      behind.push(behindMs);
    }
    if (rttMs != null) {
      rtts.push(rttMs);
    }
    if (performance.now() - since < LOG_EVERY_MS || (!behind.length && !rtts.length)) {
      return;
    }
    log.info(
      `${label}: ${
        behind.length
          ? `${avg(behind)} ms behind on average, ${Math.round(Math.max(...behind))} ms at most`
          : "no game to measure"
      }; round trip ${rtts.length ? `${avg(rtts)} ms` : "not measured"} (${Math.max(
        behind.length,
        rtts.length,
      )} samples)`,
    );
    behind = [];
    rtts = [];
    since = performance.now();
  };
}

/**
 * How a connection tried to go, for the log (kinds and states only: no addresses), e.g.
 * "here host 2, srflx 1; friend srflx 1; pairs failed 3, in-progress 1"
 */
async function iceSummary(pc: RTCPeerConnection): Promise<string> {
  const count = (m: Map<string, number>) => [...m].map(([k, n]) => `${k} ${n}`).join(", ") || "none";
  const local = new Map<string, number>();
  const remote = new Map<string, number>();
  const pairs = new Map<string, number>();
  try {
    (await pc.getStats()).forEach((r: any) => {
      const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
      if (r.type === "local-candidate") {
        bump(local, `${r.candidateType}/${r.protocol}`);
      } else if (r.type === "remote-candidate") {
        bump(remote, `${r.candidateType}/${r.protocol}`);
      } else if (r.type === "candidate-pair") {
        bump(pairs, r.state);
      }
    });
  } catch {
    return "no statistics";
  }
  return `here ${count(local)}; friend ${count(remote)}; pairs ${count(pairs)}`;
}

/** The newest frame of a game file here (null: no game in it yet, or it ended) */
async function newestFrame(file: string | null | undefined): Promise<number | null> {
  if (!file) {
    return null;
  }
  const r = await window.electron.wiiStorage.gamePreview(file).catch(() => null);
  return r?.live && !r.live.ended ? r.live.frame : null;
}
const baseName = (p: string) => p.split(/[\\/]/).pop()!;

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
  "A network between you blocks direct links (some hotspots, school, office or mobile networks). Try another network, then share again.";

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
/** `long`: the long invite (Share with Shift held), for checking whether a link fails because of the short form */
export async function startShare(ip: string, wiiName: string, long = false): Promise<void> {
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

  // How far behind the friend is: a ping every 2 s with the game's newest frame here; the pong says
  // how many frames their copy is behind it
  let rtt: number | null = null;
  const noteDelay = delayLog(`share ${wiiName}, the friend`);
  const ping = setInterval(() => {
    if (dc.readyState !== "open") {
      return;
    }
    void newestFrame(followedPath).then((frame) =>
      control({ t: "ping", at: performance.now(), game: followedPath ? baseName(followedPath) : null, frame, rtt }),
    );
  }, PING_MS);
  cleanups.push(() => clearInterval(ping));
  dc.onmessage = (e) => {
    const m = typeof e.data === "string" ? parseControl(e.data) : null;
    if (m?.t !== "pong") {
      return;
    }
    rtt = performance.now() - m.at;
    noteDelay(delayMs(m.behind, rtt), rtt);
  };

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
    log.info(`share ${wiiName}: connection ${pc.connectionState}`);
    if (pc.connectionState === "failed") {
      void iceSummary(pc).then((s) => log.warn(`share ${wiiName}: couldn't connect (${s})`));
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
  const code = await encodeCode("share", pc.localDescription!, wiiName, long);
  log.info(`share ${wiiName}: invite made (${code.slice(0, 4)}, ${code.length} characters)`);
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
    log.info(`share: a reply again, for a connection already answered (${session.pc.connectionState}): not used`);
    return;
  }
  const answer = await decodeCode("join", joinCode).catch((err) => {
    log.warn(`share: a reply that couldn't be read (${err instanceof Error ? err.message : err})`);
    throw err;
  });
  log.info(`share: reply read (${answer.short ? "short" : "long"} form)`);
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
  const offer = await decodeCode("share", shareCode).catch((err) => {
    log.warn(`spectate: an invite that couldn't be read (${err instanceof Error ? err.message : err})`);
    throw err;
  });
  log.info(`spectate ${offer.name ?? "a friend's Wii"}: invite read (${offer.short ? "short" : "long"} form)`);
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

  // A ping: answered at once (not after the game's pieces still being written), with how many
  // frames the copy here is behind the sharer's newest
  const noteDelay = delayLog(`spectate ${offer.name ?? "a friend's Wii"}, this launcher`);
  const answer = async (dc: RTCDataChannel, m: Extract<Control, { t: "ping" }>) => {
    const mine = file && m.game && baseName(file) === m.game ? await newestFrame(file) : null;
    const behind = m.frame != null && mine != null ? m.frame - mine : null;
    if (dc.readyState === "open") {
      dc.send(JSON.stringify({ t: "pong", at: m.at, behind } satisfies Control));
    }
    noteDelay(delayMs(behind, m.rtt), m.rtt);
  };

  pc.ondatachannel = (ev) => {
    const dc = ev.channel;
    dc.binaryType = "arraybuffer";
    dc.onmessage = (e) => {
      const m = typeof e.data === "string" ? parseControl(e.data) : null;
      if (m?.t === "ping") {
        void answer(dc, m);
        return;
      }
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
    log.info(`spectate ${offer.name ?? "a friend's Wii"}: connection ${pc.connectionState}`);
    if (pc.connectionState === "failed") {
      void iceSummary(pc).then((s) => log.warn(`spectate ${offer.name ?? "a friend's Wii"}: couldn't connect (${s})`));
    }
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
  // (in the invite's own form: a long invite comes from a launcher that reads only long codes)
  const reply = await encodeCode("join", pc.localDescription!, undefined, !offer.short);
  log.info(`spectate ${offer.name ?? "a friend's Wii"}: reply made (${reply.slice(0, 4)}, ${reply.length} characters)`);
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
