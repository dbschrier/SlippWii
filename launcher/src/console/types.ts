// Re-export the ConnectionStatus type from slippi-js/node so that the renderer can use it
export const enum ConnectionStatus {
  DISCONNECTED = 0,
  CONNECTING = 1,
  CONNECTED = 2,
  RECONNECT_WAIT = 3,
}

export const enum Ports {
  DEFAULT = 51441,
  LEGACY = 666,
  RELAY_START = 53741,
}

export type ConsoleMirrorStatusUpdate = {
  status: number;
  isMirroring: boolean;
  filename: string | undefined;
  /** SlippWii: the whole path of the file being written now (Share follows it) */
  filePath?: string | null;
  nickname: string;
  nintendontVersion: string | undefined;
};

export type MirrorConfig = {
  id: number;
  ipAddress: string;
  port: number;
  folderPath: string;
  isRealtime: boolean;
  enableRelay: boolean;
  autoSwitcherSettings?: AutoSwitcherSettings;
  useNicknameFolders: boolean;
  nickname?: string;
  /** SlippWii: the Wii's address; its games are recorded into its own folder (wii_storage/layout.ts) */
  mac?: string;
};

export type AutoSwitcherSettings = {
  sourceName: string;
  ip: string;
  port: string;
  password?: string;
};

/** SlippWii's part of a Wii's announcement (after Slippi's 48 bytes): what it runs and where it is */
export type SlippWiiAnnouncement = {
  version: string;
  /** the file service's protocol version; 0: none (Storage needs a SlippWii with one) */
  files: number;
  state: "menu" | "melee" | "match";
};

export type DiscoveredConsoleInfo = {
  ip: string;
  mac: string;
  name: string | undefined;
  firstFound: string;
  /** a Wii running SlippWii that says so (older SlippWii and Slippi Nintendont: undefined) */
  slippwii?: SlippWiiAnnouncement;
};

export const enum MirrorEvent {
  LOG = "LOG",
  ERROR = "ERROR",
  NEW_FILE = "NEW_FILE",
  MIRROR_STATUS_CHANGE = "MIRROR_STATUS_CHANGE",
}

export type ConsoleService = {
  connectToConsoleMirror(config: MirrorConfig): Promise<void>;
  disconnectFromConsole(ip: string): Promise<void>;
  startMirroring(ip: string): Promise<void>;
  /** SlippWii: asks for every connected Wii's status again (after the window opened or reloaded) */
  resendStatuses(): Promise<void>;
  startDiscovery(): Promise<void>;
  stopDiscovery(): Promise<void>;
  onDiscoveredConsolesUpdated(handle: (consoles: DiscoveredConsoleInfo[]) => void): () => void;
  onConsoleMirrorErrorMessage(handle: (message: string) => void): () => void;
  onConsoleMirrorStatusUpdated(
    handle: (result: { ip: string; info: Partial<ConsoleMirrorStatusUpdate> }) => void,
  ): () => void;
};
