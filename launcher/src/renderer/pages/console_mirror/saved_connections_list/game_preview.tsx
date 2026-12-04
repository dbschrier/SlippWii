import { css, keyframes } from "@emotion/react";
import type { GameInfo } from "@replays/types";
import { stages as stageUtils } from "@slippi/slippi-js";
import type { LivePreview } from "@wii_storage/types";
import { groupBy } from "common/group_by";
import React from "react";

import { getCharacterIcon, getStageImage } from "@/lib/utils";

import { clock, percentColor, winnersOf } from "./game_preview_logic";

type Game = Omit<GameInfo, "startTime" | "lastFrame">;
type Seen = { game: Game; live: LivePreview | null };

/**
 * The game on a connected Wii, at a glance: who is playing whom, their stocks and percent, the
 * clock, the stage. Read from the replay the mirror is writing, twice a second. Between games, the
 * last one's result; before any, a placeholder.
 */
export const GamePreview = ({ filePath, waiting }: { filePath?: string | null; waiting?: string | null }) => {
  const [seen, setSeen] = React.useState<Seen | null>(null);
  const [current, setCurrent] = React.useState(false);

  React.useEffect(() => {
    setCurrent(false);
    if (!filePath) {
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      const r = await window.electron.wiiStorage.gamePreview(filePath).catch(() => null);
      if (stopped) {
        return;
      }
      if (r?.game) {
        setSeen({ game: r.game, live: r.live });
        setCurrent(!r.live?.ended);
        if (r.live?.ended) {
          return;
        }
      }
      timer = setTimeout(() => void look(), 500);
    };
    void look();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [filePath]);

  // (a fade from one state to the next: waiting, a game on, the last game)
  const stage = !seen
    ? `wait:${waiting ?? ""}`
    : current
    ? `live:${seen.game.players.map((p) => p.characterId).join()}`
    : "last";
  return (
    <div
      key={stage}
      css={css`
        animation: ${fadeIn} 320ms ease both;
        @media (prefers-reduced-motion: reduce) {
          animation: none;
        }
      `}
    >
      {!seen ? <WaitingStrip label={waiting ?? "Waiting for a game"} /> : <GameStrip seen={seen} live={current} />}
    </div>
  );
};

const GameStrip = ({ seen, live }: { seen: Seen; live: boolean }) => {
  const { game } = seen;
  const stage = game.stageId != null ? stageUtils.getStageInfo(game.stageId) : undefined;
  const image = stage && stage.id !== -1 ? getStageImage(stage.id) : undefined;
  const now = new Map((seen.live?.players ?? []).map((p) => [p.port, p]));
  const winners = live ? new Set<number>() : winnersOf(game, seen.live);
  const teams = Object.values(groupBy(game.players, (p) => (game.isTeams ? p.teamId : p.port)));

  const middle = (
    <div
      css={css`
        display: flex;
        flex-direction: column;
        align-items: center;
        min-width: 86px;
      `}
    >
      {live ? (
        <span
          css={css`
            font-size: 24px;
            font-weight: 600;
            font-variant-numeric: tabular-nums;
            letter-spacing: 0.5px;
          `}
        >
          {clock(seen.live?.clockSeconds ?? 0)}
        </span>
      ) : (
        <span
          css={css`
            font-size: 12px;
            font-weight: 600;
            letter-spacing: 1px;
            text-transform: uppercase;
            color: var(--text-secondary);
          `}
        >
          Last game
        </span>
      )}
      {stage && stage.id !== -1 && (
        <span
          css={css`
            font-size: 12px;
            color: var(--text-secondary);
            white-space: nowrap;
          `}
        >
          {stage.name}
        </span>
      )}
    </div>
  );

  const side = (team: Game["players"], align: "left" | "right") => (
    <div
      css={css`
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
        align-items: ${align === "left" ? "flex-start" : "flex-end"};
      `}
    >
      {team.map((p) => (
        <PlayerCell
          key={p.port}
          player={p}
          now={now.get(p.port)}
          align={align}
          winner={winners.has(p.port)}
          dim={!live && winners.size > 0 && !winners.has(p.port)}
        />
      ))}
    </div>
  );

  return (
    <Strip image={image} dim={!live}>
      {teams.length === 2 ? (
        <>
          {side(teams[0], "left")}
          {middle}
          {side(teams[1], "right")}
        </>
      ) : (
        <>
          {teams.map((t, i) => (
            <React.Fragment key={i}>{side(t, "left")}</React.Fragment>
          ))}
          {middle}
        </>
      )}
    </Strip>
  );
};

/** A stock lost: it swells, flashes and fades (about Melee's own stock bursting), then is gone */
const stockLost = keyframes`
  0% { transform: scale(1); opacity: 1; filter: brightness(1); }
  30% { transform: scale(1.5); opacity: 1; filter: brightness(2.2); }
  100% { transform: scale(1.9); opacity: 0; filter: brightness(2.2); }
`;
const LOST_MS = 650;

/**
 * The stocks a player has, and for a moment the ones just lost (drawn after them, bursting). Only a
 * loss seen as it happens bursts: a preview opened mid-game shows the count as it is.
 */
const useLostStocks = (stocks: number) => {
  const last = React.useRef(stocks);
  const [lost, setLost] = React.useState(0);
  React.useEffect(() => {
    const before = last.current;
    last.current = stocks;
    if (stocks >= before) {
      setLost(0);
      return;
    }
    setLost(before - stocks);
    const t = setTimeout(() => setLost(0), LOST_MS);
    return () => clearTimeout(t);
  }, [stocks]);
  return lost;
};

const PlayerCell = ({
  player,
  now,
  align,
  winner,
  dim,
}: {
  player: Game["players"][number];
  now?: { stocks: number; percent: number; ko?: boolean };
  align: "left" | "right";
  winner: boolean;
  dim: boolean;
}) => {
  const name = player.connectCode || player.tag || (player.type === 1 ? "CPU" : `Player ${player.port}`);
  const icon = getCharacterIcon(player.characterId ?? undefined, player.characterColor ?? undefined);
  const stocks = now?.stocks ?? player.startStocks ?? 4;
  const lost = useLostStocks(stocks);
  return (
    <div
      css={css`
        display: flex;
        align-items: center;
        gap: 10px;
        flex-direction: ${align === "left" ? "row" : "row-reverse"};
        opacity: ${dim ? 0.55 : 1};
        min-width: 0;
      `}
    >
      <img src={icon} width={34} height={34} alt="" />
      <div
        css={css`
          display: flex;
          flex-direction: column;
          align-items: ${align === "left" ? "flex-start" : "flex-end"};
          min-width: 0;
        `}
      >
        <span
          css={css`
            display: flex;
            align-items: center;
            gap: 4px;
            font-size: 14px;
            font-weight: 600;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            max-width: 100%;
          `}
        >
          {winner && <Crown />}
          {name}
        </span>
        <span
          css={css`
            display: flex;
            align-items: center;
            gap: 6px;
            flex-direction: ${align === "left" ? "row" : "row-reverse"};
          `}
        >
          <span
            css={css`
              display: flex;
              gap: 1px;
            `}
          >
            {stocks <= 4 ? (
              <>
                {Array.from({ length: stocks }, (_, i) => (
                  <img key={i} src={icon} width={14} height={14} alt="" />
                ))}
                {Array.from({ length: Math.min(lost, 4 - stocks) }, (_, i) => (
                  <img
                    key={`lost-${stocks + i}`}
                    src={icon}
                    width={14}
                    height={14}
                    alt=""
                    css={css`
                      animation: ${stockLost} ${LOST_MS}ms ease-out forwards;
                      @media (prefers-reduced-motion: reduce) {
                        animation: none;
                        opacity: 0;
                      }
                    `}
                  />
                ))}
              </>
            ) : (
              <>
                <img src={icon} width={14} height={14} alt="" />
                <span
                  css={css`
                    font-size: 12px;
                  `}
                >
                  ×{stocks}
                </span>
              </>
            )}
          </span>
          {now && (
            <span
              css={css`
                font-size: 15px;
                font-weight: 700;
                font-variant-numeric: tabular-nums;
                color: ${percentColor(now.percent)};
                /* (hidden while KO'd, as Melee's own HUD does: the stock goes first, the percent
                   comes back as 0% on the revival platform; its room is kept, so nothing moves) */
                opacity: ${now.ko ? 0 : 1};
                transition: opacity 200ms ease;
              `}
            >
              {Math.floor(now.percent)}%
            </span>
          )}
        </span>
      </div>
    </div>
  );
};

const Strip = ({ image, dim, children }: React.PropsWithChildren<{ image?: string; dim?: boolean }>) => (
  <div
    css={css`
      position: relative;
      isolation: isolate;
      display: flex;
      align-items: center;
      gap: 14px;
      min-height: 50px;
      padding: 8px 14px;
      border-radius: 10px;
      overflow: hidden;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.06);
    `}
  >
    {image && (
      <div
        css={css`
          position: absolute;
          inset: 0;
          z-index: -1;
          background-image: linear-gradient(
              90deg,
              rgba(10, 20, 40, 0.88),
              rgba(10, 20, 40, ${dim ? 0.85 : 0.6}) 50%,
              rgba(10, 20, 40, 0.88)
            ),
            url("${image}");
          background-size: cover;
          background-position: center;
          filter: ${dim ? "grayscale(0.6)" : "none"};
        `}
      />
    )}
    {children}
  </div>
);

/** The winner's crown: gold, with a little shine */
const Crown = () => (
  <svg width="18" height="14" viewBox="0 0 24 18" aria-label="Winner" role="img">
    <defs>
      <linearGradient id="sw-crown" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffe58a" />
        <stop offset="1" stopColor="#f0b429" />
      </linearGradient>
    </defs>
    <path
      d="M2 5.5 7 10l5-8 5 8 5-4.5-2 10.5H4z"
      fill="url(#sw-crown)"
      stroke="#c98a10"
      strokeWidth="1"
      strokeLinejoin="round"
    />
    <circle cx="2" cy="5" r="1.6" fill="#ffe58a" />
    <circle cx="12" cy="1.8" r="1.6" fill="#ffe58a" />
    <circle cx="22" cy="5" r="1.6" fill="#ffe58a" />
    <rect x="4" y="14.5" width="16" height="2.2" rx="0.8" fill="#e09f1f" />
  </svg>
);

const fadeIn = keyframes`
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: none; }
`;

// ---- No game on ----------------------------------------------------------------------------------

/** The tournament stages, from the launcher's own pictures */
const WAITING_STAGES = [31, 32, 28, 8, 2, 3]; // Battlefield, FD, Dream Land, Yoshi's, Fountain, Stadium
const STAGE_SECONDS = 6;

const crossfade = keyframes`
  0% { opacity: 0; transform: scale(1.04); }
  4% { opacity: 1; }
  ${(100 / WAITING_STAGES.length).toFixed(2)}% { opacity: 1; }
  ${(100 / WAITING_STAGES.length + 4).toFixed(2)}% { opacity: 0; transform: scale(1.12); }
  100% { opacity: 0; transform: scale(1.12); }
`;

const pulse = keyframes`
  0% { box-shadow: 0 0 0 0 rgba(93, 184, 255, 0.55); }
  70% { box-shadow: 0 0 0 9px rgba(93, 184, 255, 0); }
  100% { box-shadow: 0 0 0 0 rgba(93, 184, 255, 0); }
`;

/** No game on: the stages drifting by, dimmed, and what the Wii is doing */
const WaitingStrip = ({ label }: { label: string }) => {
  const cycle = WAITING_STAGES.length * STAGE_SECONDS;
  return (
    <Strip>
      <div
        aria-hidden={true}
        css={css`
          position: absolute;
          inset: 0;
          z-index: -1;
        `}
      >
        {WAITING_STAGES.map((id, i) => (
          <div
            key={id}
            style={{ backgroundImage: `url("${getStageImage(id)}")`, animationDelay: `${i * STAGE_SECONDS - cycle}s` }}
            css={css`
              position: absolute;
              inset: 0;
              background-size: cover;
              background-position: center;
              opacity: 0;
              filter: saturate(0.7) blur(1px);
              animation: ${crossfade} ${cycle}s linear infinite;
              @media (prefers-reduced-motion: reduce) {
                animation: none;
                opacity: ${i === 0 ? 1 : 0};
              }
            `}
          />
        ))}
        <div
          css={css`
            position: absolute;
            inset: 0;
            background: linear-gradient(90deg, rgba(8, 16, 34, 0.9), rgba(8, 16, 34, 0.72) 50%, rgba(8, 16, 34, 0.9));
          `}
        />
      </div>
      <div
        css={css`
          flex: 1;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 12px;
        `}
      >
        <span
          css={css`
            width: 9px;
            height: 9px;
            border-radius: 50%;
            background: #5db8ff;
            animation: ${pulse} 2s ease-out infinite;
            @media (prefers-reduced-motion: reduce) {
              animation: none;
            }
          `}
        />
        <span
          css={css`
            font-size: 15px;
            font-weight: 500;
            letter-spacing: 0.3px;
            color: rgba(255, 255, 255, 0.85);
          `}
        >
          {label}
        </span>
      </div>
    </Strip>
  );
};
