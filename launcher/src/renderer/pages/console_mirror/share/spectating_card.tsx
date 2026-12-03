import { css } from "@emotion/react";
import LiveTvIcon from "@mui/icons-material/LiveTv";
import Button from "@mui/material/Button";

import { StatusPill } from "@/components/status_pill";
import { openJoinPanel, stopJoin, useShareStore } from "@/lib/share/sessions";

import { GamePreview } from "../saved_connections_list/game_preview";

/**
 * A friend's Wii being spectated, at the top of Console Discovery: whose, live, the game on it (as
 * for a Wii of one's own), and Stop. Shown only while spectating.
 */
export const SpectatingCard = () => {
  const join = useShareStore((s) => s.join);
  if (join?.stage !== "watching") {
    return null;
  }
  return (
    <div
      css={css`
        margin-bottom: 14px;
        padding: 14px 14px 14px 16px;
        border-radius: 14px;
        background: linear-gradient(135deg, rgba(93, 184, 255, 0.1), rgba(255, 255, 255, 0.04));
        border: 1px solid rgba(93, 184, 255, 0.35);
      `}
    >
      <div
        css={css`
          display: flex;
          align-items: center;
          gap: 12px;
          margin-bottom: 10px;
        `}
      >
        <LiveTvIcon sx={{ color: "#8ccfff", fontSize: 28 }} />
        <div
          css={css`
            flex: 1;
            min-width: 0;
          `}
        >
          <div
            css={css`
              display: flex;
              align-items: center;
              gap: 10px;
            `}
          >
            <span
              css={css`
                font-size: 17px;
                font-weight: 600;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
              `}
            >
              {join.wii}
            </span>
            <StatusPill kind="live" label="Spectating" />
          </div>
          <div
            css={css`
              font-size: 12px;
              color: var(--text-dim);
              margin-top: 2px;
            `}
          >
            Shared by a friend
          </div>
        </div>
        <Button size="small" color="inherit" onClick={() => openJoinPanel()}>
          Details
        </Button>
        <Button size="small" variant="outlined" color="inherit" onClick={stopJoin}>
          Stop
        </Button>
      </div>
      <GamePreview filePath={join.file} waiting="Waiting for their next game" />
    </div>
  );
};
