import type { DiscoveredConsoleInfo, SlippWiiAnnouncement } from "@console/types";
import { create } from "zustand";

/**
 * What each Wii last said of itself, by its address: kept, as a Wii stops announcing while a
 * computer is connected to it (and across launches). null: heard, with no SlippWii part (a
 * SlippWii from before it announced its version and state).
 */
const KEY = "slippwii.heardWiis";

const load = (): Record<string, SlippWiiAnnouncement | null> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
};

export const useHeardWiis = create<{ byMac: Record<string, SlippWiiAnnouncement | null> }>(() => ({ byMac: load() }));

const norm = (mac: string) => mac.toLowerCase();

export function rememberAnnouncements(items: DiscoveredConsoleInfo[]) {
  const byMac = { ...useHeardWiis.getState().byMac };
  let changed = false;
  for (const item of items) {
    if (!item.mac) {
      continue;
    }
    const said = item.slippwii ?? null;
    if (JSON.stringify(byMac[norm(item.mac)]) !== JSON.stringify(said)) {
      byMac[norm(item.mac)] = said;
      changed = true;
    }
  }
  if (changed) {
    useHeardWiis.setState({ byMac });
    try {
      localStorage.setItem(KEY, JSON.stringify(byMac));
    } catch {
      // (kept for this launch only)
    }
  }
}

/** undefined: never heard; null: heard, no SlippWii part */
export const heardFrom = (byMac: Record<string, SlippWiiAnnouncement | null>, mac?: string) =>
  mac ? byMac[norm(mac)] : undefined;
