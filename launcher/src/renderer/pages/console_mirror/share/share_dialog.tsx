import { css } from "@emotion/react";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import React from "react";

import { EnterFade, SmoothHeight } from "@/components/motion";
import { acceptJoinCode, startShare, stopShare, useShareStore } from "@/lib/share/sessions";

import { CodeToPaste, CodeToSend, Outcome, Step } from "./code_box";

/**
 * Share: a friend watches this Wii's games live, from anywhere, in their own launcher. Two steps:
 * send the invite (copied by itself), paste their reply (noticed by itself when copied and this app
 * comes to the front; or the Paste button). Then one line: connected, left, or what went wrong.
 */
export const ShareDialog = ({
  ip,
  wiiName,
  open,
  longCode = false,
  onClose,
}: {
  ip: string;
  wiiName: string;
  open: boolean;
  /** a long invite (Share with Shift held) */
  longCode?: boolean;
  onClose: () => void;
}) => {
  const state = useShareStore((s) => s.shares[ip]);
  const [reply, setReply] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  const begin = () => {
    setReply("");
    setError(null);
    void startShare(ip, wiiName, longCode).catch((e) => setError(String(e?.message ?? e)));
  };

  React.useEffect(() => {
    if (open && (!state || state.stage === "stopped" || state.stage === "failed")) {
      begin();
    }
    // (only when opened)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const connect = async (code = reply) => {
    setError(null);
    try {
      await acceptJoinCode(ip, code);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const stage = state?.stage;
  const live = stage === "live";
  const view = stage === "failed" ? "failed" : live ? (state.watching ? "watching" : "left") : "steps";

  return (
    <Dialog open={open} onClose={onClose} fullWidth={true} maxWidth="xs">
      <DialogContent sx={{ p: 3.5 }}>
        <div css={titleCss}>Share {wiiName}</div>
        <div css={subCss}>A friend watches your games live, in their SlippWii Launcher.</div>

        <SmoothHeight>
          <EnterFade key={view}>
            <div
              css={css`
                margin-top: 24px;
              `}
            >
              {view === "failed" && state?.stage === "failed" ? (
                <Outcome tone="problem" title="Couldn't connect" text={state.reason} />
              ) : view === "watching" ? (
                <Outcome title="Your friend is watching" text="Every game on this Wii goes to them as it's played." />
              ) : view === "left" ? (
                <Outcome tone="quiet" title="Your friend left" text="Share again to send a new invite." />
              ) : (
                <>
                  <Step
                    n={1}
                    state={stage === "code" || stage === "connecting" ? "done" : "working"}
                    title={stage ? "Invite copied: send it to your friend" : "Making your invite..."}
                  />
                  {state?.stage === "code" && (
                    <div
                      css={css`
                        margin: -8px 0 18px 42px;
                      `}
                    >
                      <CodeToSend code={state.code} />
                    </div>
                  )}
                  <Step
                    n={2}
                    last={true}
                    state={stage === "connecting" ? "working" : stage === "code" ? "active" : "todo"}
                    title={stage === "connecting" ? "Connecting..." : "Paste the reply they send back"}
                  >
                    {stage === "code" && (
                      <CodeToPaste
                        label="Their reply (it starts with SWJ)"
                        value={reply}
                        onChange={setReply}
                        onSubmit={(code) => void connect(code)}
                        submitLabel="Connect"
                      />
                    )}
                  </Step>
                </>
              )}
            </div>
          </EnterFade>
        </SmoothHeight>

        {error && <div css={warnCss}>{error}</div>}

        <div css={buttonsCss}>
          {view === "failed" || view === "left" ? (
            <Button onClick={begin}>Share Again</Button>
          ) : (
            state &&
            stage !== "stopped" && (
              <Button color="inherit" onClick={() => (stopShare(ip), onClose())}>
                {live ? "Stop Sharing" : "Cancel"}
              </Button>
            )
          )}
          <Button variant={live ? "contained" : "text"} disableElevation={true} onClick={onClose}>
            {live ? "Done" : "Close"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export const titleCss = css`
  font-size: 22px;
  font-weight: 600;
`;
export const subCss = css`
  color: var(--text-secondary);
  margin-top: 4px;
  font-size: 14px;
`;
export const warnCss = css`
  margin-top: 14px;
  font-size: 14px;
  color: #f2994a;
`;
export const buttonsCss = css`
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 26px;
  /* (Title Case, as written: not the theme's capitals) */
  & .MuiButton-root {
    text-transform: none;
    font-size: 15px;
  }
`;
