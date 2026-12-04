import type { SlippWiiAnnouncement } from "@console/types";
import { ConnectionStatus } from "@console/types";
import { css } from "@emotion/react";
import styled from "@emotion/styled";
import ArrowCircleUpIcon from "@mui/icons-material/ArrowCircleUp";
import CreateIcon from "@mui/icons-material/Create";
import DeleteIcon from "@mui/icons-material/Delete";
import LinkOffIcon from "@mui/icons-material/LinkOff";
import MoreHorizIcon from "@mui/icons-material/MoreHoriz";
import SdStorageIcon from "@mui/icons-material/SdStorage";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import IconButton from "@mui/material/IconButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import type { StoredConnection } from "@settings/types";
import React from "react";
import { useNavigate } from "react-router-dom";

import type { PillKind } from "@/components/status_pill";
import { StatusPill } from "@/components/status_pill";
import { buildMirrorConfig } from "@/lib/console_connection";
import { useConsoleDiscoveryStore } from "@/lib/hooks/use_console_discovery";
import { heardFrom, useHeardWiis } from "@/lib/hooks/use_heard_wiis";
import { useLatestRelease } from "@/lib/hooks/use_latest_release";
import { useIsoPath } from "@/lib/hooks/use_settings";
import { useToasts } from "@/lib/hooks/use_toasts";
import { useShareStore } from "@/lib/share/sessions";
import { wiiVersionState } from "@/lib/versions";
import { useServices } from "@/services";
import { ReactComponent as WiiIcon } from "@/styles/images/wii_icon.svg";

import { ShareDialog } from "../share/share_dialog";
import { WiiStorageDialog } from "../wii_storage_dialog/wii_storage_dialog";
import { GamePreview } from "./game_preview";
import { SavedConnectionItemMessages as Messages } from "./saved_connection_item.messages";

type SavedConnectionItemProps = {
  isAvailable?: boolean;
  status: number;
  isMirroring: boolean;
  nickname?: string;
  currentFilename?: string;
  filePath?: string | null;
  mac?: string;
  slippwii?: SlippWiiAnnouncement;
  connection: StoredConnection;
  onEdit: (conn: StoredConnection) => void;
  onDelete: (conn: StoredConnection) => void;
};

export const SavedConnectionItem = ({
  connection,
  onEdit,
  onDelete,
  status,
  isMirroring,
  nickname,
  isAvailable,
  filePath,
  mac,
  slippwii,
}: SavedConnectionItemProps) => {
  const { showError } = useToasts();
  const navigate = useNavigate();
  const [storageOpen, setStorageOpen] = React.useState(false);
  const [shareOpen, setShareOpen] = React.useState(false);
  const [shareLong, setShareLong] = React.useState(false);
  const [moreMenu, setMoreMenu] = React.useState<HTMLElement | null>(null);
  const shareStage = useShareStore((s) => s.shares[connection.ipAddress]?.stage);
  const sharing = shareStage === "live" || shareStage === "connecting" || shareStage === "code";
  const friendWatching = useShareStore((s) => {
    const st = s.shares[connection.ipAddress];
    return st?.stage === "live" && st.watching;
  });
  const { consoleService } = useServices();
  const optOutOfConsoleAutoConnect = useConsoleDiscoveryStore((store) => store.optOutOfConsoleAutoConnect);
  const allowConsoleAutoConnect = useConsoleDiscoveryStore((store) => store.allowConsoleAutoConnect);
  const onConnect = React.useCallback(async () => {
    // Manually connecting re-opts the console into console auto-connect.
    allowConsoleAutoConnect(connection.ipAddress);
    await consoleService.connectToConsoleMirror(buildMirrorConfig(connection, nickname));
  }, [consoleService, connection, nickname, allowConsoleAutoConnect]);
  const [isoPath] = useIsoPath();
  const { showWarning } = useToasts();
  const onMirror = React.useCallback(() => {
    // (Dolphin shows a mirrored game with Melee from a disc image on this computer: none set yet,
    // the place to choose it, instead of an empty Dolphin)
    if (!isoPath) {
      showWarning("To mirror here, choose your Melee disc image (NTSC 1.02) in Settings.");
      navigate("/settings/melee-options");
      return;
    }
    consoleService.startMirroring(connection.ipAddress).catch(showError);
  }, [consoleService, connection, showError, isoPath, showWarning, navigate]);
  const onDisconnect = () => {
    // Manually disconnecting opts the console out of console auto-connect for this session.
    optOutOfConsoleAutoConnect(connection.ipAddress);
    void consoleService.disconnectFromConsole(connection.ipAddress);
  };
  const statusName =
    status === ConnectionStatus.DISCONNECTED && isAvailable ? Messages.available() : renderStatusName(status);
  const isConnected = status !== ConnectionStatus.DISCONNECTED;
  const latest = useLatestRelease();
  const heard = heardFrom(
    useHeardWiis((st) => st.byMac),
    mac,
  );
  const version = wiiVersionState((slippwii ?? heard ?? undefined)?.version, heard === null && !slippwii, latest);
  const name = nickname ?? connection.consoleNick ?? connection.ipAddress;
  const pill: PillKind = isMirroring
    ? "live"
    : status === ConnectionStatus.CONNECTED
    ? "connected"
    : status === ConnectionStatus.DISCONNECTED
    ? isAvailable
      ? "ready"
      : "offline"
    : "connecting";
  const statusLabel =
    pill === "live" && friendWatching
      ? Messages.watchingBoth()
      : friendWatching
      ? Messages.watchingFriend()
      : pill === "live"
      ? Messages.watching()
      : statusName;
  const menuItems: { label: string; icon: React.ReactNode; onClick: () => void; disabled?: boolean }[] = [
    ...(isConnected && mac
      ? [{ label: Messages.storage(), icon: <SdStorageIcon fontSize="small" />, onClick: () => setStorageOpen(true) }]
      : []),
    ...(isConnected
      ? [{ label: Messages.disconnect(), icon: <LinkOffIcon fontSize="small" />, onClick: onDisconnect }]
      : []),
    { label: Messages.edit(), icon: <CreateIcon fontSize="small" />, onClick: () => onEdit(connection) },
    {
      label: Messages.remove(),
      icon: <DeleteIcon fontSize="small" />,
      onClick: () => onDelete(connection),
      disabled: isConnected,
    },
  ];

  return (
    <Outer>
      {/* one row: the Wii, what it is doing, and what can be done */}
      <div
        css={css`
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 14px 14px 12px 16px;
        `}
      >
        <WiiIcon fill="#ffffff" width="30px" css={{ flexShrink: 0 }} />
        <div
          css={css`
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 4px;
          `}
        >
          <span css={titleRowStyle}>
            <Tooltip title={connection.ipAddress} placement="top-start">
              <span css={titleStyle}>{name}</span>
            </Tooltip>
            <StatusPill kind={pill === "live" || friendWatching ? "live" : pill} label={statusLabel} />
          </span>
          {version.kind !== "unknown" && (
            // (one quiet line: the version, and when a newer release is out, a calm link to it)
            <span
              css={css`
                display: flex;
                align-items: center;
                gap: 6px;
                font-size: 12px;
                color: var(--text-dim);
              `}
            >
              <Tooltip
                placement="bottom-start"
                title={version.exact ? "" : "SlippWii 1.8.3 and older don't report their exact version"}
              >
                <span>Version: {version.version}</span>
              </Tooltip>
              {version.kind === "update" && (
                <Tooltip
                  placement="bottom-start"
                  title={`SlippWii ${version.latest} is out. Everything works as it is; to update, put this Wii's SD card in this computer and open Wii Setup.`}
                >
                  <button
                    onClick={() => navigate("/landing")}
                    css={css`
                      all: unset;
                      cursor: pointer;
                      display: inline-flex;
                      align-items: center;
                      gap: 3px;
                      color: #8ccfff;
                      transition: color 150ms ease;
                      &::before {
                        content: "·";
                        color: var(--text-dim);
                        margin-right: 3px;
                      }
                      &:hover {
                        color: #b8e2ff;
                        text-decoration: underline;
                      }
                    `}
                  >
                    <ArrowCircleUpIcon sx={{ fontSize: 14 }} />
                    Update available
                  </button>
                </Tooltip>
              )}
            </span>
          )}
        </div>
        <div
          css={css`
            display: flex;
            align-items: center;
            gap: 8px;
            flex-shrink: 0;
          `}
        >
          {isConnected ? (
            <>
              <Button
                size="small"
                variant="contained"
                disableElevation={true}
                onClick={onMirror}
                disabled={isMirroring}
              >
                {isMirroring ? Messages.watchingHere() : Messages.watch()}
              </Button>
              <Button
                size="small"
                variant="outlined"
                color={sharing ? "primary" : "inherit"}
                // (Shift held: a long invite, for telling a network that blocks the link from a short-code problem)
                onClick={(e) => {
                  setShareLong(e.shiftKey);
                  setShareOpen(true);
                }}
              >
                {friendWatching ? Messages.inviteOn() : Messages.invite()}
              </Button>
            </>
          ) : (
            <Button size="small" variant="contained" disableElevation={true} onClick={onConnect}>
              {Messages.connect()}
            </Button>
          )}
          <IconButton size="small" aria-label={Messages.more()} onClick={(e) => setMoreMenu(e.currentTarget)}>
            <MoreHorizIcon fontSize="small" />
          </IconButton>
          <Menu anchorEl={moreMenu} open={!!moreMenu} onClose={() => setMoreMenu(null)}>
            {menuItems.map((item) => (
              <MenuItem
                key={item.label}
                disabled={item.disabled}
                onClick={() => {
                  setMoreMenu(null);
                  item.onClick();
                }}
              >
                <ListItemIcon>{item.icon}</ListItemIcon>
                <ListItemText primary={item.label} />
              </MenuItem>
            ))}
          </Menu>
        </div>
      </div>
      {isConnected && (
        <div
          css={css`
            padding: 0 14px;
          `}
        >
          <GamePreview
            filePath={filePath}
            waiting={
              slippwii?.state === "menu"
                ? "In the SlippWii menu"
                : slippwii?.state === "melee"
                ? "In Melee's menus"
                : slippwii?.state === "match"
                ? "A game is starting"
                : null
            }
          />
        </div>
      )}
      <ShareDialog
        ip={connection.ipAddress}
        wiiName={name}
        open={shareOpen}
        longCode={shareLong}
        onClose={() => setShareOpen(false)}
      />
      {mac && (
        <WiiStorageDialog
          wii={{ ip: connection.ipAddress, mac, name }}
          open={storageOpen && isConnected}
          onClose={() => setStorageOpen(false)}
        />
      )}
    </Outer>
  );
};

const Outer = styled(Card)`
  display: flex;
  flex-direction: column;
  min-width: 0;
  border-radius: 14px;
  background-color: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.08);
  background-image: none;
  padding-bottom: 14px;
  transition: border-color 200ms ease, background-color 200ms ease;
  &:hover {
    border-color: rgba(93, 184, 255, 0.28);
  }
  /* (a Wii that is not connected: its row alone) */
  &:not(:has(> div + div)) {
    padding-bottom: 2px;
  }
`;

const titleStyle = css`
  font-size: 17px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const titleRowStyle = css`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
`;

const renderStatusName = (status: number) => {
  switch (status) {
    case ConnectionStatus.CONNECTED:
      return Messages.connected();
    case ConnectionStatus.CONNECTING:
      return Messages.connecting();
    case ConnectionStatus.RECONNECT_WAIT:
      return Messages.reconnecting();
    case ConnectionStatus.DISCONNECTED:
      return Messages.disconnected();
    default:
      return Messages.unknownStatus(status);
  }
};
