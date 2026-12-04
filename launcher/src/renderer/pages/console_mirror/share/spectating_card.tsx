import { css } from "@emotion/react";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import LiveTvIcon from "@mui/icons-material/LiveTv";
import MoreHorizIcon from "@mui/icons-material/MoreHoriz";
import StopCircleOutlinedIcon from "@mui/icons-material/StopCircleOutlined";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import Collapse from "@mui/material/Collapse";
import React from "react";

import { StatusPill } from "@/components/status_pill";
import type { Delay } from "@/lib/share/sessions";
import { behindText, openJoinPanel, stopJoin, useShareStore, watchFriend } from "@/lib/share/sessions";

import { GamePreview } from "../saved_connections_list/game_preview";

/** A small label over a group of cards */
export const SectionLabel = ({ children }: React.PropsWithChildren) => (
  <div
    css={css`
      margin: 22px 0 10px 2px;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.8px;
      text-transform: uppercase;
      color: var(--text-dim);
    `}
  >
    {children}
  </div>
);

/**
 * A friend's Wii being spectated: laid out as a Wii's own card (the same row, strip and spacing),
 * with Watch (Dolphin, now and each game after), Stop, and ... (details). Only while spectating.
 */
export const SpectatingCard = () => {
  const current = useShareStore((s) => s.join);
  const [menu, setMenu] = React.useState<HTMLElement | null>(null);
  const watching = current?.stage === "watching";
  // (the last one watched: still drawn while the card eases closed)
  const last = React.useRef<Extract<typeof current, { stage: "watching" }> | null>(null);
  if (current?.stage === "watching") {
    last.current = current;
  }
  const join = last.current;
  return (
    <Collapse in={watching} timeout={300} unmountOnExit={true} onExited={() => (last.current = null)}>
      {join && (
        <div
          css={css`
            transition: opacity 300ms ease;
            opacity: ${watching ? 1 : 0};
          `}
        >
          <SpectatingBody join={join} menu={menu} setMenu={setMenu} />
          {/* (over the Wiis below, only while there is a Spectating group above them) */}
          <SectionLabel>Your Wiis</SectionLabel>
        </div>
      )}
    </Collapse>
  );
};

const SpectatingBody = ({
  join,
  menu,
  setMenu,
}: {
  join: { wii: string; file?: string; game?: string; delay?: Delay };
  menu: HTMLElement | null;
  setMenu: (el: HTMLElement | null) => void;
}) => {
  return (
    <>
      <SectionLabel>Spectating</SectionLabel>
      <div
        css={css`
          border-radius: 14px;
          padding-bottom: 14px;
          background-color: rgba(93, 184, 255, 0.07);
          border: 1px solid rgba(93, 184, 255, 0.35);
        `}
      >
        {/* the row: as on a Wii's own card */}
        <div
          css={css`
            display: flex;
            align-items: center;
            gap: 12px;
            padding: 14px 14px 12px 16px;
          `}
        >
          <LiveTvIcon sx={{ fontSize: 30, color: "#8ccfff", flexShrink: 0 }} />
          <div
            css={css`
              flex: 1;
              min-width: 0;
              display: flex;
              flex-direction: column;
              gap: 4px;
            `}
          >
            <span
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
            </span>
            <span
              css={css`
                font-size: 12px;
                color: var(--text-dim);
              `}
            >
              Shared by a friend
              {behindText(join.delay) && (
                <Tooltip
                  title={`From your friend's launcher to yours, measured every 2 seconds${
                    join.delay?.rttMs != null ? ` (network round trip ${Math.round(join.delay.rttMs)} ms)` : ""
                  }. Dolphin's own playback is not counted.`}
                >
                  <span> · {behindText(join.delay)}</span>
                </Tooltip>
              )}
            </span>
          </div>
          <div
            css={css`
              display: flex;
              align-items: center;
              gap: 8px;
              flex-shrink: 0;
            `}
          >
            <Tooltip title={join.file ? "Open their game in Dolphin" : "Waiting for their next game"}>
              <span>
                <Button
                  size="small"
                  variant="contained"
                  disableElevation={true}
                  disabled={!join.file}
                  onClick={() => void watchFriend()}
                >
                  Watch
                </Button>
              </span>
            </Tooltip>
            <IconButton size="small" aria-label="More" onClick={(e) => setMenu(e.currentTarget)}>
              <MoreHorizIcon fontSize="small" />
            </IconButton>
            <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
              <MenuItem
                onClick={() => {
                  setMenu(null);
                  openJoinPanel();
                }}
              >
                <ListItemIcon>
                  <InfoOutlinedIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText primary="Details" />
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setMenu(null);
                  stopJoin();
                }}
              >
                <ListItemIcon>
                  <StopCircleOutlinedIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText primary="Stop spectating" />
              </MenuItem>
            </Menu>
          </div>
        </div>
        <div
          css={css`
            padding: 0 14px;
          `}
        >
          <GamePreview filePath={join.file} waiting="Waiting for their next game" />
        </div>
      </div>
    </>
  );
};
