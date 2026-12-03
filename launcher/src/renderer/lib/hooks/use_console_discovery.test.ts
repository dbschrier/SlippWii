import { describe, expect, it } from "vitest";

import { useConsoleDiscoveryStore } from "./use_console_discovery";

describe("a console's status", () => {
  it("clears the file at a game's end (filename null), so the end is seen", () => {
    const { updateConsoleStatus } = useConsoleDiscoveryStore.getState();
    updateConsoleStatus({ ip: "10.0.0.2", info: { status: 1, filename: "Game_1.slp", filePath: "/slp/Game_1.slp" } });
    expect(useConsoleDiscoveryStore.getState().connectedConsoles["10.0.0.2"].filename).toBe("Game_1.slp");
    updateConsoleStatus({ ip: "10.0.0.2", info: { filename: null as any, filePath: null } });
    const c = useConsoleDiscoveryStore.getState().connectedConsoles["10.0.0.2"];
    expect(c.filename).toBeUndefined();
    expect(c.filePath).toBeNull();
    expect(c.status).toBe(1);
  });

  it("keeps what an update does not mention", () => {
    const { updateConsoleStatus } = useConsoleDiscoveryStore.getState();
    updateConsoleStatus({ ip: "10.0.0.3", info: { filename: "Game_2.slp" } });
    updateConsoleStatus({ ip: "10.0.0.3", info: { status: 2 } });
    expect(useConsoleDiscoveryStore.getState().connectedConsoles["10.0.0.3"].filename).toBe("Game_2.slp");
  });
});
