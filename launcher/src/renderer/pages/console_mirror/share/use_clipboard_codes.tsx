import React from "react";

import { useToasts } from "@/lib/hooks/use_toasts";
import { noticeClipboard } from "@/lib/share/sessions";

import { EndedDialog } from "./ended_dialog";
import { JoinDialog } from "./join_dialog";

/**
 * Mounted once for the whole app: when it comes to the front, a copied invite opens Remote
 * spectate, and a copied reply connects the friend. Also holds the Spectate panel, so it
 * opens whatever page is showing.
 */
export const ClipboardCodes = () => {
  const { showSuccess, showError } = useToasts();
  React.useEffect(() => {
    const look = () => {
      noticeClipboard()
        .then((r) => r?.kind === "reply" && showSuccess("Your friend is connecting..."))
        .catch(showError);
    };
    window.addEventListener("focus", look);
    look();
    return () => window.removeEventListener("focus", look);
  }, [showSuccess, showError]);
  return (
    <>
      <JoinDialog />
      <EndedDialog />
    </>
  );
};
