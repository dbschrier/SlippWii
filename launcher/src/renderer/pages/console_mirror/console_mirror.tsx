import type { DiscoveredConsoleInfo } from "@console/types";
import { SpectatingCard } from "./share/spectating_card";
import { ConnectionStatus } from "@console/types";
import { css } from "@emotion/react";
import styled from "@emotion/styled";
import AddIcon from "@mui/icons-material/Add";
import LiveTvIcon from "@mui/icons-material/LiveTv";
import type { StoredConnection } from "@settings/types";
import Collapse from "@mui/material/Collapse";
import React from "react";

import { DualPane } from "@/components/dual_pane";
import { Button } from "@/components/form/button";
import type { EditConnectionType } from "@/lib/console_connection";
import {
  addConsoleConnection,
  connectionForFoundConsole,
  deleteConsoleConnection,
  editConsoleConnection,
} from "@/lib/console_connection";
import { useConsoleDiscoveryStore } from "@/lib/hooks/use_console_discovery";
import { useSettings, useSpectateSlpPath } from "@/lib/hooks/use_settings";
import { openJoinPanel, useShareStore } from "@/lib/share/sessions";

import { AddConnectionDialog } from "./add_connection_dialog/add_connection_dialog";
import { ConsoleAutoConnectToggle } from "./console_auto_connect_toggle/console_auto_connect_toggle";
import { ConsoleMirrorMessages as Messages } from "./console_mirror.messages";
import { NewConnectionList } from "./new_connection_list/new_connection_list";
import { SavedConnectionsList } from "./saved_connections_list/saved_connections_list";

const Outer = styled.div`
  display: flex;
  flex-flow: column;
  flex: 1;
  position: relative;
  min-width: 0;
`;

export const ConsoleMirror = React.memo(() => {
  const [modalOpen, setModalOpen] = React.useState(false);
  const spectating = useShareStore((st) => st.join?.stage === "watching");
  const [currentFormValues, setCurrentFormValues] = React.useState<Partial<StoredConnection> | undefined>();
  const savedConnections = useSettings((store) => store.connections);
  const savedIps = savedConnections.map((conn) => conn.ipAddress);
  const availableConsoles = useConsoleDiscoveryStore((store) => store.consoleItems);
  const connectedConsoles = useConsoleDiscoveryStore((store) => store.connectedConsoles);
  const [spectateSlpPath] = useSpectateSlpPath();
  const savedMacs = savedConnections.map((conn) => conn.mac?.toLowerCase()).filter(Boolean);
  // (a saved Wii is matched by its address too: at a new IP it is not a new Wii)
  const consoleItemsToShow = availableConsoles.filter(
    (item) => !savedIps.includes(item.ip) && !savedMacs.includes(item.mac.toLowerCase()),
  );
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

  // One click (or all at once): saved with the defaults, each Wii's games in a folder of its own
  // name; the app then connects to it by itself (use_console_auto_mirror.ts)
  const addFoundConsoles = async (items: DiscoveredConsoleInfo[]) => {
    for (const item of items) {
      await addConsoleConnection(connectionForFoundConsole(item, spectateSlpPath));
    }
  };

  const onCancel = () => {
    setModalOpen(false);
    setCurrentFormValues(undefined);
  };

  const onSubmit = async (data: EditConnectionType) => {
    if (currentFormValues && currentFormValues.id !== undefined) {
      // We're editing an existing connection
      await editConsoleConnection(currentFormValues.id, data);
    } else {
      // This is a new connection
      await addConsoleConnection(data);
    }

    // Close the dialog
    onCancel();
  };

  return (
    <Outer>
      <div
        css={css`
          display: flex;
          flex: 1;
          position: relative;
          overflow: hidden;
        `}
      >
        <DualPane
          id="console-mirror-page"
          leftSide={
            <div
              css={css`
                padding-right: 10px;
                padding-left: 20px;
                flex: 1;
              `}
            >
              <div
                css={css`
                  display: flex;
                  align-items: center;
                `}
              >
                <h1>{Messages.consoleMirror()}</h1>
              </div>
              <div
                css={css`
                  display: flex;
                  align-items: center;
                  gap: 16px;
                `}
              >
                <Button onClick={() => setModalOpen(true)} startIcon={<AddIcon />}>
                  {Messages.newConnection()}
                </Button>
                <Button onClick={() => openJoinPanel()} startIcon={<LiveTvIcon />}>
                  Spectate
                </Button>
                <ConsoleAutoConnectToggle />
              </div>
              <SpectatingCard />
              {/* (the same gap under the buttons with or without the group labels) */}
              {/* (the same gap under the buttons when there is no Spectating group; it gives way as one opens) */}
              <Collapse in={!spectating} timeout={300}>
                <div style={{ height: 20 }} />
              </Collapse>
              <SavedConnectionsList
                availableConsoles={availableConsoles}
                onEdit={(conn) => {
                  setCurrentFormValues(conn);
                  setModalOpen(true);
                }}
                onDelete={(conn) => deleteConsoleConnection(conn.id)}
              />
            </div>
          }
          rightSide={
            <div
              css={css`
                padding: 20px;
                padding-left: 10px;
                flex: 1;
              `}
            >
              <NewConnectionList
                isScanning={true}
                consoleItems={consoleItemsToShow}
                onClick={(item) => void addFoundConsoles([item])}
                onAddAll={() => void addFoundConsoles(consoleItemsToShow)}
                othersOnly={savedConnections.length > 0}
              />
            </div>
          }
          style={{ gridTemplateColumns: "auto 400px" }}
        />
      </div>
      <AddConnectionDialog
        open={modalOpen}
        selectedConnection={currentFormValues}
        onSubmit={onSubmit}
        onCancel={onCancel}
        disabled={consoleIsConnected(currentFormValues?.ipAddress)}
      />
    </Outer>
  );
});
