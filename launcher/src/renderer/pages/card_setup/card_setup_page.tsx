import type { AccountInfo, CardInfo, LatestRelease, SetupProgress, SetupResult } from "@card_setup/types";
import type { CheckItem } from "@card_setup/verify";
import { css, keyframes } from "@emotion/react";
import styled from "@emotion/styled";
import AlbumOutlinedIcon from "@mui/icons-material/AlbumOutlined";
import KeyboardArrowLeft from "@mui/icons-material/KeyboardArrowLeft";
import KeyboardArrowRight from "@mui/icons-material/KeyboardArrowRight";
import PersonOutlineIcon from "@mui/icons-material/PersonOutline";
import SdCardOutlinedIcon from "@mui/icons-material/SdCardOutlined";
import SystemUpdateAltIcon from "@mui/icons-material/SystemUpdateAlt";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import LinearProgress from "@mui/material/LinearProgress";
import Typography from "@mui/material/Typography";
import React from "react";
import { useNavigate } from "react-router-dom";

import { Bubbles } from "@/components/bubbles";
import { StatusPill } from "@/components/status_pill";
import { useMousetrap } from "@/lib/hooks/use_mousetrap";
import { useIsoPath } from "@/lib/hooks/use_settings";
import { older } from "@/lib/versions";
import { StepContainer } from "@/pages/quick_start/step_container";
import slippwiiLogo from "@/styles/images/slippwii_logo.svg";
import { platformTitleBarStyles } from "@/styles/platform_title_bar_styles";

import { CardCheck } from "./card_check";

/**
 * Wii Setup: Slippi Launcher's own setup screen (its layout, Skip setup, Back / Next and the step
 * dots, from pages/quick_start), with SlippWii's steps: the Slippi account, the Wii's SD card,
 * SlippWii and the account put on it with one button, and done. A new person's launcher opens here
 * (create.tsx); the Wii Setup tab brings it back. Nothing is written before the button.
 */

const setup = window.electron.cardSetup;
const MB = 1024 * 1024;
const size = (n: number) => (n >= 1024 * MB ? `${(n / (1024 * MB)).toFixed(1)} GB` : `${Math.round(n / MB)} MB`);

/** Set once a card has been set up here or the person skipped: the app then opens on Console
 * Discovery (create.tsx). A convenience of this computer's only. */
const SEEN_KEY = "slippwii.cardSetupSeen";
export const markCardSetupSeen = () => {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // (no storage: it opens here again next time, nothing worse)
  }
};
export const cardSetupSeen = () => {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true;
  }
};

/** the file systems a Wii's Homebrew Channel reads (FAT32 and FAT16), as each OS names them */
const FAT = /^(fat|fat16|fat32|msdos|vfat)$/i;

const ring = keyframes`
  0% { transform: scale(0.75); opacity: 0.9; }
  100% { transform: scale(1.25); opacity: 0; }
`;

const pulse = keyframes`
  0%, 100% { transform: scale(1); opacity: 0.85; }
  50% { transform: scale(1.08); opacity: 1; }
`;

const OuterBox = styled(Box)<{ standalone: boolean }>`
  flex: 1;
  align-self: stretch;
  position: relative;
  /* (above the bubbles) */
  & > *:not([aria-hidden]) {
    position: relative;
    z-index: 1;
  }
  /* (the whole window's height, so the step sits in its middle) */
  box-sizing: border-box;
  height: 100%;
  min-height: 0;
  padding: 3% 6% 4%;
  overflow: hidden;
  /* A blue lighter at the top, deeper below, and a soft light shining down from the top middle,
   * in the spirit of the Homebrew Channel */
  background: radial-gradient(
      ellipse 60% 45% at 50% -8%,
      rgba(190, 228, 255, 0.28),
      rgba(120, 190, 255, 0.08) 55%,
      transparent 75%
    ),
    linear-gradient(180deg, #123a66 0%, #0b2547 45%, #06142a 100%);
  ${(p) => (p.standalone ? platformTitleBarStyles(0) : "")}
`;

/**
 * Back, where you are, Next: three equal parts, so the dots stay in the very middle whether or not
 * Back is there (the first step has none)
 */
const SetupNav = ({
  steps,
  active,
  onBack,
  onNext,
}: {
  steps: number;
  active: number;
  onBack?: () => void;
  onNext?: () => void;
}) => (
  <div
    css={css`
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      margin-top: 28px;
      min-height: 40px;
    `}
  >
    <div>
      {onBack && (
        <Button size="small" onClick={onBack} startIcon={<KeyboardArrowLeft />}>
          Back
        </Button>
      )}
    </div>
    <div
      css={css`
        display: flex;
        gap: 8px;
      `}
      aria-label={`Step ${active + 1} of ${steps}`}
    >
      {Array.from({ length: steps }, (_, i) => (
        <span
          key={i}
          css={css`
            width: 8px;
            height: 8px;
            border-radius: 50%;
            transition: background-color 250ms ease, transform 250ms ease;
          `}
          style={{
            backgroundColor: i === active ? "#5db8ff" : "rgba(255, 255, 255, 0.28)",
            transform: i === active ? "scale(1.15)" : "none",
          }}
        />
      ))}
    </div>
    <div
      css={css`
        justify-self: end;
      `}
    >
      {onNext && (
        <Button size="small" onClick={onNext} endIcon={<KeyboardArrowRight />}>
          Next
        </Button>
      )}
    </div>
  </div>
);

/** The step's column: no box around it, it sits on the screen itself */
const Panel = styled.div`
  width: 100%;
  max-width: 560px;
`;

/**
 * The one tile every step uses: an icon, a title with a status pill on the right, details under it
 * (and a bar or a note when given). Selectable when it has onClick.
 */
const Tile = ({
  icon,
  title,
  pill,
  selected,
  onClick,
  children,
}: React.PropsWithChildren<{
  icon: React.ReactNode;
  title: React.ReactNode;
  pill?: { kind: React.ComponentProps<typeof StatusPill>["kind"]; label: string };
  selected?: boolean;
  onClick?: () => void;
}>) => (
  <div
    onClick={onClick}
    css={css`
      display: flex;
      align-items: flex-start;
      gap: 14px;
      padding: 14px 2px;
      cursor: ${onClick ? "pointer" : "default"};
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      &:first-of-type {
        border-top: 1px solid rgba(255, 255, 255, 0.08);
      }
      & svg.tile-icon {
        color: ${selected === false ? "var(--text-dim)" : "#8ccfff"};
        font-size: 26px;
        margin-top: 1px;
      }
    `}
  >
    {icon}
    <div
      css={css`
        flex: 1;
        min-width: 0;
      `}
    >
      <div
        css={css`
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          min-height: 28px;
        `}
      >
        <span
          css={css`
            font-weight: 600;
            font-size: 17px;
          `}
        >
          {title}
        </span>
        {pill && <StatusPill kind={pill.kind} label={pill.label} />}
      </div>
      {children && (
        <div
          css={css`
            font-size: 14px;
            color: var(--text-dim);
            margin-top: 2px;
          `}
        >
          {children}
        </div>
      )}
    </div>
  </div>
);

/** The one waiting state every step uses: a glowing icon with a ring, a line, a hint */
const Waiting = ({ icon, label, hint }: { icon: React.ReactNode; label: string; hint?: string }) => (
  <div
    css={css`
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      padding: 14px 0 8px;
      text-align: center;
    `}
  >
    <div
      css={css`
        position: relative;
        width: 96px;
        height: 96px;
        display: flex;
        align-items: center;
        justify-content: center;
        margin-bottom: 10px;
        & svg {
          position: relative;
          font-size: 44px;
          color: #8ccfff;
          animation: ${pulse} 2s ease-in-out infinite;
        }
      `}
    >
      <span
        css={css`
          position: absolute;
          inset: 0;
          border-radius: 50%;
          border: 2px solid rgba(93, 184, 255, 0.5);
          animation: ${ring} 2s ease-out infinite;
        `}
      />
      <span
        css={css`
          position: absolute;
          inset: 14px;
          border-radius: 50%;
          background: radial-gradient(circle, rgba(93, 184, 255, 0.28), rgba(93, 184, 255, 0.04) 70%);
        `}
      />
      {icon}
    </div>
    <div
      css={css`
        font-size: 17px;
      `}
    >
      {label}
    </div>
    {hint && (
      <div
        css={css`
          font-size: 14px;
          color: var(--text-dim);
        `}
      >
        {hint}
      </div>
    )}
  </div>
);

enum Step {
  ACCOUNT = 0,
  MELEE = 1, // Melee on this computer, for watching here (optional)
  CARD = 2,
  SET_UP = 3,
  DONE = 4,
}

export const CardSetupPage = React.memo(({ standalone = false }: { standalone?: boolean }) => {
  const navigate = useNavigate();
  const [step, setStep] = React.useState(Step.ACCOUNT);
  // Melee on this computer: Slippi Launcher's, found by itself; or chosen here
  const [isoPath, setIsoPath] = useIsoPath();
  const [isoFrom, setIsoFrom] = React.useState<"slippi" | "chosen" | null>(null);
  React.useEffect(() => {
    if (!isoPath) {
      void setup.findMeleeIso().then((found) => {
        if (found) {
          setIsoFrom("slippi");
          void setIsoPath(found);
        }
      });
    }
    // (once, on opening)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const chooseIso = async () => {
    const chosen = await setup.chooseMeleeIso();
    if (chosen) {
      setIsoFrom("chosen");
      await setIsoPath(chosen);
    }
  };
  const [cards, setCards] = React.useState<CardInfo[] | null>(null);
  const [accounts, setAccounts] = React.useState<AccountInfo[] | null>(null);
  const [latest, setLatest] = React.useState<LatestRelease | null>(null);
  const [latestError, setLatestError] = React.useState<string | null>(null);
  const [root, setRoot] = React.useState<string | null>(null);
  const [uid, setUid] = React.useState<string | null>(null);
  const [progress, setProgress] = React.useState<SetupProgress | null>(null);
  const [result, setResult] = React.useState<SetupResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [ejected, setEjected] = React.useState(false);

  // The cards, looked for every 2 s while this screen is open (one plugged in shows up by itself)
  React.useEffect(() => {
    let alive = true;
    const look = async () => {
      const c = await setup.listCards().catch(() => [] as CardInfo[]);
      if (alive) {
        setCards(c);
      }
    };
    void look();
    const timer = setInterval(() => void look(), 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  React.useEffect(() => {
    void setup.listAccounts().then(setAccounts, () => setAccounts([]));
    void setup
      .latestRelease()
      .then(setLatest, (err) => setLatestError(err instanceof Error ? err.message : String(err)));
    return setup.onProgress(setProgress);
  }, []);

  // The only card and account chosen by themselves; a card taken out is no longer chosen
  React.useEffect(() => {
    if (cards && root && !cards.some((c) => c.root === root)) {
      setRoot(null);
    } else if (cards?.length === 1 && !root) {
      setRoot(cards[0].root);
    }
  }, [cards, root]);
  React.useEffect(() => {
    if (accounts?.length && !uid) {
      setUid(accounts[0].uid);
    }
  }, [accounts, uid]);

  const card = cards?.find((c) => c.root === root);

  // The chosen drive checked (reads only): when chosen, when what is on it changes, after setting up
  const [check, setCheck] = React.useState<{ root: string; items: CheckItem[] | null; error?: string } | null>(null);
  const cardVersion = card?.contents.slippwiiVersion ?? null;
  const cardMelee = card?.contents.hasMelee ?? false;
  React.useEffect(() => {
    // (not once set up: setup read every file back itself, and ejects the card)
    if (!root || busy || step === Step.DONE) {
      return;
    }
    let alive = true;
    setCheck((c) => (c?.root === root ? c : { root, items: null }));
    setup.check(root).then(
      (items) => alive && setCheck({ root, items }),
      (err) => alive && setCheck({ root, items: null, error: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      alive = false;
    };
  }, [root, cardVersion, cardMelee, result, busy, step]);
  const checkHere = check?.root === root ? check : null;
  // (SlippWii plays Melee from the SD card or a USB drive: one on any drive plugged in here counts)
  const meleeElsewhere = !!cards?.some((c) => c.root !== root && c.contents.hasMelee);
  const account = accounts?.find((a) => a.uid === uid);
  const have = card?.contents.slippwiiVersion ?? null;
  // (SlippWii's files changed or missing, or an install that stopped: put back, even at the same version)
  const repair = !!checkHere?.items?.some(
    (i) => (i.id === "slippwii" && i.status !== "ok" && i.status !== "info") || i.id === "interrupted",
  );
  const meleeProblem = checkHere?.items?.find((i) => i.id.startsWith("melee") && i.status === "problem");
  const needsInstall = !!latest && (!have || have === "unknown" || older(have, latest.version) || repair);
  const accountThere = !!account && !!card?.contents.accounts.includes(account.connectCode);
  const room = card && latest ? card.freeBytes >= latest.sizeBytes * 2 + 20 * MB : true;
  const canRun = !!card && !busy && room && (needsInstall || !!account) && !(!latest && !have);

  const finish = () => {
    markCardSetupSeen();
    navigate("/main/console");
  };
  useMousetrap("escape", finish);

  const go = async () => {
    if (!card) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setResult(await setup.setUp(card.root, { install: needsInstall, uid: account?.uid }));
      markCardSetupSeen();
      setStep(Step.DONE);
      // (ejected by itself: the next thing anyone does is take the card out)
      setEjecting(true);
      try {
        await setup.eject(card.root);
        setEjected(true);
      } catch {
        // (it stays plugged in; Eject card is there)
      } finally {
        setEjecting(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const [ejecting, setEjecting] = React.useState(false);
  const eject = async () => {
    if (!root) {
      return;
    }
    setEjecting(true);
    setError(null);
    try {
      await setup.eject(root);
      setEjected(true);
      setCards(await setup.listCards());
    } catch {
      setError("The card is still in use by your computer. Close anything showing it, then try again.");
    } finally {
      setEjecting(false);
    }
  };

  // Moving on by itself, only when what a step waits for arrives while the person is looking at it
  // (a card plugged in on "Plug in your SD card"). A step that is already done when one arrives on
  // it, a re-visit or a step gone back to, stays and waits for Next: nothing is skipped unseen. The
  // welcome never moves on by itself.
  const stepDone = (s: Step): boolean =>
    s === Step.MELEE
      ? !!isoPath
      : s === Step.CARD
      ? !!card &&
        cards?.length === 1 &&
        (!card.fileSystem || FAT.test(card.fileSystem)) &&
        // (on by itself only once the check found nothing to fix: else it stays, to be read)
        !!checkHere?.items &&
        !checkHere.items.some((i) => i.status === "problem")
      : s === Step.SET_UP
      ? !!card && !!latest && !result && !needsInstall && (!account || accountThere)
      : false;
  const doneOnArrival = React.useRef<{ step: Step; done: boolean } | null>(null);
  if (doneOnArrival.current?.step !== step) {
    doneOnArrival.current = { step, done: stepDone(step) };
  }
  const back = () => setStep(step - 1);
  React.useEffect(() => {
    if (busy || step === Step.ACCOUNT || step === Step.DONE || doneOnArrival.current?.done || !stepDone(step)) {
      return;
    }
    const timer = setTimeout(() => setStep(step + 1), 700);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, accounts, card, cards, latest, result, needsInstall, account, accountThere, busy]);
  // A card taken out before the install: back to waiting for one
  React.useEffect(() => {
    if (step === Step.SET_UP && !card && !busy && !result && cards) {
      setStep(Step.CARD);
    }
  }, [step, card, busy, result, cards]);

  // Next only once a step is done (an account is optional: SlippWii goes on a card without one)
  const canNext =
    (step === Step.ACCOUNT && accounts !== null) ||
    step === Step.MELEE ||
    (step === Step.CARD && !!card && (!card.fileSystem || FAT.test(card.fileSystem))) ||
    (step === Step.SET_UP && !!result);

  const content = () => {
    switch (step) {
      case Step.ACCOUNT:
        return (
          <StepContainer>
            {accounts === null ? (
              <Waiting icon={<PersonOutlineIcon />} label="Looking for your Slippi account..." />
            ) : accounts.length === 0 ? (
              <Tile
                icon={<PersonOutlineIcon className="tile-icon" />}
                title="No Slippi account"
                pill={{ kind: "offline", label: "Not found" }}
              >
                Log in with Slippi Launcher (slippi.gg), or press Next to install without one.
              </Tile>
            ) : (
              accounts.map((a) => (
                <Tile
                  key={a.uid}
                  icon={<PersonOutlineIcon className="tile-icon" />}
                  title={a.connectCode}
                  pill={{
                    kind: a.uid === uid ? "connected" : "ready",
                    label: a.uid === uid ? "Plays online" : "This computer",
                  }}
                  selected={a.uid === uid}
                  onClick={accounts.length > 1 ? () => setUid(a.uid) : undefined}
                >
                  {a.displayName ?? "From Slippi on this computer"}
                </Tile>
              ))
            )}
          </StepContainer>
        );
      case Step.MELEE:
        return (
          <StepContainer>
            {isoPath ? (
              <Tile
                icon={<AlbumOutlinedIcon className="tile-icon" />}
                title={isoPath.split(/[\\/]/).pop() ?? "Melee"}
                pill={{ kind: "connected", label: "Ready" }}
              >
                {isoFrom === "slippi" ? "From Slippi Launcher" : "Chosen on this computer"}
                <div>
                  <Button size="small" sx={{ mt: 1, ml: -1 }} onClick={() => void chooseIso()}>
                    Change
                  </Button>
                </div>
              </Tile>
            ) : (
              <Tile
                icon={<AlbumOutlinedIcon className="tile-icon" />}
                title="No Melee disc image yet"
                pill={{ kind: "offline", label: "Optional" }}
              >
                Only needed to watch your Wii&apos;s games on this computer (NTSC 1.02).
                <div>
                  <Button
                    size="small"
                    variant="contained"
                    disableElevation={true}
                    sx={{ mt: 1.5 }}
                    onClick={() => void chooseIso()}
                  >
                    Choose file
                  </Button>
                </div>
              </Tile>
            )}
          </StepContainer>
        );
      case Step.CARD:
        return (
          <StepContainer>
            {cards === null || cards.length === 0 ? (
              <Waiting
                icon={<SdCardOutlinedIcon />}
                label="Waiting for an SD card..."
                hint="Card reader or USB adapter"
              />
            ) : (
              cards.map((c) => {
                const fat = !c.fileSystem || FAT.test(c.fileSystem);
                return (
                  <Tile
                    key={c.root}
                    icon={<SdCardOutlinedIcon className="tile-icon" />}
                    title={c.label}
                    pill={{
                      kind: c.contents.slippwiiVersion ? "connected" : "ready",
                      label: c.contents.slippwiiVersion ? `SlippWii ${c.contents.slippwiiVersion}` : "Empty",
                    }}
                    selected={c.root === root}
                    onClick={() => setRoot(c.root)}
                  >
                    <LinearProgress
                      variant="determinate"
                      value={c.totalBytes ? ((c.totalBytes - c.freeBytes) * 100) / c.totalBytes : 0}
                      sx={{ my: 1, height: 6, borderRadius: 3 }}
                    />
                    {size(c.freeBytes)} free of {size(c.totalBytes)}
                    {c.contents.accounts.length ? ` · ${c.contents.accounts.join(", ")}` : ""}
                    {c.contents.replays ? ` · ${c.contents.replays} replays` : ""}
                    {!fat && (
                      <div
                        css={css`
                          margin-top: 6px;
                          color: #f2994a;
                        `}
                      >
                        Formatted {c.fileSystem}: a Wii needs FAT32. Format the card as FAT32 first.
                      </div>
                    )}
                  </Tile>
                );
              })
            )}
            {card && <CardCheck items={checkHere?.items ?? null} error={checkHere?.error} />}
          </StepContainer>
        );
      case Step.SET_UP:
      default: {
        const done = step === Step.DONE;
        // each tile's state: before, while it runs (from the progress), done
        const appPill = done
          ? result?.installed
            ? { kind: "connected" as const, label: "Installed" }
            : { kind: "connected" as const, label: "Up to date" }
          : busy && progress && ["download", "verify", "install"].includes(progress.step)
          ? {
              kind: "live" as const,
              label:
                progress.step === "download" ? "Downloading" : progress.step === "verify" ? "Checking" : "Installing",
            }
          : busy && progress && progress.step !== "download"
          ? { kind: "connected" as const, label: needsInstall ? "Installed" : "Up to date" }
          : !latest && !latestError
          ? { kind: "connecting" as const, label: "Checking" }
          : needsInstall
          ? {
              kind: "ready" as const,
              label: repair && have && !older(have, latest!.version) ? "Repair" : have ? "Update" : "Install",
            }
          : { kind: "connected" as const, label: "Up to date" };
        const accountPill = done
          ? {
              kind: "connected" as const,
              label: !result?.account ? "On the card" : result.account.signedIn ? "Signed in" : "Saved",
            }
          : busy && progress?.step === "account"
          ? { kind: "live" as const, label: "Adding" }
          : { kind: "ready" as const, label: accountThere ? "Update" : "Add" };
        return (
          <StepContainer>
            {!card && !done ? (
              <Waiting
                icon={<SdCardOutlinedIcon />}
                label="The card was taken out"
                hint="Go back and plug it in again"
              />
            ) : (
              <>
                <Tile icon={<SystemUpdateAltIcon className="tile-icon" />} title="SlippWii" pill={appPill}>
                  {latestError && !have
                    ? `Can't be downloaded right now (${latestError})`
                    : done
                    ? result?.installed
                      ? `Version ${result.installed}${
                          result.verified ? ` · all ${result.verified} files read back and checked` : ""
                        }`
                      : `Version ${have ?? ""}`
                    : !latest
                    ? "Checking the latest release..."
                    : needsInstall
                    ? have
                      ? repair && !older(have, latest.version)
                        ? `Version ${have}: puts back the files that changed or went missing`
                        : `${have} to ${latest.version}`
                      : `Version ${latest.version}, signed by SlippWii`
                    : `Version ${have}`}
                  {busy && progress?.total && progress.step === "install" ? (
                    <LinearProgress
                      variant="determinate"
                      value={((progress.done ?? 0) * 100) / progress.total}
                      sx={{ mt: 1, height: 6, borderRadius: 3 }}
                    />
                  ) : busy && progress && ["download", "verify"].includes(progress.step) ? (
                    <LinearProgress sx={{ mt: 1, height: 6, borderRadius: 3 }} />
                  ) : null}
                  {!room && !done && (
                    <div
                      css={css`
                        margin-top: 6px;
                        color: #f2994a;
                      `}
                    >
                      Not enough free space on the card
                    </div>
                  )}
                </Tile>
                {account && (
                  <Tile
                    icon={<PersonOutlineIcon className="tile-icon" />}
                    title={account.connectCode}
                    pill={accountPill}
                  >
                    {done && result?.account?.codes
                      ? `With ${result.account.codes} recent connect codes`
                      : card?.contents.signedIn && card.contents.signedIn !== account.connectCode
                      ? `${card.contents.signedIn} stays signed in`
                      : "Your login and recent connect codes"}
                  </Tile>
                )}
                {card && meleeProblem && !done ? (
                  <Tile
                    icon={<AlbumOutlinedIcon className="tile-icon" />}
                    title="Melee"
                    pill={{ kind: "offline", label: "Needs a fix" }}
                  >
                    {meleeProblem.title}. {meleeProblem.detail}
                  </Tile>
                ) : (
                  card &&
                  !card.contents.hasMelee &&
                  !meleeElsewhere &&
                  !done && (
                    <Tile
                      icon={<AlbumOutlinedIcon className="tile-icon" />}
                      title="Melee"
                      pill={{ kind: "offline", label: "Optional here" }}
                    >
                      On your USB drive is fine. Or add your NTSC 1.02 disc image to this card&apos;s games folder.
                    </Tile>
                  )
                )}
                {error && (
                  <div
                    css={css`
                      color: #f2994a;
                      margin: 4px 0 12px;
                    `}
                  >
                    {error}
                  </div>
                )}
                <Box display="flex" justifyContent="center" gap={1.5} mt={2}>
                  {done ? (
                    <>
                      {!ejected && (
                        <Button
                          variant="outlined"
                          size="large"
                          sx={{ minWidth: 180 }}
                          disabled={ejecting}
                          onClick={() => void eject()}
                        >
                          {ejecting ? "Ejecting..." : "Eject card"}
                        </Button>
                      )}
                      <Button
                        variant="contained"
                        disableElevation={true}
                        size="large"
                        sx={{ minWidth: 180 }}
                        onClick={finish}
                      >
                        Continue
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="contained"
                      disableElevation={true}
                      size="large"
                      disabled={!canRun}
                      onClick={() => void go()}
                      sx={{ minWidth: 220, py: 1.2, fontSize: 16 }}
                    >
                      {busy
                        ? repair && !older(have ?? "0", latest?.version ?? "0")
                          ? "Repairing..."
                          : "Installing..."
                        : repair && have && latest && !older(have, latest.version)
                        ? "Repair"
                        : "Install"}
                    </Button>
                  )}
                </Box>
              </>
            )}
          </StepContainer>
        );
      }
    }
  };

  const titles: Record<Step, { title: string; sub?: string }> = {
    [Step.ACCOUNT]: { title: "Welcome to SlippWii", sub: "Set up your Wii for Slippi Online." },
    [Step.MELEE]: { title: "Melee on this computer", sub: "For watching your Wii's games here." },
    [Step.CARD]: { title: cards?.length ? "Your SD card" : "Plug in your SD card" },
    [Step.SET_UP]: { title: "Install" },
    [Step.DONE]: {
      title: result ? "You're all set" : "This card is ready",
      sub: ejected
        ? "You can take the card out. Put it in your Wii and open SlippWii."
        : "Eject the card, put it in your Wii and open SlippWii.",
    },
  };

  return (
    <OuterBox standalone={standalone} display="flex" flexDirection="column">
      <Bubbles />
      {/* The brand and Skip setup, as an installer's top line */}
      <Box display="flex" alignItems="center" justifyContent="space-between" mb={2}>
        <img src={slippwiiLogo} alt="SlippWii" style={{ height: 34 }} />
        <Button
          onClick={finish}
          style={{ color: "#777", textTransform: "uppercase", visibility: step === Step.DONE ? "hidden" : "visible" }}
          size="small"
        >
          Skip setup
        </Button>
      </Box>

      {/* One centered column: where you are, the step, Back / Next */}
      <Box
        flex="1"
        display="flex"
        flexDirection="column"
        justifyContent="center"
        alignItems="center"
        style={{ overflowY: "auto", paddingBottom: "6vh" }}
      >
        <Panel>
          <Typography variant="h4" sx={{ fontWeight: 600, mb: titles[step].sub ? 0.5 : 2.5, textAlign: "center" }}>
            {titles[step].title}
          </Typography>
          {titles[step].sub && (
            <Typography sx={{ color: "var(--text-secondary)", mb: 2.5, fontSize: 16, textAlign: "center" }}>
              {titles[step].sub}
            </Typography>
          )}
          {content()}
          <SetupNav
            steps={5}
            active={step}
            onBack={step > Step.ACCOUNT && step < Step.DONE && !busy ? back : undefined}
            onNext={canNext && step < Step.SET_UP ? () => setStep(step + 1) : undefined}
          />
        </Panel>
      </Box>
    </OuterBox>
  );
});
