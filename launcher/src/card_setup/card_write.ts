/**
 * Writing a file on an SD card or USB drive, whole or not at all, on every OS: `data` is written
 * beside the file (name.new) and then renamed over it, so a card pulled out midway keeps a whole
 * file. Windows refuses that rename (EPERM, EACCES, EBUSY) when the old file is marked read-only,
 * or while something holds it open for a moment (an antivirus scanning it, Explorer showing it):
 * the read-only mark is taken off and the rename tried again, a few times, a little later each
 * time. A card that can't be written at all (its lock switch on) is said plainly, not as a code.
 */
import fs from "fs";
import path from "path";

const REFUSED = new Set(["EPERM", "EACCES", "EBUSY"]);
const TRIES = 6;
const WAIT_MS = 150; // (150, 300, ... 750 ms: an antivirus scan of a small file is done within that)

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const code = (err: unknown) => (err as NodeJS.ErrnoException)?.code ?? "";

export class CardWriteError extends Error {}

/** What to tell a person when the card wouldn't take `file` (after the tries) */
export function cardWriteMessage(err: unknown, file: string, root: string): string {
  const where = path.relative(root, file).split(path.sep).join("/") || file;
  const c = code(err);
  if (c === "EROFS") {
    return `The drive is read-only, so ${where} couldn't be written. If the SD card or its adapter has a lock switch, slide it up (unlocked), then try again.`;
  }
  if (c === "ENOSPC") {
    return `The drive is full: ${where} didn't fit. Make room on it, then try again.`;
  }
  if (REFUSED.has(c)) {
    return `The computer wouldn't let SlippWii write ${where}. If the SD card or its adapter has a lock switch, slide it up (unlocked). Close any window showing the drive, then try again.`;
  }
  return `${where} couldn't be written (${
    c || (err instanceof Error ? err.message : String(err))
  }). Try again, or another card.`;
}

/** Takes off a file's read-only mark (Windows: the file attribute; elsewhere: write permission) */
async function writable(file: string): Promise<void> {
  await fs.promises.chmod(file, 0o666).catch(() => undefined);
}

/** `data` in `target`, whole: written beside it, then put in its place (see the top of this file) */
export async function writeOver(target: string, data: Uint8Array, root: string): Promise<void> {
  const tmp = target + ".new";
  try {
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    // (one left from a try that stopped, perhaps read-only: out of the way first)
    await writable(tmp);
    await fs.promises.rm(tmp, { force: true }).catch(() => undefined);
    await fs.promises.writeFile(tmp, data);
  } catch (err) {
    throw new CardWriteError(cardWriteMessage(err, target, root));
  }
  let last: unknown = null;
  for (let n = 0; n < TRIES; n++) {
    try {
      await fs.promises.rename(tmp, target);
      return;
    } catch (err) {
      last = err;
      if (!REFUSED.has(code(err))) {
        break;
      }
      await writable(target);
      await sleep(WAIT_MS * (n + 1));
    }
  }
  // (still refused: copy over it and drop the .new, as a last way through)
  try {
    await writable(target);
    await fs.promises.copyFile(tmp, target);
    await fs.promises.rm(tmp, { force: true });
    return;
  } catch {
    throw new CardWriteError(cardWriteMessage(last, target, root));
  }
}
