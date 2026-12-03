import type { SlippWiiAnnouncement } from "./types";

/**
 * SlippWii Launcher: the console's name from its announcement (bytes 16 to 48), up to its first
 * zero, as plain printable ASCII. Anything else (bytes a console left unset, or text the app would
 * show as another script) is dropped; with nothing left, undefined (the address is shown).
 */
export function consoleNickname(msg: Buffer): string | undefined {
  const raw = msg.subarray(16, 48);
  const end = raw.indexOf(0);
  const text = Array.from(end >= 0 ? raw.subarray(0, end) : raw)
    .filter((b) => b >= 0x20 && b < 0x7f)
    .map((b) => String.fromCharCode(b))
    .join("")
    .trim();
  return text || undefined;
}

/** The menu's announcement: the same layout as SLIP_READY, another first word, so Slippi Launcher
 * (which looks for SLIP_READY) does not try to mirror a Wii that has no game running */
export const MENU_COMMAND = "SLPWII_MNU";

const STATES: Record<number, SlippWiiAnnouncement["state"]> = { 1: "menu", 2: "melee", 3: "match" };

/**
 * SlippWii's part of an announcement, after Slippi's 48 bytes: "SLPWII", a format (1), the file
 * service's protocol, the state, the version (12 bytes). Undefined for an announcement without it.
 */
export function slippWiiPart(msg: Buffer): SlippWiiAnnouncement | undefined {
  if (msg.length < 69 || msg.subarray(48, 54).toString("ascii") !== "SLPWII" || msg[54] < 1) {
    return undefined;
  }
  const raw = msg.subarray(57, 69);
  const end = raw.indexOf(0);
  const version = (end >= 0 ? raw.subarray(0, end) : raw).toString("ascii").replace(/[^0-9A-Za-z.+-]/g, "");
  const state = STATES[msg[56]];
  return state ? { version, files: msg[55], state } : undefined;
}
