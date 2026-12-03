import { describe, expect, it } from "vitest";

import type { WiiForOrder } from "./wii_order";
import { orderWiis } from "./wii_order";

const w = (name: string, o: Partial<WiiForOrder> = {}): WiiForOrder => ({
  name,
  connected: false,
  connecting: false,
  available: false,
  inMatch: false,
  watched: false,
  ...o,
});

describe("the order of Wiis", () => {
  it("puts what matters now first", () => {
    const list = [
      w("Offline A"),
      w("Found", { available: true }),
      w("Idle", { connected: true }),
      w("Joining", { connecting: true }),
      w("Mirrored", { connected: true, watched: true }),
      w("Playing", { connected: true, inMatch: true }),
    ];
    expect(orderWiis(list, (x) => x).map((x) => x.name)).toEqual([
      "Playing",
      "Mirrored",
      "Idle",
      "Joining",
      "Found",
      "Offline A",
    ]);
  });

  it("by name within a group, numbers in order (Setup 2 before Setup 10)", () => {
    const list = [
      w("Setup 10", { connected: true }),
      w("setup 2", { connected: true }),
      w("Setup 1", { connected: true }),
    ];
    expect(orderWiis(list, (x) => x).map((x) => x.name)).toEqual(["Setup 1", "setup 2", "Setup 10"]);
  });

  it("a match ended: back among the connected", () => {
    expect(
      orderWiis([w("B", { connected: true, inMatch: true }), w("A", { connected: true })], (x) => x).map((x) => x.name),
    ).toEqual(["B", "A"]);
    expect(orderWiis([w("B", { connected: true }), w("A", { connected: true })], (x) => x).map((x) => x.name)).toEqual([
      "A",
      "B",
    ]);
  });
});
