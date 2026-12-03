import type { SlippWiiAnnouncement } from "@console/types";

/** What a Wii is doing, as a few words: from its announcement (SlippWii 1.9 and later) */
export function slippWiiStateLabel(sw: SlippWiiAnnouncement | undefined): string | null {
  if (!sw) {
    return null;
  }
  return { menu: "In the SlippWii menu", melee: "In Melee", match: "Playing" }[sw.state];
}

/** "SlippWii 1.9.0", and "no Storage" for a SlippWii without the file service */
export function slippWiiVersionLabel(sw: SlippWiiAnnouncement | undefined): string | null {
  if (!sw) {
    return null;
  }
  return `SlippWii ${sw.version}${sw.files ? "" : " · no Storage (update)"}`;
}
