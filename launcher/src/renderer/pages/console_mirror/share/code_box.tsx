import { css } from "@emotion/react";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import ContentPasteIcon from "@mui/icons-material/ContentPaste";
import Button from "@mui/material/Button";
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

export const StepLine = ({ n, children }: React.PropsWithChildren<{ n?: number }>) => (
  <div
    css={css`
      display: flex;
      gap: 10px;
      align-items: baseline;
      margin: 18px 0 8px;
      font-size: 15px;
    `}
  >
    {n != null && (
      <span
        css={css`
          color: #8ccfff;
          font-weight: 600;
        `}
      >
        {n}.
      </span>
    )}
    <span>{children}</span>
  </div>
);
