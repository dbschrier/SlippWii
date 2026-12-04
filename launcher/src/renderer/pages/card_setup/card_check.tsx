import type { CheckItem, CheckStatus } from "@card_setup/verify";
import { css } from "@emotion/react";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import CircularProgress from "@mui/material/CircularProgress";
import React from "react";

const LOOK: Record<CheckStatus, { icon: React.ReactNode; color: string }> = {
  ok: { icon: <CheckCircleOutlineIcon />, color: "#6fcf97" },
  warn: { icon: <WarningAmberIcon />, color: "#f2c94c" },
  problem: { icon: <ErrorOutlineIcon />, color: "#ff8a80" },
  info: { icon: <InfoOutlinedIcon />, color: "var(--text-dim)" },
};

const FILES_SHOWN = 4;

/**
 * Wii Setup's card check, under the chosen drive: one line per thing SlippWii needs (file system,
 * its files, Melee, room for replays), worst first. Reads only; what to do is said on each line.
 */
export const CardCheck = ({ items, error }: { items: CheckItem[] | null; error?: string | null }) => {
  const order: CheckStatus[] = ["problem", "warn", "info", "ok"];
  const sorted = items ? [...items].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status)) : null;
  const problems = items?.filter((i) => i.status === "problem").length ?? 0;
  return (
    <div
      css={css`
        margin-top: 18px;
        padding: 14px 16px 6px;
        border-radius: 12px;
        /* (solid: the bubbles behind the screen don't show through the words) */
        background: rgba(16, 30, 54, 0.96);
        position: relative;
        z-index: 1;
        border: 1px solid rgba(255, 255, 255, 0.08);
      `}
    >
      <div
        css={css`
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 8px;
          font-size: 12px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--text-dim);
        `}
      >
        <span>Drive Check</span>
        <span
          css={css`
            text-transform: none;
            letter-spacing: 0;
            font-size: 13px;
          `}
        >
          {error
            ? "Couldn't check this drive"
            : !items
            ? "Checking..."
            : problems
            ? `${problems} to fix`
            : items.some((i) => i.status === "warn")
            ? "Ready, with notes"
            : "Ready for the Wii"}
        </span>
      </div>
      {error ? (
        <Line status="warn" title={error} />
      ) : !sorted ? (
        <div
          css={css`
            display: flex;
            justify-content: center;
            padding: 10px 0 14px;
          `}
        >
          <CircularProgress size={20} />
        </div>
      ) : (
        sorted.map((i) => <Line key={i.id} {...i} />)
      )}
    </div>
  );
};

const Line = ({ status, title, detail, files }: Omit<CheckItem, "id">) => (
  <div
    css={css`
      display: flex;
      gap: 10px;
      padding: 7px 0 9px;
      & + & {
        border-top: 1px solid rgba(255, 255, 255, 0.06);
      }
      & > svg {
        font-size: 19px;
        margin-top: 1px;
        flex-shrink: 0;
        color: ${LOOK[status].color};
      }
    `}
  >
    {LOOK[status].icon}
    <div
      css={css`
        min-width: 0;
      `}
    >
      <div
        css={css`
          font-size: 14px;
        `}
      >
        {title}
      </div>
      {detail && (
        <div
          css={css`
            font-size: 13px;
            color: var(--text-dim);
            margin-top: 2px;
          `}
        >
          {detail}
        </div>
      )}
      {files && files.length > 0 && (
        <div
          css={css`
            font-family: ui-monospace, Menlo, Consolas, monospace;
            font-size: 12px;
            color: var(--text-dim);
            margin-top: 4px;
            overflow-wrap: anywhere;
          `}
        >
          {files.slice(0, FILES_SHOWN).map((f) => (
            <div key={f}>{f}</div>
          ))}
          {files.length > FILES_SHOWN && <div>and {files.length - FILES_SHOWN} more</div>}
        </div>
      )}
    </div>
  </div>
);
