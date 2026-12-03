/** Share (a friend far away watches your Wii) and Join (you watch a friend's), main-process side */
export type ShareChunk = { id: string; offset: number; data: string /* base64 */ };

export type ShareService = {
  /** follows a growing replay file (the mirror's game being played); its pieces come by onChunk */
  follow(path: string, from?: number): Promise<string>;
  stopFollowing(id: string): Promise<void>;
  onChunk(handle: (c: ShareChunk) => void): () => void;
  /** a friend's game coming in: a file for it here, its pieces, and Dolphin watching it */
  joinBegin(wiiName: string, gameName: string): Promise<string>;
  joinWrite(path: string, offset: number, data: string): Promise<boolean>;
  joinEnd(path: string): Promise<void>;
  joinWatch(path: string, wiiName: string): Promise<void>;
  /** closes the Dolphin showing that friend's Wii */
  joinClose(wiiName: string): Promise<void>;
};
