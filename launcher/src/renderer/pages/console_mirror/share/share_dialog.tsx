import { css } from "@emotion/react";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import LinearProgress from "@mui/material/LinearProgress";
import React from "react";

import { EnterFade, SmoothHeight } from "@/components/motion";

import { acceptJoinCode, behindText, startShare, stopShare, useShareStore } from "@/lib/share/sessions";

import { CodeToPaste, CodeToSend, StepLine } from "./code_box";

/**
 * Share: a friend mirrors this Wii's games from anywhere, in their own launcher. The invite
 * is copied by itself; their reply, once copied, is noticed when this app comes to the front.
 */
export const ShareDialog = ({
  ip,
  wiiName,
  open,
  onClose,
}: {
  ip: string;
  wiiName: string;
  open: boolean;
  onClose: () => void;
}) => {
  const state = useShareStore((s) => s.shares[ip]);
  const [reply, setReply] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open && (!state || state.stage === "stopped" || state.stage === "failed")) {
      setReply("");
      setError(null);
      void startShare(ip, wiiName).catch((e) => setError(String(e?.message ?? e)));
    }
    // (only when opened)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const connect = async () => {
    setError(null);
    try {
      await acceptJoinCode(ip, reply);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const live = state?.stage === "live";

  return (
    <Dialog open={open} onClose={onClose} fullWidth={true} maxWidth="sm">
      <DialogContent sx={{ p: 3.5 }}>
        <div css={titleCss}>Share {wiiName}</div>
        <div css={subCss}>A friend mirrors your games live, from anywhere, in SlippWii Launcher.</div>

        {/* (each stage fades in, and the dialog's height eases to it) */}
        <SmoothHeight>
          <EnterFade key={live ? "live" : state?.stage === "failed" ? "failed" : "steps"}>
            {live ? (
              <>
                <Done>
                  {state.watching
                    ? "Your friend is mirroring. Every game on this Wii goes to them as it's played."
                    : "Your friend left. Stop, then Share again."}
                </Done>
                {state.watching && (behindText(state.delay) || state.delay?.rttMs != null) && (
                  // (measured every 2 s, from this launcher to their copy of the game: for spotting a slow link)
                  <div
                    css={css`
                      margin-top: 10px;
                      font-size: 13px;
                      color: var(--text-dim);
                    `}
                  >
                    {behindText(state.delay)
                      ? `Your friend is ${behindText(state.delay)} you`
                      : "Measuring the delay..."}
                    {state.delay?.rttMs != null && ` · round trip ${Math.round(state.delay.rttMs)} ms`}
                  </div>
                )}
              </>
            ) : state?.stage === "failed" ? (
              <div css={warnCss}>{state.reason}</div>
            ) : (
              <>
                <StepLine n={1}>
                  {state?.stage === "code" ? "Invite copied. Send it to your friend." : "Making your invite..."}
                </StepLine>
                {state?.stage === "code" ? <CodeToSend code={state.code} /> : <LinearProgress />}
                <StepLine n={2}>When they send a reply, copy it. You're connected.</StepLine>
                {state?.stage === "connecting" ? (
                  <LinearProgress />
                ) : (
                  <CodeToPaste
                    label="Or paste the reply here"
                    value={reply}
                    onChange={setReply}
                    onSubmit={() => void connect()}
                    submitLabel="Connect"
                  />
                )}
              </>
            )}
          </EnterFade>
        </SmoothHeight>
        {error && <div css={warnCss}>{error}</div>}
        <div css={buttonsCss}>
          {state && state.stage !== "stopped" && (
            <Button color="inherit" onClick={() => (stopShare(ip), onClose())}>
              {live ? "Stop" : "Cancel"}
            </Button>
          )}
          <Button onClick={onClose}>{live ? "Done" : "Close"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export const Done = ({ children }: React.PropsWithChildren) => (
  <div
    css={css`
      display: flex;
      gap: 12px;
      align-items: center;
      margin-top: 22px;
      padding: 14px 16px;
      border-radius: 10px;
      background: rgba(64, 200, 120, 0.1);
    `}
  >
    <CheckCircleIcon sx={{ color: "#4cd787" }} />
    <span>{children}</span>
  </div>
);

export const titleCss = css`
  font-size: 22px;
  font-weight: 600;
`;
export const subCss = css`
  color: var(--text-secondary);
  margin-top: 4px;
`;
export const warnCss = css`
  margin-top: 16px;
  color: #f2994a;
`;
export const buttonsCss = css`
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 26px;
`;
