import { app, dialog } from "electron";
import electronLog from "electron-log";
import path from "path";

import { addAccountToCard, findSlippiAccounts } from "./account";
import type { ReleaseSource } from "./bundled";
import { chooseRelease, readBundledRelease, readSavedReleases, saveRelease } from "./bundled";
import { inspectCard, listCards } from "./cards";
import { ejectCard, keepSpotlightOff } from "./eject";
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
import { findMeleeIso, MELEE_EXTENSIONS } from "./melee_iso";
import { installRelease, LATEST_MANIFEST_URL, readManifest, zipMatches } from "./release";
import type { SetupProgress, SetupResult } from "./types";
import { checkCard, compareRelease } from "./verify";
import { cardWriteMessage } from "./card_write";

const log = electronLog.scope("card_setup");

/**
 * SlippWii Launcher: setting up a Wii's SD card with one button (the Set up a card page). Nothing
 * is written but by setUp, which the person starts; a card is chosen from the removable drives
 * only; the play key is copied file to file and never read out or logged.
 */
export default function setupCardSetupIpc() {
  const progress = (p: SetupProgress) => void ipc_cardSetupProgressEvent.main!.trigger(p).catch(() => undefined);

  ipc_cardSetupListCards.main!.handle(async () =>
    Promise.all((await listCards()).map(async (c) => ({ ...c, contents: await inspectCard(c.root) }))),
  );

  ipc_cardSetupListAccounts.main!.handle(async () =>
    (await findSlippiAccounts()).map(({ uid, connectCode, displayName }) => ({ uid, connectCode, displayName })),
  );

  // (SLIPPWII_RELEASES_URL: another place to look, for testing an update without publishing one)
  const manifestUrl = process.env.SLIPPWII_RELEASES_URL ?? LATEST_MANIFEST_URL;
  let lastManifestText = "";
  const fetchManifest = async () => {
    const res = await fetch(manifestUrl);
    if (!res.ok) {
      throw new Error(`Could not reach SlippWii's releases (HTTP ${res.status})`);
    }
    lastManifestText = await res.text();
    return readManifest(lastManifestText);
  };

  ipc_cardSetupFindIso.main!.handle(async () => ({ path: await findMeleeIso() }));

  ipc_cardSetupChooseIso.main!.handle(async () => {
    const r = await dialog.showOpenDialog({
      title: "Choose your Melee disc image (NTSC 1.02)",
      properties: ["openFile"],
      filters: [{ name: "Melee disc image", extensions: MELEE_EXTENSIONS }],
    });
    return { path: r.canceled ? null : r.filePaths[0] ?? null };
  });

  // (the release to install: the newer of the launcher's own and the newest online)
  const bundledDir = () =>
    app.isPackaged
      ? path.join(process.resourcesPath, "slippwii-release")
      : path.join(app.getAppPath(), "..", "..", "assets", "slippwii-release");
  const savedDir = () => path.join(app.getPath("userData"), "slippwii-releases");

  /**
   * A newer release online than any here: downloaded, checked and kept, so cards can be updated to
   * it later, even offline. Once at launch (and before an install). Returns it, or null.
   */
  const keepNewest = async (): Promise<ReleaseSource | null> => {
    const chosen = await pickRelease().catch(() => null);
    if (!chosen || chosen.from !== "online") {
      return chosen;
    }
    const text = lastManifestText;
    const res = await fetch(chosen.manifest.zipUrl);
    if (!res.ok) {
      throw new Error(`Could not download SlippWii ${chosen.manifest.version} (HTTP ${res.status})`);
    }
    const zip = Buffer.from(await res.arrayBuffer());
    const to = await saveRelease(savedDir(), text, zip);
    log.info(`kept SlippWii ${chosen.manifest.version} for cards: ${to}`);
    return { ...chosen, from: "saved", zip };
  };
  setTimeout(() => void keepNewest().catch((err) => log.warn(`SlippWii release not kept: ${err}`)), 8000);

  const pickRelease = async (): Promise<ReleaseSource> => {
    const [bundled, saved, online] = await Promise.all([
      readBundledRelease(bundledDir()),
      readSavedReleases(savedDir()),
      fetchManifest().then(
        (manifest): ReleaseSource => ({ manifest, from: "online" }),
        () => null,
      ),
    ]);
    const chosen = chooseRelease(bundled, saved, online);
    if (!chosen) {
      throw new Error("Could not reach SlippWii's releases, and this launcher has none of its own");
    }
    return chosen;
  };

  ipc_cardSetupLatest.main!.handle(async () => {
    const { manifest: m } = await pickRelease();
    return { version: m.version, notes: m.notes, sizeBytes: m.size };
  });

  ipc_cardSetupRun.main!.handle(async (args) => {
    try {
      return await setUp(args);
    } catch (err) {
      // (the card's own refusals, said plainly: card_write.ts; anything else as it is)
      const c = (err as NodeJS.ErrnoException)?.code;
      log.warn(`card setup on ${args.root} stopped: ${err instanceof Error ? err.message : String(err)}`);
      if (c && ["EPERM", "EACCES", "EBUSY", "EROFS", "ENOSPC"].includes(c)) {
        throw new Error(cardWriteMessage(err, (err as NodeJS.ErrnoException).path ?? args.root, args.root));
      }
      throw err;
    }
  });

  const setUp = async ({
    root,
    install,
    uid,
  }: {
    root: string;
    install: boolean;
    uid?: string;
  }): Promise<SetupResult> => {
    const card = (await listCards()).find((c) => c.root === root);
    if (!card) {
      throw new Error("That card is no longer plugged in");
    }
    const result: SetupResult = {};
    await keepSpotlightOff(root);
    if (install) {
      progress({ root, step: "download" });
      // (the newest: kept here first when it is online, then installed from here)
      const chosen = await keepNewest();
      if (!chosen?.zip) {
        throw new Error("Could not reach SlippWii's releases, and this launcher has none of its own");
      }
      const m = chosen.manifest;
      const zip = chosen.zip;
      progress({ root, step: "verify" });
      if (!zipMatches(zip, m)) {
        throw new Error("The download is not the release SlippWii signed: nothing was written");
      }
      await installRelease(zip, root, card.freeBytes, (name, done, total) =>
        progress({ root, step: "install", detail: name, done, total }),
      );
      // (read back, every file, as the Wii's own updater does: a card that took a file wrongly is told)
      progress({ root, step: "verify" });
      const back = await compareRelease(zip, root);
      const bad = [...back.missing, ...back.changed];
      if (bad.length) {
        throw new Error(
          `SlippWii was written, but ${bad.length} of ${back.total} files did not read back the same (${bad
            .slice(0, 3)
            .join(", ")}). The drive may be failing: try again, or another SD card or USB drive.`,
        );
      }
      result.verified = back.total;
      result.installed = m.version;
      log.info(`installed SlippWii ${m.version} (${chosen.from}) on ${root}`);
    }
    if (uid) {
      progress({ root, step: "account" });
      const account = (await findSlippiAccounts()).find((a) => a.uid === uid);
      if (!account) {
        throw new Error("That Slippi account is no longer on this computer");
      }
      const r = await addAccountToCard(account, root);
      result.account = { file: r.file, signedIn: r.signedIn, otherSignedIn: r.otherSignedIn, codes: r.codes };
    }
    progress({ root, step: "done" });
    return result;
  };

  /** this computer's copy of one SlippWii release, to check a card against: the launcher's own or one kept */
  const releaseZip = async (version: string): Promise<Buffer | null> => {
    for (const dir of [bundledDir(), path.join(savedDir(), version)]) {
      const r = await readBundledRelease(dir);
      if (r?.zip && r.manifest.version === version) {
        return r.zip;
      }
    }
    return null;
  };

  ipc_cardSetupCheck.main!.handle(async ({ root }) => {
    const card = (await listCards()).find((c) => c.root === root);
    if (!card) {
      throw new Error("That card is no longer plugged in");
    }
    const { slippwiiVersion: version } = await inspectCard(root);
    const zip = version && version !== "unknown" ? await releaseZip(version) : null;
    return checkCard({ root, fileSystem: card.fileSystem, freeBytes: card.freeBytes, version, zip });
  });

  ipc_cardSetupEject.main!.handle(async ({ root }) => {
    await ejectCard(root);
    return {};
  });
}
