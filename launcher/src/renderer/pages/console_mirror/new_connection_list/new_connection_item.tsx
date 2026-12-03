import type { SlippWiiAnnouncement } from "@console/types";
import { css } from "@emotion/react";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";

import { slippWiiStateLabel, slippWiiVersionLabel } from "@/lib/slippwii_state";
import { ReactComponent as WiiIcon } from "@/styles/images/wii_icon.svg";

import { NewConnectionListMessages as Messages } from "./new_connection_list.messages";

type NewConnectionItemProps = {
  nickname?: string;
  slippwii?: SlippWiiAnnouncement;
  ip: string;
  onAdd: () => void;
};

const STATE_COLOR: Record<SlippWiiAnnouncement["state"], string> = {
  match: "#4cd787",
  melee: "#5db8ff",
  menu: "#9aa4b2",
};

/** A Wii heard on the network: what it is doing, and Connect */
export const NewConnectionItem = ({ ip, onAdd, nickname, slippwii }: NewConnectionItemProps) => {
  const state = slippWiiStateLabel(slippwii) ?? Messages.available();
  const version = slippWiiVersionLabel(slippwii);
  const dot = slippwii ? STATE_COLOR[slippwii.state] : "#5db8ff";
  return (
    <div
      css={css`
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 8px 10px;
        border-radius: 12px;
        margin-bottom: 6px;
        min-width: 0;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.08);
        transition: background 120ms, border-color 120ms;
        &:hover {
          background: rgba(93, 184, 255, 0.08);
          border-color: rgba(93, 184, 255, 0.35);
        }
      `}
    >
      <div
        css={css`
          position: relative;
          width: 36px;
          height: 36px;
          border-radius: 10px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: linear-gradient(180deg, rgba(93, 184, 255, 0.22), rgba(93, 184, 255, 0.06));
          flex-shrink: 0;
        `}
      >
        <WiiIcon fill="#ffffff" width="20px" />
        <span
          css={css`
            position: absolute;
            right: -2px;
            bottom: -2px;
            width: 11px;
            height: 11px;
            border-radius: 50%;
            background: ${dot};
            border: 2px solid #0e1a2e;
          `}
        />
      </div>
      <div
        css={css`
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 2px;
        `}
      >
        <Tooltip title={ip} placement="top-start">
          <span
            css={css`
              font-size: 14px;
              font-weight: 600;
              overflow: hidden;
              text-overflow: ellipsis;
              white-space: nowrap;
            `}
          >
            {nickname ?? ip}
          </span>
        </Tooltip>
        <span
          css={css`
            font-size: 12px;
            color: var(--text-dim);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          `}
        >
          {version ? `${state} · ${version}` : state}
        </span>
      </div>
      <Button size="small" variant="contained" disableElevation={true} onClick={onAdd} sx={{ flexShrink: 0 }}>
        {Messages.add()}
      </Button>
    </div>
  );
};
