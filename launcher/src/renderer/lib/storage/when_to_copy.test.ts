import { describe, expect, it } from "vitest";

import { shouldCopy } from "./when_to_copy";

/** One connection, step by step: what the mirror's file was at each look, and whether a copy starts */
function run(steps: { file: string | null; inMatch?: boolean; connected?: boolean }[]): boolean[] {
  let before: string | null | undefined = undefined;
  return steps.map(({ file, inMatch = false, connected = true }) => {
    const copy = shouldCopy({ connected, before, now: file, inMatch });
    before = connected ? file : undefined;
    return copy;
  });
}

describe("when Storage copies", () => {
  it("connecting on the menus: at once, then after every match", () => {
    expect(run([{ file: null }, { file: "G1.slp" }, { file: null }, { file: "G2.slp" }, { file: null }])).toEqual([
      true,
      false,
      true,
      false,
      true,
    ]);
  });

  it("connecting mid-match: nothing during it, a copy at its end, and after each match from then on", () => {
    expect(
      run([
        { file: "G1.slp", inMatch: true }, // connected mid-match: the mirror's file is there
        { file: "G1.slp", inMatch: true },
        { file: null }, // its end
        { file: "G2.slp", inMatch: true },
        { file: null },
      ]),
    ).toEqual([false, false, true, false, true]);
  });

  it("connecting mid-match before the mirror has a file: the Wii's own word that a match is on is enough", () => {
    expect(run([{ file: null, inMatch: true }, { file: "G1.slp", inMatch: true }, { file: null }])).toEqual([
      false,
      false,
      true,
    ]);
  });

  it("a new connection after a disconnect starts over", () => {
    expect(
      run([{ file: null }, { file: null, connected: false }, { file: "G3.slp", inMatch: true }, { file: null }]),
    ).toEqual([true, false, false, true]);
  });
});
