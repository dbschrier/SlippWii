import CastOutlinedIcon from "@mui/icons-material/CastOutlined";
import SdCardOutlinedIcon from "@mui/icons-material/SdCardOutlined";
import SlowMotionVideoIcon from "@mui/icons-material/SlowMotionVideo";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { HashRouter as Router, Navigate, Route, Routes } from "react-router-dom";

import { useAppStore } from "@/lib/hooks/use_app_store";
import { useConsoleAutoMirror } from "@/lib/hooks/use_console_auto_mirror";
import { useLastPageTracker } from "@/lib/hooks/use_last_page";
import { usePageRequestListeners } from "@/lib/hooks/use_page_request_listeners";
import { usePageNavigationShortcuts } from "@/lib/hooks/use_shortcuts";
import { CardSetupPage, cardSetupSeen } from "@/pages/card_setup/card_setup_page";
import { createConsoleMirrorPage } from "@/pages/console_mirror/create";
import { ClipboardCodes } from "@/pages/console_mirror/share/use_clipboard_codes";
import { NotFoundPage } from "@/pages/not_found/not_found_page";
import { createReplaysPage } from "@/pages/replays/create";
import { createSettingsPage } from "@/pages/settings/create";
import { createServiceProvider } from "@/services";
import type { Services } from "@/services/types";

import type { MainMenuItem } from "./app";
import { App as AppImpl } from "./app";
import { CreateAppMessages as Messages } from "./create.messages";

const OpenWiiSetup = () => <Navigate to="/landing" replace={true} />;

export function createApp({ services }: { services: Services }): {
  App: React.ComponentType;
} {
  const { Page: SettingsPage } = createSettingsPage();
  const { Page: ReplaysPage } = createReplaysPage();
  const { Page: ConsoleMirrorPage } = createConsoleMirrorPage();

  const menuItems: MainMenuItem[] = [
    {
      subpath: "card",
      title: () => Messages.cardSetup(),
      // (the setup's own full window, the same as a new launcher's first screen: one design, not two)
      Component: OpenWiiSetup,
      Icon: SdCardOutlinedIcon,
    },
    {
      subpath: "console",
      title: () => Messages.console(),
      Component: ConsoleMirrorPage,
      Icon: CastOutlinedIcon,
      default: true,
    },
    {
      subpath: "replays",
      title: () => Messages.replays(),
      Component: ReplaysPage,
      Icon: SlowMotionVideoIcon,
    },
  ];

  const navigationPaths = menuItems.map((item) => item.subpath);

  const MainAppPage = React.memo(() => {
    usePageNavigationShortcuts(navigationPaths);

    return <AppImpl menuItems={menuItems} />;
  });

  // A new person's launcher opens on Set up a card; once a card is set up there (or they say theirs
  // already is), on Console Discovery
  const RootRedirect = () => <Navigate to={cardSetupSeen() ? "/main" : "/landing"} replace={true} />;

  const AppRoutes = () => {
    const currentLanguage = useAppStore((state) => state.currentLanguage);

    // Track last non-settings URL for modal return navigation
    useLastPageTracker();

    // Then add the page request listeners
    usePageRequestListeners();

    // Find Wiis on the network and connect to saved ones, whatever page is open
    useConsoleAutoMirror();

    return (
      <>
        <ClipboardCodes />
        <Routes key={currentLanguage}>
          <Route path="/main/*" element={<MainAppPage />} />
          <Route path="/landing" element={<CardSetupPage standalone={true} />} />
          <Route path="/settings/*" element={<SettingsPage />} />
          <Route path="/" element={<RootRedirect />} />
          <Route element={<NotFoundPage />} />
        </Routes>
      </>
    );
  };

  const { ServiceProvider } = createServiceProvider({ services });

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        refetchIntervalInBackground: false,
        refetchOnMount: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        refetchInterval: false,
        retry: false,
      },
    },
  });

  // Providers need to be initialized before the rest of the app can use them
  const withProviders = (Component: React.ComponentType) => {
    return () => (
      <QueryClientProvider client={queryClient}>
        <ServiceProvider>
          <Router
            future={{
              v7_startTransition: true,
            }}
          >
            <Component />
          </Router>
        </ServiceProvider>
      </QueryClientProvider>
    );
  };

  return { App: withProviders(AppRoutes) };
}
