/**
 * Ejecting a card, on every OS, even while the system still looks at it.
 *
 * On macOS, Spotlight (mds_stores) starts indexing a card as soon as files are written to it, and
 * an eject is refused while it does ("Unmount was dissented by ... mds_stores", seen 2026-11-28 and
 * 2026-12-02). So a card set up here is marked never to be indexed (.metadata_never_index at its
 * root: the Wii does not mind it), an eject is tried again for up to 15 s, and then, everything
 * already written and flushed, forced.
 */
import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";

const run = promisify(execFile);

export async function keepSpotlightOff(root: string, platform = process.platform): Promise<void> {
  if (platform !== "darwin") {
    return;
  }
  await fs.promises.writeFile(path.join(root, ".metadata_never_index"), "").catch(() => undefined);
}

export type Runner = (cmd: string, args: string[]) => Promise<unknown>;

/**
 * `tries` attempts, `waitMs` apart, then (macOS) a forced unmount after a sync. Throws only when
 * even that fails.
 */
export async function ejectCard(
  root: string,
  platform = process.platform,
  exec: Runner = (cmd, args) => run(cmd, args),
  tries = 8,
  waitMs = 2000,
): Promise<void> {
  if (platform === "win32") {
    const letter = root.replace(/[\\/:]+$/, "");
    await exec("powershell.exe", [
      "-NoProfile",
      "-Command",
      `(New-Object -ComObject Shell.Application).Namespace(17).ParseName('${letter}:').InvokeVerb('Eject')`,
    ]);
    return;
  }
  if (platform !== "darwin") {
    await exec("sync", []).catch(() => undefined);
    await exec("umount", [root]).catch(() => exec("udisksctl", ["unmount", "-b", root]));
    return;
  }
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      await exec("diskutil", ["eject", root]);
      return;
    } catch (err) {
      last = err;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  // (everything is written and closed; what holds it now only reads it)
  await exec("sync", []).catch(() => undefined);
  try {
    await exec("diskutil", ["unmount", "force", root]);
    await exec("diskutil", ["eject", root]).catch(() => undefined);
  } catch {
    throw last instanceof Error ? last : new Error("The card could not be ejected");
  }
}
