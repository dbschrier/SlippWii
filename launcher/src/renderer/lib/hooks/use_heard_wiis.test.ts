import { describe, expect, it } from "vitest";

import { wiiVersionState } from "../versions";
import { heardFrom, rememberAnnouncements, useHeardWiis } from "./use_heard_wiis";

describe("what each Wii last said", () => {
  it("is kept by address, and tells an older SlippWii (heard, no version) from one never heard", () => {
    rememberAnnouncements([
      { ip: "10.0.0.2", mac: "00:22:4C:00:4B:76", name: "SchrierWII" } as any, // (1.8.3: no SlippWii part)
      {
        ip: "10.0.0.3",
        mac: "00:22:4C:00:00:DE",
        name: "New",
        slippwii: { version: "1.9.0", state: "melee", files: true },
      } as any,
    ]);
    const byMac = useHeardWiis.getState().byMac;
    expect(heardFrom(byMac, "00:22:4c:00:4b:76")).toBeNull();
    expect(heardFrom(byMac, "00:22:4C:00:00:DE")?.version).toBe("1.9.0");
    expect(heardFrom(byMac, "00:22:4C:00:00:99")).toBeUndefined();

    // (the card: the older one asks for an update; the new one, against a newer release, too)
    expect(wiiVersionState(undefined, heardFrom(byMac, "00:22:4C:00:4B:76") === null, "1.9.0").kind).toBe("update");
    expect(wiiVersionState("1.9.0", false, "1.9.1")).toMatchObject({ kind: "update", latest: "1.9.1" });
    expect(wiiVersionState(undefined, heardFrom(byMac, "00:22:4C:00:00:99") === null, "1.9.0").kind).toBe("unknown");
  });
});
