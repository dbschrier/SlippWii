import setupBroadcastIpc from "@broadcast/setup";
import setupCardSetupIpc from "@card_setup/setup";
import setupConsoleIpc from "@console/setup";
import { DolphinManager } from "@dolphin/manager";
import setupDolphinIpc from "@dolphin/setup";
import setupRemoteIpc from "@remote/setup";
import setupReplaysIpc from "@replays/setup";
import { SettingsManager } from "@settings/settings_manager";
import setupSettingsIpc from "@settings/setup";
import setupShareIpc from "@share/setup";
import setupWiiStorageIpc from "@wii_storage/setup";

import { AppUpdater } from "./app_updater";
import { BrowserWindowManager } from "./browser_window_manager";
import type { ConfigFlags } from "./flags/flags";
import setupMainIpc from "./setup";

export function installModules(flags: ConfigFlags) {
  const settingsManager = new SettingsManager();
  const appUpdater = new AppUpdater(settingsManager);
  const dolphinManager = new DolphinManager(settingsManager);
  setupDolphinIpc({ dolphinManager });
  const { getSpectateController } = setupBroadcastIpc({ settingsManager, dolphinManager });
  setupReplaysIpc();
  setupSettingsIpc({ settingsManager, dolphinManager });
  setupConsoleIpc({ dolphinManager, settingsManager });
  setupWiiStorageIpc({ settingsManager });
  setupCardSetupIpc();
  setupShareIpc({ settingsManager, dolphinManager });
  setupRemoteIpc({ dolphinManager, settingsManager, getSpectateController });
  const browserWindowManager = new BrowserWindowManager();
  setupMainIpc({ dolphinManager, settingsManager, flags, browserWindowManager, appUpdater });
  return { dolphinManager, settingsManager, browserWindowManager, appUpdater };
}
