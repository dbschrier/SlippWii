import { css } from "@emotion/react";
import type { WiiStorageListing } from "@wii_storage/types";

import { meterParts, size } from "./storage_meter_parts";

const COLORS = { copied: "#4cd787", wiiOnly: "#5db8ff", other: "#8a94a6" };
const LEVEL = { ok: "var(--text-primary)", low: "#f2c94c", full: "#ff6b6b" };

/** The Wii's replay drive: how full, with what (copied here, only on the Wii, other), how many more games fit */
export const StorageMeter = ({ listing }: { listing: WiiStorageListing }) => {
  const p = meterParts(listing);
  const pct = (n: number) => (p.total ? `${(n * 100) / p.total}%` : "0%");
  const segments = [
    { key: "copied", value: p.copied, label: "Copied here", color: COLORS.copied },
    { key: "wiiOnly", value: p.wiiOnly, label: "Only on the Wii", color: COLORS.wiiOnly },
    { key: "other", value: p.other, label: "Other", color: COLORS.other },
  ];
  return (
    <div
      css={css`
        width: 340px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      `}
      title={`${size(p.free)} free of ${size(p.total)}`}
    >
      <div
        css={css`
          display: flex;
          align-items: baseline;
          justify-content: space-between;
        `}
      >
        <span
          css={css`
            font-size: 16px;
            font-weight: 600;
            color: ${LEVEL[p.level]};
            transition: color 250ms ease;
          `}
        >
          {size(p.free)} free
          <span
            css={css`
              font-size: 12px;
              font-weight: 400;
              color: var(--text-dim);
              margin-left: 6px;
            `}
          >
            of {size(p.total)}
          </span>
        </span>
        {p.moreGames !== null && (
          <span
            css={css`
              font-size: 12px;
              color: var(--text-secondary);
            `}
          >
            ≈ {p.moreGames.toLocaleString()} more games
          </span>
        )}
      </div>
      <div
        css={css`
          display: flex;
          height: 8px;
          border-radius: 4px;
          overflow: hidden;
          background: rgba(255, 255, 255, 0.08);
        `}
      >
        {segments.map((s) => (
          <div
            key={s.key}
            style={{ width: pct(s.value), background: s.color }}
            css={css`
              transition: width 400ms ease;
              & + & {
                box-shadow: inset 1px 0 0 rgba(11, 22, 40, 0.6);
              }
            `}
          />
        ))}
      </div>
      <div
        css={css`
          display: flex;
          gap: 12px;
          font-size: 11px;
          color: var(--text-dim);
          white-space: nowrap;
        `}
      >
        {segments
          .filter((s) => s.value > 0)
          .map((s) => (
            <span key={s.key}>
              <span
                css={css`
                  display: inline-block;
                  width: 7px;
                  height: 7px;
                  border-radius: 50%;
                  margin-right: 5px;
                `}
                style={{ background: s.color }}
              />
              {s.label} {size(s.value)}
            </span>
          ))}
      </div>
    </div>
  );
};
