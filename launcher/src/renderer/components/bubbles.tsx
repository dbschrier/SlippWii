import { css, keyframes } from "@emotion/react";
import React from "react";

/**
 * Bubbles rising behind a screen, in the spirit of the Wii's Homebrew Channel (drawn here in CSS,
 * none of its artwork): clear bubbles with white glowing rims and a shine, of every size, swaying
 * as they rise, small ones faster. Decoration only: no pointer events, behind everything, and still
 * for a person who asked their system for less motion.
 */

const rise = keyframes`
  0% { transform: translateY(0); opacity: 0; }
  8% { opacity: 1; }
  92% { opacity: 1; }
  100% { transform: translateY(-115vh); opacity: 0; }
`;

const sway = keyframes`
  0%, 100% { transform: translateX(0); }
  50% { transform: translateX(var(--sway)); }
`;

/** A fixed pattern from a small seeded generator: the same every render and every launch */
const BUBBLES = (() => {
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return Array.from({ length: 30 }, () => {
    const size = 10 + Math.round(rand() ** 2 * 80); // mostly small, a few big
    return {
      left: Math.round(rand() * 100),
      size,
      rise: 14 + size * 0.22 + rand() * 6, // big ones slower
      delay: -rand() * 30,
      sway: (rand() < 0.5 ? -1 : 1) * (8 + rand() * 22),
      swaySecs: 3 + rand() * 4,
    };
  });
})();

export const Bubbles = React.memo(function Bubbles() {
  return (
    <div
      aria-hidden={true}
      css={css`
        position: absolute;
        inset: 0;
        overflow: hidden;
        pointer-events: none;
        z-index: 0;
        /* (they thin out toward the middle, where a screen's words are, and stay around them) */
        mask-image: radial-gradient(ellipse 46% 40% at 50% 56%, transparent 50%, black 100%);
      `}
    >
      {BUBBLES.map((b, i) => (
        // (rising, then swaying inside: two animations on two elements, so they add up)
        <span
          key={i}
          style={{ left: `${b.left}%`, animationDuration: `${b.rise}s`, animationDelay: `${b.delay}s` }}
          css={css`
            position: absolute;
            bottom: -100px;
            animation: ${rise} linear infinite;
            @media (prefers-reduced-motion: reduce) {
              animation: none;
              bottom: ${8 + ((i * 37) % 84)}%;
            }
          `}
        >
          <span
            style={{
              width: b.size,
              height: b.size,
              animationDuration: `${b.swaySecs}s`,
              ["--sway" as any]: `${b.sway}px`,
            }}
            css={css`
              display: block;
              border-radius: 50%;
              /* clear in the middle; a white rim that glows; a small shine up and to the left */
              background: radial-gradient(
                  circle at 30% 26%,
                  rgba(255, 255, 255, 0.8) 0,
                  rgba(255, 255, 255, 0.25) 8%,
                  transparent 20%
                ),
                radial-gradient(
                  circle at 50% 50%,
                  rgba(255, 255, 255, 0) 60%,
                  rgba(220, 240, 255, 0.18) 78%,
                  rgba(255, 255, 255, 0.5) 100%
                );
              border: 1px solid rgba(255, 255, 255, 0.45);
              box-shadow: 0 0 10px rgba(200, 230, 255, 0.25), inset 0 0 8px rgba(255, 255, 255, 0.18);
              animation: ${sway} ease-in-out infinite;
              @media (prefers-reduced-motion: reduce) {
                animation: none;
              }
            `}
          />
        </span>
      ))}
    </div>
  );
});
