import { css } from "@emotion/react";
import LinkOffIcon from "@mui/icons-material/LinkOff";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";

import { dismissEnded, useShareStore } from "@/lib/share/sessions";

/** Spectating ended without the spectator asking: why, plainly. Dolphin is already closed. */
export const EndedDialog = () => {
  const join = useShareStore((s) => s.join);
  const ended = join?.stage === "ended" ? join : null;
  const text = !ended
    ? ""
    : ended.why === "wii"
    ? `${ended.wii} disconnected from your friend's computer, so spectating stopped.`
    : ended.why === "stopped"
    ? `Your friend stopped sharing ${ended.wii}.`
    : `The connection to your friend was lost.`;
  return (
    <Dialog open={!!ended} onClose={dismissEnded} maxWidth="xs" fullWidth={true}>
      <DialogContent
        sx={{ p: 3.5 }}
        css={css`
          display: flex;
          flex-direction: column;
          align-items: center;
          text-align: center;
          gap: 10px;
        `}
      >
        <div
          css={css`
            width: 56px;
            height: 56px;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            background: rgba(93, 184, 255, 0.12);
            color: #8ccfff;
          `}
        >
          <LinkOffIcon fontSize="large" />
        </div>
        <div
          css={css`
            font-size: 18px;
            font-weight: 600;
          `}
        >
          Spectating ended
        </div>
        <div
          css={css`
            color: var(--text-secondary);
            font-size: 14px;
            line-height: 1.5;
          `}
        >
          {text}
          <br />
          Ask them for a new invite to watch again.
        </div>
        <Button variant="contained" disableElevation={true} sx={{ mt: 1, minWidth: 120 }} onClick={dismissEnded}>
          OK
        </Button>
      </DialogContent>
    </Dialog>
  );
};
