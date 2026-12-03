/* eslint-disable import/no-default-export */
import {
  ipc_joinBegin,
  ipc_joinClose,
  ipc_joinEnd,
  ipc_joinWatch,
  ipc_joinWrite,
  ipc_shareChunkEvent,
  ipc_shareFollow,
  ipc_shareStop,
} from "./ipc";
import type { ShareService } from "./types";

const shareApi: ShareService = {
  async follow(path, from) {
    return (await ipc_shareFollow.renderer!.trigger({ path, from })).result.id;
  },
  async stopFollowing(id) {
    await ipc_shareStop.renderer!.trigger({ id });
  },
  onChunk(handle) {
    const { destroy } = ipc_shareChunkEvent.renderer!.handle(async (c) => handle(c));
    return destroy;
  },
  async joinBegin(wiiName, gameName) {
    return (await ipc_joinBegin.renderer!.trigger({ wiiName, gameName })).result.path;
  },
  async joinWrite(path, offset, data) {
    return (await ipc_joinWrite.renderer!.trigger({ path, offset, data })).result.written;
  },
  async joinEnd(path) {
    await ipc_joinEnd.renderer!.trigger({ path });
  },
  async joinClose(wiiName) {
    await ipc_joinClose.renderer!.trigger({ wiiName });
  },
  async joinWatch(path, wiiName) {
    await ipc_joinWatch.renderer!.trigger({ path, wiiName });
  },
};

export default shareApi;
