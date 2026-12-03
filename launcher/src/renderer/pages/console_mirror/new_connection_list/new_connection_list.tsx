import type { DiscoveredConsoleInfo } from "@console/types";
import { css } from "@emotion/react";
import Button from "@mui/material/Button";

import { InfoBlock } from "@/components/info_block";
import { useFlip } from "@/lib/hooks/use_flip";
import { orderWiis } from "@/lib/wii_order";

import { NewConnectionItem } from "./new_connection_item";
import { NewConnectionListMessages as Messages } from "./new_connection_list.messages";
import { Radar } from "./radar";
type NewConnectionListProps = {
  isScanning?: boolean;
  /** some Wiis are added already: this list is only the others */
  othersOnly?: boolean;
  consoleItems: DiscoveredConsoleInfo[];
  onClick: (conn: DiscoveredConsoleInfo) => void;
  onAddAll?: () => void;
};

export const NewConnectionList = ({
  consoleItems,
  isScanning,
  onClick,
  onAddAll,
  othersOnly,
}: NewConnectionListProps) => {
  // (playing first, then in Melee, then in the SlippWii menu; by name)
  const sorted = orderWiis(consoleItems, (c) => ({
    name: c.name ?? c.ip,
    connected: false,
    connecting: false,
    available: true,
    inMatch: false,
    watched: false,
    rankHint: c.slippwii ? { match: 0, melee: 1, menu: 2 }[c.slippwii.state] : 1,
  }));
  const listRef = useFlip<HTMLDivElement>([sorted.map((c) => c.ip).join(",")]);
  return (
    <InfoBlock
      title={
        <div
          css={css`
            display: flex;
            justify-content: space-between;
            align-items: center;
          `}
        >
          <div
            css={css`
              display: flex;
              align-items: center;
              gap: 8px;
            `}
          >
            {Messages.newConnections()}
            {consoleItems.length > 0 && (
              <span
                css={css`
                  font-size: 12px;
                  font-weight: 600;
                  padding: 1px 8px;
                  border-radius: 10px;
                  background: rgba(93, 184, 255, 0.2);
                  color: #8ccfff;
                `}
              >
                {consoleItems.length}
              </span>
            )}
          </div>
          <div
            css={css`
              display: flex;
              align-items: center;
              gap: 10px;
            `}
          >
            {onAddAll && consoleItems.length > 1 && (
              <Button size="small" variant="outlined" color="inherit" onClick={onAddAll}>
                {Messages.connectAll()}
              </Button>
            )}
            {isScanning && consoleItems.length > 0 && <Radar size={22} icon={false} />}
          </div>
        </div>
      }
    >
      <div
        css={css`
          display: flex;
          flex-direction: column;
        `}
      >
        {consoleItems.length > 0 ? (
          <div
            ref={listRef}
            css={css`
              max-height: calc(100vh - 300px);
              overflow-y: auto;
              overflow-x: hidden;
              margin-right: -8px;
              padding-right: 8px;
            `}
          >
            {sorted.map((item) => {
              return (
                <div key={item.ip} data-flip-key={item.ip}>
                  <NewConnectionItem
                    onAdd={() => onClick(item)}
                    ip={item.ip}
                    nickname={item.name}
                    slippwii={item.slippwii}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div
            css={css`
              display: flex;
              flex-direction: column;
              align-items: center;
              text-align: center;
              gap: 6px;
              padding: 12px 8px 6px;
            `}
          >
            <Radar size={othersOnly ? 64 : 96} />
            <span
              css={css`
                font-size: 15px;
                font-weight: 600;
                margin-top: 4px;
              `}
            >
              {othersOnly ? Messages.noOthers() : Messages.looking()}
            </span>
            <span
              css={css`
                font-size: 13px;
                color: var(--text-dim);
                max-width: 260px;
              `}
            >
              {othersOnly ? Messages.othersHint() : Messages.consolesDetected()}
            </span>
          </div>
        )}
      </div>
    </InfoBlock>
  );
};
