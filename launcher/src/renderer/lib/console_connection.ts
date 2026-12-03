import type { DiscoveredConsoleInfo, MirrorConfig } from "@console/types";
import { Ports } from "@console/types";
import type { StoredConnection } from "@settings/types";

export type EditConnectionType = Omit<StoredConnection, "id">;

export const buildMirrorConfig = (connection: StoredConnection, nickname?: string): MirrorConfig => {
  const config: MirrorConfig = {
    id: connection.id,
    ipAddress: connection.ipAddress,
    port: connection.port ?? Ports.DEFAULT,
    folderPath: connection.folderPath,
    isRealtime: connection.isRealtime,
    enableRelay: connection.enableRelay,
    useNicknameFolders: connection.useNicknameFolders,
    nickname,
    mac: connection.mac,
  };

  // Add OBS config if necessary
  if (connection.enableAutoSwitcher && connection.obsIP && connection.obsPort && connection.obsSourceName) {
    config.autoSwitcherSettings = {
      ip: connection.obsIP,
      port: connection.obsPort,
      password: connection.obsPassword,
      sourceName: connection.obsSourceName,
    };
  }

  return config;
};

export const addConsoleConnection = async (connection: EditConnectionType) => {
  await window.electron.settings.addNewConnection(connection);
};

export const editConsoleConnection = async (id: number, connection: EditConnectionType) => {
  await window.electron.settings.editConnection(id, connection);
};

export const deleteConsoleConnection = async (id: number) => {
  await window.electron.settings.deleteConnection(id);
};

/**
 * A console found on the network, as saved by one click: its games in a folder of its own name
 * under the spectate folder, no relay, no OBS switching, not realtime. Nobody types an IP.
 */
export const connectionForFoundConsole = (item: DiscoveredConsoleInfo, folderPath: string): EditConnectionType => ({
  ipAddress: item.ip,
  port: Ports.DEFAULT,
  consoleNick: item.name,
  mac: item.mac,
  folderPath,
  isRealtime: false,
  enableAutoSwitcher: false,
  enableRelay: false,
  useNicknameFolders: true,
});

/**
 * A found console that is a saved one by its network adapter address, at another IP (the router
 * gave it a new one): the saved connection with that IP, or null. Matched by address, never name.
 */
export const movedConnection = <T extends { ipAddress: string; mac?: string }>(
  saved: T[],
  found: DiscoveredConsoleInfo,
): T | null => {
  const mac = found.mac.toLowerCase();
  const conn = saved.find((c) => c.mac && c.mac.toLowerCase() === mac);
  return conn && conn.ipAddress !== found.ip ? conn : null;
};
