import { ConnectionStatus } from "@console/types";
import React from "react";

import { getConnectionsToConsoleAutoConnect } from "@/lib/console_auto_connect";
import { buildMirrorConfig, editConsoleConnection, movedConnection } from "@/lib/console_connection";
import { useConsoleDiscoveryStore } from "@/lib/hooks/use_console_discovery";
import { rememberAnnouncements } from "@/lib/hooks/use_heard_wiis";
import { useEnableConsoleAutoConnect, useIsoPath, useSettings } from "@/lib/hooks/use_settings";
import { useToasts } from "@/lib/hooks/use_toasts";
import { shouldCopy } from "@/lib/storage/when_to_copy";
import { useServices } from "@/services";

/**
 * SlippWii Launcher: listens for consoles on the network for as long as the app is open (not only
 * while the Console Mirror page is shown), and connects to every saved console as soon as it
 * announces itself. A Wii running SlippWii announces itself ("SLIP_READY", UDP 20582) every 10 s
 * while Melee runs and nothing is connected to it, so nobody types an IP address.
 */
export const useConsoleAutoMirror = () => {
  const { consoleService } = useServices();
  const { showError } = useToasts();
  const savedConnections = useSettings((store) => store.connections);
  const availableConsoles = useConsoleDiscoveryStore((store) => store.consoleItems);
  const connectedConsoles = useConsoleDiscoveryStore((store) => store.connectedConsoles);
  const optOutIps = useConsoleDiscoveryStore((store) => store.consoleAutoConnectOptOutIps);

  // (Melee on this computer, for Mirror: Slippi Launcher's, taken by itself if none is set yet)
  const [isoPath, setIsoPath] = useIsoPath();
  React.useEffect(() => {
    if (!isoPath) {
      void window.electron.cardSetup
        .findMeleeIso()
        .then((found) => {
          if (found) {
            void setIsoPath(found);
          }
        })
        .catch(() => undefined);
    }
    // (once, at launch)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // (what each Wii says of itself, kept: it stops announcing once connected)
  React.useEffect(() => rememberAnnouncements(availableConsoles), [availableConsoles]);

  // (the window just opened or reloaded: the Wiis already connected say how they are, else they
  // would show offline and Connect would seem to do nothing)
  React.useEffect(() => {
    consoleService.resendStatuses().catch(() => undefined);
  }, [consoleService]);
  const [enabled] = useEnableConsoleAutoConnect();

  React.useEffect(() => {
    consoleService.startDiscovery().catch(showError);
    return () => {
      void consoleService.stopDiscovery();
    };
  }, [consoleService, showError]);

  // A saved Wii found at a new IP (the router's DHCP): its saved connection follows it, by address
  React.useEffect(() => {
    for (const item of availableConsoles) {
      const moved = movedConnection(savedConnections, item);
      if (moved) {
        const { id, ...rest } = moved;
        void editConsoleConnection(id, { ...rest, ipAddress: item.ip }).catch(showError);
      }
    }
  }, [availableConsoles, savedConnections, showError]);

  // IPs a connect was issued for and no status has come back from yet (no duplicate connects)
  const inFlightRef = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    const inFlightIps = inFlightRef.current;
    for (const [ip, info] of Object.entries(connectedConsoles)) {
      if (info.status === ConnectionStatus.DISCONNECTED) {
        inFlightIps.delete(ip);
      }
    }
    const toConnect = getConnectionsToConsoleAutoConnect({
      enabled,
      savedConnections,
      // (a Wii in SlippWii's menu has no game to mirror yet)
      availableIps: new Set(availableConsoles.filter((item) => item.slippwii?.state !== "menu").map((item) => item.ip)),
      connectedConsoles,
      inFlightIps,
      optedOutIps: new Set(Object.keys(optOutIps)),
    });
    for (const conn of toConnect) {
      inFlightIps.add(conn.ipAddress);
      consoleService.connectToConsoleMirror(buildMirrorConfig(conn)).catch((err) => {
        inFlightIps.delete(conn.ipAddress);
        showError(err);
      });
    }
  }, [enabled, availableConsoles, savedConnections, connectedConsoles, optOutIps, consoleService, showError]);

  // Each connected Wii's new files are copied by themselves: once when it connects (not in a
  // match: then at its end), and after each of its games (the mirror's file closes). Only for a Wii connected to, and one at a time
  // per Wii; the Wii itself paces or holds a transfer in a match (so_fileserve.h).
  const lastFileRef = React.useRef<Record<string, string | null | undefined>>({});
  const syncingRef = React.useRef<Set<string>>(new Set());
  React.useEffect(() => {
    for (const [ip, info] of Object.entries(connectedConsoles)) {
      const connected = info.status === ConnectionStatus.CONNECTED;
      const before = lastFileRef.current[ip];
      const now = info.filename ?? null;
      lastFileRef.current[ip] = connected ? now : undefined;
      const saved = savedConnections.find((c) => c.ipAddress === ip);
      const found = availableConsoles.find((c) => c.ip === ip);
      if (!shouldCopy({ connected, before, now, inMatch: found?.slippwii?.state === "match" })) {
        continue;
      }
      const mac = saved?.mac ?? found?.mac;
      if (!mac || syncingRef.current.has(ip)) {
        continue;
      }
      syncingRef.current.add(ip);
      void window.electron.wiiStorage
        .sync({ ip, mac, name: info.nickname ?? saved?.consoleNick ?? found?.name })
        .catch(() => undefined)
        .finally(() => syncingRef.current.delete(ip));
    }
  }, [connectedConsoles, savedConnections, availableConsoles]);
};
