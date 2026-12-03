import { describe, expect, it } from "vitest";

import { storageProblem } from "./storage_problem";

describe("why Storage can't read a Wii", () => {
  it("tells each case apart, in plain words", () => {
    expect(
      storageProblem(
        "This Wii's SlippWii has no file service: update SlippWii on the Wii to see its files here. (Mirroring still works.)",
        "SchrierWII",
      ).kind,
    ).toBe("no-service");
    expect(
      storageProblem("The Wii did not answer: it serves one computer at a time, and another may be using it.", "W")
        .kind,
    ).toBe("busy");
    expect(storageProblem("The Wii hung up", "W").kind).toBe("unreachable");
    expect(storageProblem("connect EHOSTUNREACH 192.168.2.242:51442", "W").kind).toBe("unreachable");
    const other = storageProblem("Something odd", "W");
    expect(other.kind).toBe("other");
    expect(other.detail).toBe("Something odd");
  });

  it("names the Wii", () => {
    expect(storageProblem("The Wii hung up", "SchrierWII").title).toBe("Can't reach SchrierWII");
  });
});
