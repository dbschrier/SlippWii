import CloudDoneOutlinedIcon from "@mui/icons-material/CloudDoneOutlined";
import DownloadingIcon from "@mui/icons-material/Downloading";
import EqualizerIcon from "@mui/icons-material/Equalizer";
import EventIcon from "@mui/icons-material/Event";
import FiberManualRecordIcon from "@mui/icons-material/FiberManualRecord";
import LandscapeIcon from "@mui/icons-material/Landscape";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import SdStorageOutlinedIcon from "@mui/icons-material/SdStorageOutlined";
import TimerIcon from "@mui/icons-material/Timer";
import type { GameInfo } from "@replays/types";
import { stages as stageUtils } from "@slippi/slippi-js";
import type { StorageFile } from "@wii_storage/types";
import { groupBy } from "common/group_by";
import React from "react";

import { convertFrameCountToDurationString, monthDayHourFormat } from "@/lib/time";
import { getStageImage } from "@/lib/utils";
import type { ReplayDetail, ReplayFileAction } from "@/pages/replays/replay_browser/replay_file/replay_file";
import { ReplayFile } from "@/pages/replays/replay_browser/replay_file/replay_file";
import type { PlayerInfo } from "@/pages/replays/replay_browser/replay_file/team_elements/team_elements";

import { replayDateFromName } from "./storage_replay_name";

/** "Game_00224C004B76_20261130T003811.slp": the Wii names replays by the game's start, in UTC */
export { replayDateFromName };

const STATE: Record<StorageFile["state"], ReplayDetail> = {
  "on-pc": { Icon: CloudDoneOutlinedIcon, label: "On this PC" },
  "wii-only": { Icon: SdStorageOutlinedIcon, label: "Only on the Wii" },
  partial: { Icon: DownloadingIcon, label: "Part copied" },
  "in-progress": { Icon: FiberManualRecordIcon, label: "Recording now" },
};

type Props = {
  file: StorageFile;
  game: GameInfo | null | undefined;
  selectedIndex?: number;
  onToggle: () => void;
  onStats: () => void;
  onPlay: () => void;
  busy: boolean;
};

/** A replay on the Wii, drawn exactly as the Replays page draws one (its own component). */
export const StorageReplayRow = React.memo(function StorageReplayRow({
  file,
  game,
  selectedIndex,
  onToggle,
  onStats,
  onPlay,
  busy,
}: Props) {
  const stageInfo = game?.stageId != null ? stageUtils.getStageInfo(game.stageId) : undefined;
  const stageImage = stageInfo != null && stageInfo.id !== -1 ? getStageImage(stageInfo.id) : undefined;

  const players = React.useMemo((): PlayerInfo[][] => {
    if (!game) {
      return [];
    }
    const teams = Object.values(groupBy(game.players, (p) => (game.isTeams ? p.teamId : p.port)));
    return teams.map((team) =>
      team.map(
        (p): PlayerInfo => ({
          characterId: p.characterId,
          characterColor: p.characterColor,
          port: p.port,
          teamId: game.isTeams ? p.teamId : undefined,
          variant: p.connectCode ? "code" : "tag",
          text: p.connectCode || p.tag || (p.type === 1 ? "CPU" : `Player ${p.playerIndex + 1}`),
          isWinner: false,
        }),
      ),
    );
  }, [game]);

  const details = React.useMemo((): ReplayDetail[] => {
    const when = game?.startTime ? new Date(Date.parse(game.startTime)) : replayDateFromName(file.name);
    const out: ReplayDetail[] = [];
    if (when) {
      out.push({ Icon: EventIcon, label: monthDayHourFormat(when) ?? "" });
    }
    if (game?.lastFrame != null) {
      out.push({ Icon: TimerIcon, label: convertFrameCountToDurationString(game.lastFrame, "long") });
    }
    if (stageInfo) {
      out.push({ Icon: LandscapeIcon, label: stageInfo.name });
    }
    // (where a game is, only when it is not simply on this PC)
    if (file.state !== "on-pc") {
      out.push(STATE[file.state]);
    }
    return out;
  }, [game, file.name, file.state, stageInfo]);

  const recording = file.state === "in-progress";
  const actions = React.useMemo((): ReplayFileAction[] => {
    if (recording) {
      return [];
    }
    return [
      { Icon: EqualizerIcon, label: "Show stats", disabled: busy, onClick: (e) => (e.stopPropagation(), onStats()) },
      {
        Icon: PlayCircleOutlineIcon,
        label: "Watch",
        primary: true,
        disabled: busy,
        onClick: (e) => (e.stopPropagation(), onPlay()),
        isDolphinAction: true,
      },
    ];
  }, [busy, recording, onStats, onPlay]);

  return (
    <div
      onClick={recording ? undefined : onToggle}
      style={{
        cursor: recording ? "default" : "pointer",
        marginBottom: 8,
        // (its own stacking context: the row draws its stage picture a layer behind itself, which in a
        // dialog would otherwise be behind the dialog's own background)
        isolation: "isolate",
      }}
    >
      <ReplayFile
        fileName={file.name}
        backgroundImage={stageImage}
        selectedIndex={selectedIndex}
        players={players}
        details={details}
        actions={actions}
      />
    </div>
  );
});
