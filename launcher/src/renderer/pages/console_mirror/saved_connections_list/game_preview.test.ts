import { describe, expect, it } from "vitest";

import { clock, percentColor, winnersOf } from "./game_preview_logic";

const game: any = {
  isTeams: false,
  players: [
    { port: 1, teamId: 0 },
    { port: 2, teamId: 1 },
  ],
};
const live = (p: [number, number][], extra: any = {}) => ({
  frame: 1000,
  ended: true,
  countingDown: true,
  clockSeconds: 100,
  players: p.map(([stocks, percent], i) => ({ port: i + 1, stocks, percent })),
  ...extra,
});

describe("the preview", () => {
  it("reads the clock as m:ss", () => {
    expect(clock(480)).toBe("8:00");
    expect(clock(61.9)).toBe("1:01");
    expect(clock(0)).toBe("0:00");
  });

  it("colours damage from white to red", () => {
    expect(percentColor(0)).toBe("rgb(255, 255, 255)");
    expect(percentColor(300)).toBe("rgb(255, 80, 55)");
  });

  it("names the winner: last one standing, or on time most stocks then least percent", () => {
    expect([
      ...winnersOf(
        game,
        live([
          [2, 40],
          [0, 120],
        ]),
      ),
    ]).toEqual([1]);
    expect([
      ...winnersOf(
        game,
        live(
          [
            [1, 90],
            [1, 30],
          ],
          { clockSeconds: 0 },
        ),
      ),
    ]).toEqual([2]);
    expect([
      ...winnersOf(
        game,
        live([
          [3, 10],
          [2, 10],
        ]),
      ),
    ]).toEqual([]); // (left early)
    expect([...winnersOf(game, null)]).toEqual([]);
  });
});
