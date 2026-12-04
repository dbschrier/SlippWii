/* eslint-disable import/no-default-export */
import {
  ipc_cardSetupCheck,
  ipc_cardSetupChooseIso,
  ipc_cardSetupEject,
  ipc_cardSetupFindIso,
  ipc_cardSetupLatest,
  ipc_cardSetupListAccounts,
  ipc_cardSetupListCards,
  ipc_cardSetupProgressEvent,
  ipc_cardSetupRun,
} from "./ipc";
import type { CardSetupService } from "./types";

const cardSetupApi: CardSetupService = {
  async listCards() {
    return (await ipc_cardSetupListCards.renderer!.trigger({})).result;
  },
  async listAccounts() {
    return (await ipc_cardSetupListAccounts.renderer!.trigger({})).result;
  },
  async findMeleeIso() {
    return (await ipc_cardSetupFindIso.renderer!.trigger({})).result.path;
  },
  async chooseMeleeIso() {
    return (await ipc_cardSetupChooseIso.renderer!.trigger({})).result.path;
  },
  async latestRelease() {
    return (await ipc_cardSetupLatest.renderer!.trigger({})).result;
  },
  async setUp(root, { install, uid }) {
    return (await ipc_cardSetupRun.renderer!.trigger({ root, install, uid })).result;
  },
  async check(root) {
    return (await ipc_cardSetupCheck.renderer!.trigger({ root })).result;
  },
  async eject(root) {
    await ipc_cardSetupEject.renderer!.trigger({ root });
  },
  onProgress(handle) {
    const { destroy } = ipc_cardSetupProgressEvent.renderer!.handle(async (p) => handle(p));
    return destroy;
  },
};

export default cardSetupApi;
