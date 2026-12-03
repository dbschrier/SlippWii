import { css } from "@emotion/react";

export type PillKind = "live" | "connected" | "connecting" | "ready" | "offline";

const PILL_COLORS: Record<PillKind, string> = {
  live: "#21BA45",
  connected: "#21BA45",
  connecting: "#F2C94C",
  ready: "#5DB8FF",
  offline: "#939599",
};

/** A small rounded label with a dot: the console's state at a glance. */
export const StatusPill = ({ kind, label }: { kind: PillKind; label: string }) => {
  const color = PILL_COLORS[kind];
  return (
    <span
      css={css`
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 2px 10px 2px 8px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
        letter-spacing: 0.02em;
        color: ${color};
        background-color: ${color}1f;
        border: 1px solid ${color}55;
        transition: color 250ms ease, background-color 250ms ease, border-color 250ms ease;
      `}
    >
      <span
        css={css`
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background-color: ${color};
          transition: background-color 250ms ease;
          animation: ${kind === "live" || kind === "connecting" ? "pill-pulse 1.4s ease-in-out infinite" : "none"};
          @keyframes pill-pulse {
            50% {
              opacity: 0.35;
            }
          }
        `}
      />
      {label}
    </span>
  );
};
