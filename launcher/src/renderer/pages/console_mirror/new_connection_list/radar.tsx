import { css, keyframes } from "@emotion/react";

import { ReactComponent as WiiIcon } from "@/styles/images/wii_icon.svg";

const ring = keyframes`
  0% { transform: scale(0.4); opacity: 0.7; }
  100% { transform: scale(1.9); opacity: 0; }
`;

/** Rings going out from a point: the launcher listening for Wiis on the network */
export const Radar = ({ size = 96, icon = true }: { size?: number; icon?: boolean }) => (
  <div
    aria-hidden={true}
    css={css`
      position: relative;
      width: ${size}px;
      height: ${size}px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    `}
  >
    {[0, 1, 2].map((i) => (
      <span
        key={i}
        style={{ animationDelay: `${i * 0.8}s` }}
        css={css`
          position: absolute;
          inset: ${size * 0.25}px;
          border-radius: 50%;
          border: ${size > 40 ? 2 : 1.5}px solid rgba(93, 184, 255, 0.7);
          animation: ${ring} 2.4s ease-out infinite;
          @media (prefers-reduced-motion: reduce) {
            animation: none;
            opacity: ${0.5 - i * 0.15};
            transform: scale(${1 + i * 0.4});
          }
        `}
      />
    ))}
    {icon ? (
      <WiiIcon fill="#ffffff" width={size * 0.36} />
    ) : (
      <span
        css={css`
          width: ${size * 0.3}px;
          height: ${size * 0.3}px;
          border-radius: 50%;
          background: #5db8ff;
        `}
      />
    )}
  </div>
);
