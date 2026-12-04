import { css } from "@emotion/react";
import styled from "@emotion/styled";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import log from "electron-log";
import debounce from "lodash/debounce";
import React, { useMemo } from "react";

import { useDolphinActions } from "@/lib/dolphin/use_dolphin_actions";
import { useAppUpdate } from "@/lib/hooks/use_app_update";
import { useSettingsModal } from "@/lib/hooks/use_settings_modal";
import { useToasts } from "@/lib/hooks/use_toasts";
import { useServices } from "@/services";
import slippiLogo from "@/styles/images/slippwii_logo.svg";
import { platformTitleBarStyles } from "@/styles/platform_title_bar_styles";

import { HeaderMessages as Messages } from "./header.messages";
import type { MenuItem } from "./main_menu";
import { MainMenu } from "./main_menu";

const isMac = window.electron.bootstrap.isMac;

const OuterBox = styled(Box)`
  background: radial-gradient(circle at left, #1a5fb4, transparent 30%);
  background-color: var(--purple);
  height: 70px;
`;

export const Header = ({ menuItems }: { menuItems: readonly MenuItem[] }) => {
  const { open } = useSettingsModal();

  return (
    <OuterBox
      css={css`
        display: flex;
        justify-content: space-between;
        ${platformTitleBarStyles()}
      `}
    >
      <div
        css={css`
          display: flex;
          align-items: center;
          padding-left: 5px;
        `}
      >
        <CheckForUpdatesButton />
        <MainMenu menuItems={menuItems} />
      </div>
      <Box display="flex" alignItems="center">
        <Tooltip title={Messages.settings()}>
          <IconButton
            onClick={() => open()}
            css={css`
              opacity: 0.5;
              margin-right: 10px;
            `}
            size="large"
          >
            <SettingsOutlinedIcon />
          </IconButton>
        </Tooltip>
      </Box>
    </OuterBox>
  );
};

const CheckForUpdatesButton = () => {
  const { dolphinService } = useServices();
  const { updateDolphin } = useDolphinActions(dolphinService);
  const { checkForAppUpdates } = useAppUpdate();
  const { showInfo, showError } = useToasts();
  const [checkingForUpdates, setCheckingForUpdates] = React.useState(false);

  const checkForUpdatesHandler = useMemo(() => {
    const checkForUpdates = async () => {
      setCheckingForUpdates(true);
      try {
        const updateResult = await checkForAppUpdates();
        if (updateResult && !updateResult.updateAvailable) {
          showInfo(Messages.noUpdateAvailable());
        }
        await updateDolphin();
      } catch (err) {
        log.error(err);
        showError(Messages.failedToGetUpdates());
      } finally {
        setCheckingForUpdates(false);
      }
    };
    return debounce(checkForUpdates, 500);
  }, [checkForAppUpdates, updateDolphin, showInfo, showError]);

  return (
    <Tooltip title={checkingForUpdates ? Messages.checkingForUpdates() : Messages.checkForUpdates()}>
      <Button
        style={isMac ? { marginTop: 10 } : undefined}
        onClick={checkForUpdatesHandler}
        disabled={checkingForUpdates}
      >
        {/* (the version under the logo, always: which launcher this is, at a glance) */}
        <span style={{ display: "flex", flexDirection: "column", alignItems: "center", lineHeight: 1 }}>
          <img src={slippiLogo} width="96px" />
          <span
            style={{
              marginTop: 3,
              fontSize: 11,
              letterSpacing: 0.4,
              color: "rgba(255, 255, 255, 0.55)",
              textTransform: "none",
            }}
          >
            {__VERSION__}
          </span>
        </span>
      </Button>
    </Tooltip>
  );
};
