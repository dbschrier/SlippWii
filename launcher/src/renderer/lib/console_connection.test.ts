import type { DiscoveredConsoleInfo } from "@console/types";
import { Ports } from "@console/types";
import { describe, expect, it } from "vitest";

import { getConnectionsToConsoleAutoConnect } from "./console_auto_connect";
import { buildMirrorConfig, connectionForFoundConsole, movedConnection } from "./console_connection";

const found = (ip: string, name?: string): DiscoveredConsoleInfo => ({
  ip,
  mac: "00:22:4c:00:00:01",
  name,
  firstFound: "2026-12-01T00:00:00Z",
});

describe("connectionForFoundConsole", () => {
  it("saves a found Wii with its address and name, and nothing typed", () => {
    const conn = connectionForFoundConsole(found("192.168.2.242", "SchrierWII"), "/slp/Spectate");
    expect(conn).toEqual({
      ipAddress: "192.168.2.242",
      port: Ports.DEFAULT,
      consoleNick: "SchrierWII",
      mac: "00:22:4c:00:00:01",
      folderPath: "/slp/Spectate",
      isRealtime: false,
      enableAutoSwitcher: false,
      enableRelay: false,
      useNicknameFolders: true,
    });
  });

  it("gives each Wii its own folder (by nickname), so two Wiis' games never mix", () => {
    const a = connectionForFoundConsole(found("10.0.0.2", "WiiA"), "/slp");
    const b = connectionForFoundConsole(found("10.0.0.3", "WiiB"), "/slp");
    expect(a.useNicknameFolders && b.useNicknameFolders).toBe(true);
    expect(a.folderPath).toBe(b.folderPath);
  });

  it("works for a console that announced no name", () => {
    const conn = connectionForFoundConsole(found("10.0.0.4"), "/slp");
    expect(conn.consoleNick).toBeUndefined();
    expect(conn.ipAddress).toBe("10.0.0.4");
  });

  it("makes a mirror config that connects on Slippi's port with no OBS switching", () => {
    const config = buildMirrorConfig({ id: 1, ...connectionForFoundConsole(found("10.0.0.5", "W"), "/slp") });
    expect(config.port).toBe(Ports.DEFAULT);
    expect(config.autoSwitcherSettings).toBeUndefined();
  });

  it("is connected by auto-connect as soon as it announces itself", () => {
    const saved = [{ id: 1, ...connectionForFoundConsole(found("10.0.0.6", "W"), "/slp") }];
    const toConnect = getConnectionsToConsoleAutoConnect({
      enabled: true,
      savedConnections: saved,
      availableIps: new Set(["10.0.0.6"]),
      connectedConsoles: {},
      inFlightIps: new Set(),
      optedOutIps: new Set(),
    });
    expect(toConnect.map((c) => c.ipAddress)).toEqual(["10.0.0.6"]);
  });

  it("connects several found Wiis at once (Connect all)", () => {
    const items = [found("10.0.0.7", "A"), found("10.0.0.8", "B"), found("10.0.0.9", "C")];
    const saved = items.map((item, i) => ({ id: i, ...connectionForFoundConsole(item, "/slp") }));
    const toConnect = getConnectionsToConsoleAutoConnect({
      enabled: true,
      savedConnections: saved,
      availableIps: new Set(items.map((i) => i.ip)),
      connectedConsoles: {},
      inFlightIps: new Set(),
      optedOutIps: new Set(),
    });
    expect(toConnect).toHaveLength(3);
  });
});

describe("movedConnection", () => {
  const saved = [{ id: 1, ipAddress: "10.0.0.2", mac: "00:22:4C:00:00:01" }];
  it("finds a saved Wii at a new IP by its address (in any case)", () => {
    expect(movedConnection(saved, found("10.0.0.9", "W"))?.id).toBe(1);
  });
  it("is null at the same IP, or for another Wii", () => {
    expect(movedConnection(saved, found("10.0.0.2", "W"))).toBeNull();
    expect(movedConnection(saved, { ...found("10.0.0.9", "W"), mac: "00:22:4c:00:00:02" })).toBeNull();
  });
});
