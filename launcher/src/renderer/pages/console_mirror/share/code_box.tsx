import { css } from "@emotion/react";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import ContentPasteIcon from "@mui/icons-material/ContentPaste";
import CheckIcon from "@mui/icons-material/Check";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import React from "react";

/** A code to send: shown short, copied whole with one click */
export const CodeToSend = ({ code }: { code: string }) => {
  const [copied, setCopied] = React.useState(false);
  return (
    <div
      css={css`
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 10px;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.1);
      `}
    >
      <code
        css={css`
          flex: 1;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          font-size: 13px;
          color: var(--text-secondary);
        `}
      >
        {code}
      </code>
      <Button
        size="small"
        variant="contained"
        disableElevation={true}
        startIcon={<ContentCopyIcon fontSize="small" />}
        onClick={() => {
          void navigator.clipboard.writeText(code);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
};

/**
 * A code to paste. Empty, its button is Paste: it takes what was copied and goes on with it, in one
 * click; with something in the field, the button goes on with that. The code is found inside
 * whatever was copied (codes.ts: words, quotes or line breaks a chat app added around it).
 */
export const CodeToPaste = ({
  label,
  value,
  onChange,
  onSubmit,
  submitLabel,
  busy,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onSubmit: (code: string) => void;
  submitLabel: string;
  busy?: boolean;
}) => {
  const [note, setNote] = React.useState<string | null>(null);
  const pasteAndGo = async () => {
    setNote(null);
    const text = await navigator.clipboard.readText().catch(() => "");
    if (!text.trim()) {
      setNote("Nothing copied yet: copy your friend's code first, then press Paste.");
      return;
    }
    onChange(text.trim());
    onSubmit(text.trim());
  };
  const empty = !value.trim();
  return (
    <div>
      <div
        css={css`
          display: flex;
          gap: 10px;
        `}
      >
        <input
          placeholder={label}
          value={value}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && value.trim() && onSubmit(value.trim())}
          // (a paste into the field goes on by itself, as the Paste button does)
          onPaste={(e) => {
            const text = e.clipboardData.getData("text").trim();
            if (text) {
              e.preventDefault();
              onChange(text);
              onSubmit(text);
            }
          }}
          css={css`
            flex: 1;
            min-width: 0;
            padding: 10px 12px;
            border-radius: 10px;
            font-size: 14px;
            color: var(--text-primary);
            background: rgba(255, 255, 255, 0.05);
            border: 1px solid rgba(255, 255, 255, 0.15);
            outline: none;
            &:focus {
              border-color: rgba(93, 184, 255, 0.7);
            }
          `}
        />
        <Button
          variant="contained"
          disableElevation={true}
          disabled={busy}
          startIcon={empty ? <ContentPasteIcon fontSize="small" /> : undefined}
          onClick={() => (empty ? void pasteAndGo() : onSubmit(value.trim()))}
          sx={{ minWidth: 112 }}
        >
          {empty ? "Paste" : submitLabel}
        </Button>
      </div>
      {note && (
        <div
          css={css`
            margin-top: 8px;
            font-size: 13px;
            color: var(--text-secondary);
          `}
        >
          {note}
        </div>
      )}
    </div>
  );
};

/** A step's state: still to come, the one to do now, under way, or done */
export type StepState = "todo" | "active" | "working" | "done";

/**
 * One numbered step of Share or Spectate: a mark that says where it stands (a number, a spinner, a
 * check), its title, and under it what to do now (only while it is the step to do)
 */
export const Step = ({
  n,
  state,
  title,
  last,
  children,
}: React.PropsWithChildren<{ n: number; state: StepState; title: React.ReactNode; last?: boolean }>) => (
  <div
    css={css`
      display: flex;
      gap: 14px;
    `}
  >
    <div
      css={css`
        display: flex;
        flex-direction: column;
        align-items: center;
      `}
    >
      <div
        css={css`
          width: 28px;
          height: 28px;
          flex-shrink: 0;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 13px;
          font-weight: 700;
          transition: background-color 200ms ease, border-color 200ms ease, color 200ms ease;
          ${state === "done"
            ? "background: rgba(76, 215, 135, 0.16); color: #4cd787;"
            : state === "todo"
            ? "border: 1.5px solid rgba(255, 255, 255, 0.18); color: var(--text-dim);"
            : "background: #5db8ff; color: #0b1628;"}
        `}
      >
        {state === "done" ? (
          <CheckIcon sx={{ fontSize: 18 }} />
        ) : state === "working" ? (
          <CircularProgress size={14} thickness={6} sx={{ color: "#0b1628" }} />
        ) : (
          n
        )}
      </div>
      {!last && (
        <div
          css={css`
            flex: 1;
            width: 1.5px;
            min-height: 14px;
            margin: 4px 0;
            background: rgba(255, 255, 255, 0.1);
          `}
        />
      )}
    </div>
    <div
      css={css`
        flex: 1;
        min-width: 0;
        padding: 3px 0 ${last ? 0 : 18}px;
      `}
    >
      <div
        css={css`
          font-size: 15px;
          font-weight: 600;
          color: ${state === "todo" ? "var(--text-dim)" : "var(--text-primary)"};
        `}
      >
        {title}
      </div>
      {children && (state === "active" || state === "working") && (
        <div
          css={css`
            margin-top: 12px;
          `}
        >
          {children}
        </div>
      )}
    </div>
  </div>
);

/** The end of the steps: connected (or, for `tone` "quiet", a calm note such as "your friend left") */
export const Outcome = ({
  title,
  text,
  tone = "good",
}: {
  title: string;
  text?: string;
  tone?: "good" | "quiet" | "problem";
}) => (
  <div
    css={css`
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 8px;
      padding: 18px 12px 6px;
    `}
  >
    <div
      css={css`
        width: 52px;
        height: 52px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        margin-bottom: 4px;
        background: ${tone === "good"
          ? "rgba(76, 215, 135, 0.14)"
          : tone === "problem"
          ? "rgba(242, 153, 74, 0.14)"
          : "rgba(255, 255, 255, 0.07)"};
        color: ${tone === "good" ? "#4cd787" : tone === "problem" ? "#f2994a" : "var(--text-secondary)"};
      `}
    >
      {tone === "problem" ? <ErrorOutlineIcon sx={{ fontSize: 28 }} /> : <CheckIcon sx={{ fontSize: 28 }} />}
    </div>
    <div
      css={css`
        font-size: 17px;
        font-weight: 600;
      `}
    >
      {title}
    </div>
    {text && (
      <div
        css={css`
          color: var(--text-secondary);
          font-size: 14px;
          max-width: 400px;
        `}
      >
        {text}
      </div>
    )}
  </div>
);
