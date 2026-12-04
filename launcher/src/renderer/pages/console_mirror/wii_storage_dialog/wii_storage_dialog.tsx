import { css, keyframes } from "@emotion/react";
import CloseIcon from "@mui/icons-material/Close";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import FolderOpenOutlinedIcon from "@mui/icons-material/FolderOpenOutlined";
import HourglassEmptyIcon from "@mui/icons-material/HourglassEmpty";
import SdCardAlertIcon from "@mui/icons-material/SdCardAlert";
import WifiOffIcon from "@mui/icons-material/WifiOff";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import Tooltip from "@mui/material/Tooltip";
import type {
  ReplayInfos,
  StorageFile,
  StorageFolderName,
  StorageProgress,
  WiiRef,
  WiiStorageListing,
} from "@wii_storage/types";
import React from "react";

import { StatusPill } from "@/components/status_pill";
import { useDolphinActions } from "@/lib/dolphin/use_dolphin_actions";
import { useReplayBrowserNavigation } from "@/lib/hooks/use_replay_browser_list";
import { useReplayPresenter } from "@/lib/hooks/use_replays";
import { useServices } from "@/services";

import { groupByDay } from "./storage_days";
import { StorageMeter } from "./storage_meter";
import type { StorageProblem } from "./storage_problem";
import { storageProblem } from "./storage_problem";
import { replayDateFromName, StorageReplayRow } from "./storage_replay_row";

const storage = window.electron.wiiStorage;

/** how often an open Storage view reads the Wii's files again, for games that start and end */
const REFRESH_MS = 5000;

const MB = 1024 * 1024;
const mb = (n: number) => (n >= 100 * MB ? `${Math.round(n / MB)} MB` : `${(n / MB).toFixed(1)} MB`);

const LOG_STATE: Record<StorageFile["state"], { kind: "connected" | "ready" | "connecting" | "live"; label: string }> =
  {
    "on-pc": { kind: "connected", label: "On this PC" },
    "wii-only": { kind: "ready", label: "Only on the Wii" },
    partial: { kind: "connecting", label: "Part copied" },
    "in-progress": { kind: "live", label: "Being written" },
  };

/** "just now", "2 min ago", "1 h ago" */
export function sinceText(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 30) {
    return "just now";
  }
  if (s < 3600) {
    return `${Math.max(1, Math.round(s / 60))} min ago`;
  }
  return `${Math.round(s / 3600)} h ago`;
}

const newestFirst = (a: StorageFile, b: StorageFile) =>
  (replayDateFromName(b.name)?.getTime() ?? 0) - (replayDateFromName(a.name)?.getTime() ?? 0) ||
  b.name.localeCompare(a.name);

type Result = { done: string[]; kept: { name: string; reason: string }[] };

/** The Wii's files could not be read: what is wrong, in plain words, and it keeps trying */
const ProblemState = ({ problem, onRetry }: { problem: StorageProblem; onRetry: () => void }) => (
  <div
    css={css`
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 10px;
      padding: 64px 24px;
      max-width: 460px;
      margin: 0 auto;
      animation: ${fadeIn} 300ms ease both;
    `}
  >
    <div
      css={css`
        width: 64px;
        height: 64px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        background: ${problem.kind === "no-service" ? "rgba(242, 153, 74, 0.14)" : "rgba(93, 184, 255, 0.12)"};
        color: ${problem.kind === "no-service" ? "#f2994a" : "#8ccfff"};
        margin-bottom: 6px;
      `}
    >
      {problem.kind === "no-service" ? (
        <SdCardAlertIcon fontSize="large" />
      ) : problem.kind === "unreachable" ? (
        <WifiOffIcon fontSize="large" />
      ) : problem.kind === "busy" ? (
        <HourglassEmptyIcon fontSize="large" />
      ) : (
        <ErrorOutlineIcon fontSize="large" />
      )}
    </div>
    <div
      css={css`
        font-size: 18px;
        font-weight: 600;
      `}
    >
      {problem.title}
    </div>
    <div
      css={css`
        color: var(--text-secondary);
        font-size: 14px;
        line-height: 1.5;
      `}
    >
      {problem.text}
    </div>
    {problem.detail && (
      <code
        css={css`
          font-size: 12px;
          color: var(--text-dim);
        `}
      >
        {problem.detail}
      </code>
    )}
    <Button sx={{ mt: 1 }} onClick={onRetry}>
      Try again
    </Button>
  </div>
);

const fadeIn = keyframes`
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: none; }
`;

export const WiiStorageDialog = ({ wii, open, onClose }: { wii: WiiRef; open: boolean; onClose: () => void }) => {
  const { dolphinService } = useServices();
  const { viewReplays } = useDolphinActions(dolphinService);
  const presenter = useReplayPresenter();
  const { goToReplayStatsPage } = useReplayBrowserNavigation();
  const [listing, setListing] = React.useState<WiiStorageListing | null>(null);
  const [infos, setInfos] = React.useState<ReplayInfos>({});
  const [tab, setTab] = React.useState<StorageFolderName>("replays");
  const [selected, setSelected] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  // (the Wii's files could not be read: why, until a read works again)
  const [problem, setProblem] = React.useState<StorageProblem | null>(null);
  const [progress, setProgress] = React.useState<StorageProgress | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState<string[] | null>(null);
  const infosRef = React.useRef<ReplayInfos>({});
  const [now, setNow] = React.useState(Date.now());
  const reading = React.useRef(false);

  // The Wii's files again, and the games of any replay not read yet (and of the one being recorded)
  const refresh = React.useCallback(async () => {
    if (reading.current) {
      return;
    }
    reading.current = true;
    try {
      const l = await storage.list(wii);
      setListing(l);
      setProblem(null);
      setNow(Date.now());
      const want = l.replays
        .filter((f) => !(f.name in infosRef.current) || f.state === "in-progress")
        .map((f) => f.name);
      if (want.length) {
        const got = await storage.replayInfo(wii, want);
        infosRef.current = { ...infosRef.current, ...got };
        setInfos(infosRef.current);
      }
      // (a file gone from the Wii is no longer selected)
      const names = new Set([...l.replays, ...l.logs].map((f) => f.name));
      setSelected((s) => s.filter((n) => names.has(n)));
    } catch (err) {
      setProblem(storageProblem(err instanceof Error ? err.message : String(err), wii.name ?? "This Wii"));
    } finally {
      reading.current = false;
    }
  }, [wii]);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    setSelected([]);
    setMessage(null);
    setProblem(null);
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    const offProgress = storage.onProgress((p) => p.ip === wii.ip && setProgress(p));
    const offChanged = storage.onChanged((ip) => ip === wii.ip && void refresh());
    return () => {
      clearInterval(timer);
      offProgress();
      offChanged();
    };
  }, [open, refresh, wii.ip]);

  const files = React.useMemo(
    () => (listing ? [...(tab === "replays" ? listing.replays : listing.logs)].sort(newestFirst) : []),
    [listing, tab],
  );
  const selectable = files.filter((f) => f.state !== "in-progress");
  const allSelected = selectable.length > 0 && selectable.every((f) => selected.includes(f.name));

  const run = async (label: string, action: () => Promise<Result>): Promise<Result | null> => {
    setBusy(label);
    setMessage(null);
    try {
      const r = await action();
      const kept = r.kept.length
        ? ` ${r.kept.length} not: ${r.kept[0].reason}${r.kept.length > 1 ? ", ..." : ""}.`
        : "";
      setMessage(`${label}: ${r.done.length} done.${kept}`);
      await refresh();
      return r;
    } catch (err) {
      setMessage(`${label} stopped: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const move = (names: string[]) =>
    void run("Move to this PC", () => storage.move(wii, tab, names)).then(() =>
      setSelected((s) => s.filter((n) => !names.includes(n))),
    );

  const watch = async (file: StorageFile) => {
    if (file.state === "on-pc" && listing) {
      viewReplays({ path: window.electron.path.join(listing.dir, file.name) });
      return;
    }
    const r = await run("Copying to watch", () => storage.copy(wii, "replays", [file.name]));
    if (r?.done.length) {
      viewReplays({ path: r.done[0] });
    }
  };

  // The Replays page's stats for a game: copied here first if it is only on the Wii
  const stats = async (file: StorageFile) => {
    let fullPath = listing ? window.electron.path.join(listing.dir, file.name) : "";
    if (file.state !== "on-pc") {
      const r = await run("Copying for its stats", () => storage.copy(wii, "replays", [file.name]));
      if (!r?.done.length) {
        return;
      }
      fullPath = r.done[0];
    }
    const game = infos[file.name];
    if (game) {
      presenter.selectFile({ id: fullPath, fileName: file.name, fullPath, game });
    }
    onClose();
    goToReplayStatsPage(fullPath);
  };

  const toggle = (name: string) => setSelected((s) => (s.includes(name) ? s.filter((n) => n !== name) : [...s, name]));

  const onPc = listing ? listing.replays.filter((f) => f.state === "on-pc").length : 0;

  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      fullWidth={true}
      maxWidth="lg"
      PaperProps={{ sx: { height: "88vh", backgroundColor: "var(--purple-darker)", backgroundImage: "none" } }}
    >
      {/* Header: the Wii, its drive */}
      <div
        css={css`
          display: flex;
          align-items: center;
          gap: 16px;
          padding: 18px 24px 8px;
        `}
      >
        <div
          css={css`
            flex: 1;
            min-width: 0;
          `}
        >
          <div
            css={css`
              font-size: 22px;
              font-weight: 600;
            `}
          >
            {wii.name ?? wii.ip}
          </div>
          <div
            css={css`
              font-size: 13px;
              color: var(--text-dim);
            `}
          >
            {!listing && problem
              ? problem.kind === "no-service"
                ? "Mirroring only"
                : "Files out of reach for now"
              : !listing
              ? "Reading the Wii's files..."
              : `${listing.replays.length} replays · ${
                  onPc === listing.replays.length
                    ? "all on this PC"
                    : `${listing.replays.length - onPc} only on the Wii`
                }`}
          </div>
        </div>
        {listing && <StorageMeter listing={listing} />}
        <IconButton onClick={onClose} disabled={!!busy} size="small">
          <CloseIcon />
        </IconButton>
      </div>

      {/* Toolbar: the tabs; the sync and the folder */}
      <div
        css={css`
          display: flex;
          align-items: center;
          gap: 4px;
          padding: 0 24px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        `}
      >
        <Tabs value={tab} onChange={(_e, v) => (setTab(v), setSelected([]))}>
          <Tab value="replays" label="Replays" />
          <Tab value="logs" label="Logs" />
        </Tabs>
        {selectable.length > 0 && !allSelected && (
          <Button
            size="small"
            sx={{ ml: 1 }}
            disabled={!!busy}
            onClick={() => setSelected(selectable.map((f) => f.name))}
          >
            Select all
          </Button>
        )}
        <div
          css={css`
            flex: 1;
          `}
        />
        <span
          css={css`
            font-size: 12px;
            color: var(--text-dim);
            margin-right: 4px;
          `}
        >
          {listing?.syncing
            ? "Syncing..."
            : listing?.lastSyncedAt
            ? `Synced ${sinceText(listing.lastSyncedAt, now)}`
            : "Not synced yet"}
        </span>
        <Button
          size="small"
          disabled={!!busy || !listing || listing.syncing}
          onClick={() => void run("Sync", () => storage.sync(wii))}
        >
          Sync now
        </Button>
        <Tooltip title="Open this Wii's folder">
          <span>
            <IconButton
              size="small"
              disabled={!listing}
              onClick={() => listing && window.electron.shell.openPath(listing.dir)}
            >
              <FolderOpenOutlinedIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      </div>

      {/* The selection's bar: only while something is selected */}
      {selected.length > 0 && (
        <div
          css={css`
            display: flex;
            align-items: center;
            gap: 8px;
            margin: 10px 24px 0;
            padding: 4px 8px 4px 14px;
            border-radius: 10px;
            background-color: rgba(93, 184, 255, 0.1);
            border: 1px solid rgba(93, 184, 255, 0.3);
          `}
        >
          <span
            css={css`
              font-size: 14px;
              flex: 1;
            `}
          >
            {selected.length} selected
          </span>
          <Button size="small" onClick={() => setSelected([])}>
            Clear
          </Button>
          <Button size="small" color="error" disabled={!!busy} onClick={() => setConfirmDelete(selected)}>
            Delete from Wii
          </Button>
          <Button
            size="small"
            variant="contained"
            disableElevation={true}
            disabled={!!busy}
            onClick={() => move(selected)}
          >
            Move to PC
          </Button>
        </div>
      )}

      {/* Busy, done, or a question */}
      {(busy || message || confirmDelete) && (
        <div
          css={css`
            padding: 10px 24px 0;
            font-size: 14px;
          `}
        >
          {confirmDelete ? (
            <div
              css={css`
                display: flex;
                align-items: center;
                gap: 10px;
              `}
            >
              <span>
                Delete {confirmDelete.length} file{confirmDelete.length > 1 ? "s" : ""} from the Wii for good? A copy on
                this PC is kept.
              </span>
              <Button
                size="small"
                variant="contained"
                color="error"
                disableElevation={true}
                onClick={() => {
                  const names = confirmDelete;
                  setConfirmDelete(null);
                  void run("Delete from the Wii", () => storage.remove(wii, tab, names));
                }}
              >
                Delete
              </Button>
              <Button size="small" onClick={() => setConfirmDelete(null)}>
                Cancel
              </Button>
            </div>
          ) : busy && progress ? (
            <>
              <div
                css={css`
                  margin-bottom: 4px;
                `}
              >
                {busy}: {progress.name} ({mb(progress.done)} of {mb(progress.size)})
              </div>
              <LinearProgress variant="determinate" value={(progress.done * 100) / Math.max(progress.size, 1)} />
            </>
          ) : busy ? (
            <div>{busy}...</div>
          ) : (
            <div
              css={css`
                color: var(--text-secondary);
              `}
            >
              {message}
            </div>
          )}
        </div>
      )}

      <DialogContent
        css={css`
          padding-top: 12px !important;
        `}
      >
        {problem && !listing ? (
          <ProblemState problem={problem} onRetry={() => void refresh()} />
        ) : !listing ? (
          <LinearProgress />
        ) : files.length === 0 ? (
          <div
            css={css`
              padding: 40px;
              text-align: center;
              color: var(--text-secondary);
            `}
          >
            Nothing here on the Wii.
            {tab === "replays" && (
              // (the one place this is said: where someone looks for the Wii's replays and finds none)
              <div
                css={css`
                  margin: 10px auto 0;
                  max-width: 420px;
                  font-size: 13px;
                  line-height: 1.5;
                  opacity: 0.8;
                `}
              >
                Games you mirror are saved on this computer. For the Wii to save them too, turn on Slippi Replays in
                SlippWii and use two drives (SD card and USB): they go on the one Melee isn&apos;t on.
              </div>
            )}
          </div>
        ) : tab === "replays" ? (
          groupByDay(files, (f) => replayDateFromName(f.name), new Date()).map((day) => (
            <React.Fragment key={day.key}>
              {/* (a day's heading: its games, and Select to choose them all) */}
              <div
                css={css`
                  position: sticky;
                  top: -12px;
                  z-index: 2;
                  display: flex;
                  align-items: baseline;
                  gap: 10px;
                  padding: 10px 4px 8px;
                  margin-bottom: 4px;
                  background: linear-gradient(180deg, var(--purple-darker) 80%, rgba(11, 22, 40, 0));
                `}
              >
                <span
                  css={css`
                    font-size: 15px;
                    font-weight: 600;
                  `}
                >
                  {day.title}
                </span>
                <span
                  css={css`
                    font-size: 13px;
                    color: var(--text-dim);
                  `}
                >
                  {day.items.length} game{day.items.length > 1 ? "s" : ""}
                </span>
                <span css={{ flex: 1 }} />
                {day.items.some((f) => f.state !== "in-progress") && (
                  <Button
                    size="small"
                    color="inherit"
                    sx={{ opacity: 0.75, minWidth: 0 }}
                    onClick={() => {
                      const names = day.items.filter((f) => f.state !== "in-progress").map((f) => f.name);
                      const all = names.every((n) => selected.includes(n));
                      setSelected(
                        all ? selected.filter((n) => !names.includes(n)) : [...new Set([...selected, ...names])],
                      );
                    }}
                  >
                    {day.items.filter((f) => f.state !== "in-progress").every((f) => selected.includes(f.name))
                      ? "Unselect"
                      : "Select"}
                  </Button>
                )}
              </div>
              {day.items.map((f) => {
                const i = selected.indexOf(f.name);
                return (
                  <StorageReplayRow
                    key={f.name}
                    file={f}
                    game={infos[f.name]}
                    selectedIndex={i >= 0 ? i : undefined}
                    busy={!!busy}
                    onToggle={() => toggle(f.name)}
                    onStats={() => void stats(f)}
                    onPlay={() => void watch(f)}
                  />
                );
              })}
            </React.Fragment>
          ))
        ) : (
          files.map((f) => (
            <div
              key={f.name}
              onClick={() => toggle(f.name)}
              css={css`
                display: flex;
                align-items: center;
                gap: 10px;
                padding: 8px 12px;
                margin-bottom: 6px;
                border-radius: 10px;
                cursor: pointer;
                border: 1px solid ${selected.includes(f.name) ? "rgba(255,255,255,0.7)" : "rgba(255,255,255,0.08)"};
                background: rgba(255, 255, 255, 0.04);
              `}
            >
              <div
                css={css`
                  flex: 1;
                  font-size: 14px;
                `}
              >
                {f.name}
              </div>
              <span
                css={css`
                  font-size: 13px;
                  color: var(--text-secondary);
                `}
              >
                {mb(f.size)}
              </span>
              <StatusPill kind={LOG_STATE[f.state].kind} label={LOG_STATE[f.state].label} />
            </div>
          ))
        )}
      </DialogContent>
    </Dialog>
  );
};
