import { css } from "@emotion/react";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import React from "react";

import { EnterFade, SmoothHeight } from "@/components/motion";
import { closeJoinPanel, startJoin, stopJoin, useShareStore } from "@/lib/share/sessions";

import { CodeToPaste, CodeToSend, Outcome, Step } from "./code_box";
import { buttonsCss, subCss, titleCss, warnCss } from "./share_dialog";

/**
 * Spectate: a friend's Wii, from anywhere. Two steps: paste their invite (or, when one was copied
 * and noticed, press Spectate), send back your reply (copied by itself). Then one line: connected,
 * or what went wrong. Opens by itself when an invite is copied, or from Console Discovery.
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

  const startOver = () => {
    stopJoin();
    setInvite("");
    setError(null);
  };

  const stage = state?.stage;
  const wii = state?.stage === "watching" ? state.wii : panel.wii;
  const fromInvite = !!panel.invite && !state;
  const view = stage === "failed" ? "failed" : stage === "watching" ? "watching" : "steps";
  const friend = wii ?? "your friend";

  return (
    <Dialog open={panel.open} onClose={closeJoinPanel} fullWidth={true} maxWidth="xs">
      <DialogContent sx={{ p: 3.5 }}>
        <div css={titleCss}>Spectate</div>
        <div css={subCss}>Watch a friend's Wii live, from anywhere.</div>

        <SmoothHeight>
          <EnterFade key={view}>
            <div
              css={css`
                margin-top: 24px;
              `}
            >
              {view === "failed" && state?.stage === "failed" ? (
                <Outcome tone="problem" title="Couldn't connect" text={state.reason} />
              ) : view === "watching" && state?.stage === "watching" ? (
                <Outcome
                  title={`Connected to ${state.wii}`}
                  text="Press Watch on its card to open their games in Dolphin."
                />
              ) : (
                <>
                  <Step
                    n={1}
                    state={state ? "done" : busy ? "working" : "active"}
                    title={
                      state || fromInvite
                        ? `${wii ? `${wii}'s` : "Your friend's"} invite`
                        : "Paste the invite your friend sent"
                    }
                  >
                    {fromInvite ? (
                      <Button
                        variant="contained"
                        disableElevation={true}
                        disabled={busy}
                        onClick={() => void spectate()}
                      >
                        Spectate {wii ?? ""}
                      </Button>
                    ) : (
                      <CodeToPaste
                        label="Their invite (it starts with SWS)"
                        value={invite}
                        onChange={setInvite}
                        onSubmit={(code) => void spectate(code)}
                        submitLabel="Spectate"
                        busy={busy}
                      />
                    )}
                  </Step>
                  <Step
                    n={2}
                    last={true}
                    state={stage === "connecting" ? "working" : stage === "code" ? "active" : "todo"}
                    title={
                      stage === "connecting"
                        ? "Connecting..."
                        : stage === "code"
                        ? `Reply copied: send it back to ${friend}`
                        : "Send your reply back"
                    }
                  >
                    {state?.stage === "code" && (
                      <>
                        <CodeToSend code={state.code} />
                        <div
                          css={css`
                            margin-top: 10px;
                            font-size: 13px;
                            color: var(--text-secondary);
                          `}
                        >
                          It connects as soon as {friend} pastes it.
                        </div>
                      </>
                    )}
                  </Step>
                </>
              )}
            </div>
          </EnterFade>
        </SmoothHeight>

        {error && <div css={warnCss}>{error}</div>}

        <div css={buttonsCss}>
          {view === "failed" ? (
            <Button onClick={startOver}>Try Again</Button>
          ) : (
            state &&
            stage !== "stopped" && (
              <Button color="inherit" onClick={() => (stopJoin(), closeJoinPanel())}>
                {stage === "watching" ? "Stop" : "Cancel"}
              </Button>
            )
          )}
          <Button
            variant={stage === "watching" ? "contained" : "text"}
            disableElevation={true}
            onClick={closeJoinPanel}
          >
            {stage === "watching" ? "Done" : "Close"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
