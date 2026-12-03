import type { DiscoveredConsoleInfo } from "@console/types";
import { ConnectionStatus } from "@console/types";
import { css } from "@emotion/react";
import styled from "@emotion/styled";
import HelpOutlineIcon from "@mui/icons-material/HelpOutline";
import type { StoredConnection } from "@settings/types";
import React from "react";

import { IconMessage } from "@/components/message";
import { useConsoleDiscoveryStore } from "@/lib/hooks/use_console_discovery";
import { useFlip } from "@/lib/hooks/use_flip";
import { useSettings } from "@/lib/hooks/use_settings";
import { useShareStore } from "@/lib/share/sessions";
import { orderWiis } from "@/lib/wii_order";

import { SavedConnectionItem } from "./saved_connection_item";
import { SavedConnectionsListMessages as Messages } from "./saved_connections_list.messages";

type SavedConnectionsListProps = {
  availableConsoles: DiscoveredConsoleInfo[];
  onDelete: (conn: StoredConnection) => void;
  onEdit: (conn: StoredConnection) => void;
};

export const SavedConnectionsList = ({ availableConsoles, onEdit, onDelete }: SavedConnectionsListProps) => {
  const connectedConsoles = useConsoleDiscoveryStore((store) => store.connectedConsoles);
  const savedConnections = useSettings((store) => store.connections);
  const shares = useShareStore((store) => store.shares);

  const consoleIsConnected = React.useCallback(
    (ipAddress?: string): boolean => {
      if (!ipAddress) {
        return false;
      }
      const status = connectedConsoles[ipAddress]?.status;
      return status != null && status !== ConnectionStatus.DISCONNECTED;
    },
    [connectedConsoles],
  );

  const ordered = orderWiis(savedConnections, (conn) => {
    const st = connectedConsoles[conn.ipAddress];
    const found = availableConsoles.find((item) => item.ip === conn.ipAddress);
    const status = st?.status ?? ConnectionStatus.DISCONNECTED;
    const share = shares[conn.ipAddress];
    return {
      name: st?.nickname ?? found?.name ?? conn.consoleNick ?? conn.ipAddress,
      connected: status === ConnectionStatus.CONNECTED,
      connecting: status === ConnectionStatus.CONNECTING || status === ConnectionStatus.RECONNECT_WAIT,
      available: Boolean(found),
      inMatch: Boolean(st?.filePath) || found?.slippwii?.state === "match",
      watched: Boolean(st?.isMirroring) || share?.stage === "live",
    };
  });
  const listRef = useFlip<HTMLDivElement>([ordered.map((c) => c.id).join(",")]);

  return (
    <Outer>
      {savedConnections.length === 0 ? (
        <IconMessage Icon={HelpOutlineIcon} label={Messages.noSavedConnections()} />
      ) : (
        // (what matters now first: lib/wii_order.ts; one Wii: the whole width; more: as many to a row as fit)
        <div
          ref={listRef}
          css={css`
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(520px, 1fr));
            gap: 12px;
            padding-bottom: 20px;
          `}
        >
          {ordered.map((conn) => {
            const consoleStatus = connectedConsoles[conn.ipAddress];
            const status = consoleStatus?.status;
            const isMirroring = consoleStatus?.isMirroring;
            const consoleInfo = availableConsoles.find((item) => item.ip === conn.ipAddress);
            return (
              <div key={conn.id} data-flip-key={conn.id} css={{ minWidth: 0 }}>
                <SavedConnectionItem
                  status={status ?? ConnectionStatus.DISCONNECTED}
                  isMirroring={isMirroring ?? false}
                  isAvailable={Boolean(consoleInfo)}
                  currentFilename={consoleStatus?.filename}
                  filePath={consoleStatus?.filePath}
                  nickname={consoleStatus?.nickname ?? consoleInfo?.name}
                  mac={conn.mac ?? consoleInfo?.mac}
                  slippwii={consoleInfo?.slippwii}
                  connection={conn}
                  onEdit={onEdit}
                  onDelete={(c) => {
                    if (!consoleIsConnected(c.ipAddress)) {
                      onDelete(c);
                    }
                  }}
                />
              </div>
            );
          })}
        </div>
      )}
    </Outer>
  );
};

const Outer = styled.div`
  display: flex;
  flex-direction: column;
  padding: 0 0 20px;
`;
