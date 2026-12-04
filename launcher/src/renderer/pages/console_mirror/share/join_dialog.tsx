import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import LinearProgress from "@mui/material/LinearProgress";
import React from "react";

import { EnterFade, SmoothHeight } from "@/components/motion";

import { closeJoinPanel, startJoin, stopJoin, useShareStore } from "@/lib/share/sessions";

import { CodeToPaste, CodeToSend, StepLine } from "./code_box";
import { buttonsCss, Done, subCss, titleCss, warnCss } from "./share_dialog";

/**
 * Spectate: a friend's Wii, from anywhere. Opens by itself when an invite is copied (it is
 * noticed when this app comes to the front), or from the Console Discovery page.
 */
export const JoinDialog = () => {
  const panel = useShareStore((s) => s.joinPanel);
  const state = useShareStore((s) => s.join);
  const [invite, setInvite] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (panel.open) {
      setInvite(panel.invite ?? "");
      setError(null);
    }
  }, [panel.open, panel.invite]);

  const spectate = async (code = invite) => {
    setError(null);
    setBusy(true);
    try {
      await startJoin(code);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const wii = state?.stage === "watching" ? state.wii : panel.wii;
  const fromInvite = !!panel.invite && !state;

  return (
    <Dialog open={panel.open} onClose={closeJoinPanel} fullWidth={true} maxWidth="sm">
      <DialogContent sx={{ p: 3.5 }}>
        <div css={titleCss}>Spectate</div>
        <div css={subCss}>
          {wii ? `${wii}'s games, live, in Dolphin.` : "Mirror a friend's Wii live, from anywhere."}
        </div>

        {/* (each stage fades in, and the dialog's height eases to it) */}
        <SmoothHeight>
          <EnterFade
            key={
              state?.stage === "watching"
                ? "watching"
                : state?.stage === "failed"
                ? "failed"
                : state
                ? "reply"
                : fromInvite
                ? "invite"
                : "paste"
            }
          >
            {state?.stage === "watching" ? (
              <Done>
                {state.game
                  ? `Mirroring ${state.wii}.`
                  : `Connected to ${state.wii}. Watch opens Dolphin once their next game starts.`}
              </Done>
            ) : state?.stage === "failed" ? (
              <div css={warnCss}>{state.reason}</div>
            ) : state ? (
              <>
                <StepLine n={2}>
                  {state.stage === "code"
                    ? `Reply copied. Send it back to ${wii ?? "your friend"}.`
                    : "Making your reply..."}
                </StepLine>
                {state.stage === "code" ? <CodeToSend code={state.code} /> : <LinearProgress />}
              </>
            ) : fromInvite ? (
              <>
                <StepLine n={1}>
                  {wii ? `${wii} shared their Wii with you.` : "A friend shared their Wii with you."}
                </StepLine>
                <Button variant="contained" size="large" disabled={busy} onClick={() => void spectate()}>
                  Spectate
                </Button>
              </>
            ) : (
              <>
                <StepLine>Copy the invite your friend sent, then press Paste.</StepLine>
                <CodeToPaste
                  label="Their invite (it starts with SWS)"
                  value={invite}
                  onChange={setInvite}
                  onSubmit={(code) => void spectate(code)}
                  submitLabel="Spectate"
                  busy={busy}
                />
              </>
            )}
          </EnterFade>
        </SmoothHeight>
        {error && <div css={warnCss}>{error}</div>}
        <div css={buttonsCss}>
          {state && (
            <Button color="inherit" onClick={() => (stopJoin(), closeJoinPanel())}>
              {state.stage === "watching" ? "Stop" : "Cancel"}
            </Button>
          )}
          <Button onClick={closeJoinPanel}>{state?.stage === "watching" ? "Done" : "Close"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
