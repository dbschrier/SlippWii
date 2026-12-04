import { css, keyframes } from "@emotion/react";
import React from "react";

/**
 * Light shining down through water, behind a screen (with Bubbles: the Homebrew Channel's feel, in
 * CSS, none of its artwork): soft shafts fanning out from the surface, each swaying and brightening
 * on its own slow beat, and the surface itself rippling with light at the top. Decoration only: no
 * pointer events, behind everything, and still for a person who asked their system for less motion.
 */

const sway = keyframes`
  0%, 100% { transform: rotate(calc(var(--angle) - var(--swing))); }
  50% { transform: rotate(calc(var(--angle) + var(--swing))); }
`;

const breathe = keyframes`
  0%, 100% { opacity: var(--dim); }
  50% { opacity: var(--bright); }
`;

const ripple = keyframes`
  0% { background-position: 0 0, 0 0; }
  100% { background-position: 240px 0, -180px 0; }
`;

/** A fixed fan, the same every render and every launch */
const SHAFTS = [
  { angle: -34, width: 7, swing: 2.5, secs: 13, delay: -2, dim: 0.25, bright: 0.6 },
  { angle: -22, width: 11, swing: 2, secs: 17, delay: -9, dim: 0.35, bright: 0.8 },
  { angle: -12, width: 6, swing: 3, secs: 11, delay: -4, dim: 0.2, bright: 0.55 },
  { angle: -3, width: 14, swing: 2, secs: 19, delay: -12, dim: 0.4, bright: 0.85 },
  { angle: 8, width: 8, swing: 2.5, secs: 14, delay: -6, dim: 0.3, bright: 0.7 },
  { angle: 18, width: 12, swing: 2, secs: 16, delay: -1, dim: 0.35, bright: 0.75 },
  { angle: 29, width: 6, swing: 3, secs: 12, delay: -8, dim: 0.2, bright: 0.5 },
  { angle: 38, width: 9, swing: 2, secs: 18, delay: -14, dim: 0.25, bright: 0.55 },
];

export const LightRays = React.memo(function LightRays() {
  return (
    <div
      aria-hidden={true}
      css={css`
        position: absolute;
        inset: 0;
        overflow: hidden;
        pointer-events: none;
        z-index: 0;
      `}
    >
      {/* (the shafts: each hangs from a point just above the top middle, and fades as it goes down) */}
      {SHAFTS.map((s, i) => (
        <span
          key={i}
          style={
            {
              width: `${s.width}%`,
              marginLeft: `${-s.width / 2}%`,
              ["--angle"]: `${s.angle}deg`,
              ["--swing"]: `${s.swing}deg`,
              ["--dim"]: s.dim,
              ["--bright"]: s.bright,
              animationDuration: `${s.secs}s, ${s.secs * 0.7}s`,
              animationDelay: `${s.delay}s, ${s.delay * 1.3}s`,
            } as React.CSSProperties
          }
          css={css`
            position: absolute;
            top: -12%;
            left: 50%;
            height: 125%;
            transform-origin: 50% 0;
            transform: rotate(var(--angle));
            opacity: var(--dim);
            background: linear-gradient(
              180deg,
              rgba(200, 235, 255, 0.34) 0%,
              rgba(160, 215, 255, 0.14) 35%,
              rgba(120, 190, 255, 0.04) 65%,
              transparent 85%
            );
            filter: blur(10px);
            mix-blend-mode: screen;
            animation-name: ${sway}, ${breathe};
            animation-timing-function: ease-in-out;
            animation-iteration-count: infinite;
            @media (prefers-reduced-motion: reduce) {
              animation: none;
            }
          `}
        />
      ))}
      {/* (the surface: two bands of light drifting past each other, only near the top) */}
      <span
        css={css`
          position: absolute;
          inset: 0 0 auto;
          height: 20%;
          opacity: 0.55;
          /* (soft patches of light, blurred, not rings: water's surface seen from below) */
          background-image: radial-gradient(ellipse 50% 42% at 50% 50%, rgba(215, 240, 255, 0.3), transparent 70%),
            radial-gradient(ellipse 45% 38% at 50% 50%, rgba(190, 230, 255, 0.22), transparent 70%);
          background-size: 150px 34px, 230px 48px;
          filter: blur(5px);
          mask-image: linear-gradient(180deg, black, transparent);
          mix-blend-mode: screen;
          animation: ${ripple} 14s linear infinite;
          @media (prefers-reduced-motion: reduce) {
            animation: none;
          }
        `}
      />
    </div>
  );
});
