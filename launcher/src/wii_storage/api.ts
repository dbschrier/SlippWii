/* eslint-disable import/no-default-export */
import {
  ipc_wiiStorageChangedEvent,
  ipc_wiiStorageCopy,
  ipc_wiiStorageGamePreview,
  ipc_wiiStorageList,
  ipc_wiiStorageMove,
  ipc_wiiStorageProgressEvent,
  ipc_wiiStorageRemove,
  ipc_wiiStorageReplayInfo,
  ipc_wiiStorageSync,
} from "./ipc";
import type { WiiStorageService } from "./types";

const wiiStorageApi: WiiStorageService = {
  async list(wii) {
    const { result } = await ipc_wiiStorageList.renderer!.trigger({ wii });
    return result;
  },
  async sync(wii) {
    const { result } = await ipc_wiiStorageSync.renderer!.trigger({ wii });
    return result;
  },
  async copy(wii, folder, names) {
    const { result } = await ipc_wiiStorageCopy.renderer!.trigger({ wii, folder, names });
    return result;
  },
  async move(wii, folder, names) {
    const { result } = await ipc_wiiStorageMove.renderer!.trigger({ wii, folder, names });
    return result;
  },
  async remove(wii, folder, names) {
    const { result } = await ipc_wiiStorageRemove.renderer!.trigger({ wii, folder, names });
    return result;
  },
  async gamePreview(path) {
    const { result } = await ipc_wiiStorageGamePreview.renderer!.trigger({ path });
    return result;
  },
  async replayInfo(wii, names) {
    const { result } = await ipc_wiiStorageReplayInfo.renderer!.trigger({ wii, names });
    return result;
  },
  onChanged(handle) {
    const { destroy } = ipc_wiiStorageChangedEvent.renderer!.handle(async ({ ip }) => handle(ip));
    return destroy;
  },
  onProgress(handle) {
    const { destroy } = ipc_wiiStorageProgressEvent.renderer!.handle(async (p) => handle(p));
    return destroy;
  },
};

export default wiiStorageApi;
