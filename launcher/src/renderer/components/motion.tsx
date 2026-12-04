import { css, keyframes } from "@emotion/react";
import React from "react";

/**
 * The launcher's two small motions, so screens change smoothly instead of jumping:
 *
 *   EnterFade    what is inside fades in, sliding a few pixels from the side it came from;
 *                give it a new `key` for each new content (a step, a stage)
 *   SmoothHeight its height eases to its content's, instead of jumping when the content changes
 *
 * Both are still (no motion, no delay) for a person who asked their system for less motion.
 */

const enterFrom = (dx: number, dy: number) => keyframes`
  from { opacity: 0; transform: translate(${dx}px, ${dy}px); }
  to { opacity: 1; transform: none; }
`;
const FROM = {
  right: enterFrom(16, 0),
  left: enterFrom(-16, 0),
  below: enterFrom(0, 8),
};

export const EnterFade = ({
  from = "below",
  ms = 240,
  children,
}: React.PropsWithChildren<{ from?: keyof typeof FROM; ms?: number }>) => {
  // (the side it came from is kept: a later change of `from` would restart the animation)
  const [side] = React.useState(from);
  return (
    <div
      css={css`
        animation: ${FROM[side]} ${ms}ms cubic-bezier(0.2, 0.7, 0.3, 1) both;
        @media (prefers-reduced-motion: reduce) {
          animation: none;
        }
      `}
    >
      {children}
    </div>
  );
};

export const SmoothHeight = ({ ms = 220, children }: React.PropsWithChildren<{ ms?: number }>) => {
  const inner = React.useRef<HTMLDivElement>(null);
  const [height, setHeight] = React.useState<number | null>(null);
  React.useLayoutEffect(() => {
    const el = inner.current;
    if (!el) {
      return;
    }
    const measure = () => setHeight(el.offsetHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div
      style={{ height: height ?? "auto" }}
      css={css`
        overflow: hidden;
        transition: height ${ms}ms cubic-bezier(0.2, 0.7, 0.3, 1);
        @media (prefers-reduced-motion: reduce) {
          transition: none;
        }
      `}
    >
      {/* (flow-root: the margins of what is inside count in its height; without it the first and
          last children's margins fell outside it, and the bottom of the content was cut off) */}
      <div ref={inner} style={{ display: "flow-root" }}>
        {children}
      </div>
    </div>
  );
};

const slide = (from: string, to: string, o0: number, o1: number) => keyframes`
  from { transform: translateX(${from}); opacity: ${o0}; }
  to { transform: translateX(${to}); opacity: ${o1}; }
`;
const PAGE = {
  inFromRight: slide("56px", "0", 0, 1),
  inFromLeft: slide("-56px", "0", 0, 1),
  outToLeft: slide("0", "-56px", 1, 0),
  outToRight: slide("0", "56px", 1, 0),
};
const EASE = "cubic-bezier(0.22, 0.8, 0.3, 1)";

/**
 * Pages that slide: when `page` changes, the page on screen slides out to one side while the new
 * one slides in from the other, together (forward: out to the left, in from the right; back: the
 * other way). `render(page)` draws a page, so the one leaving is still drawn as it was. The height
 * eases from one page's to the next. Still for reduced motion.
 */
export function PageSlide<T extends number>({
  page,
  render,
  ms = 300,
}: {
  page: T;
  render: (page: T) => React.ReactNode;
  ms?: number;
}) {
  const [leaving, setLeaving] = React.useState<{ page: T; forward: boolean } | null>(null);
  const [entering, setEntering] = React.useState<{ page: T; forward: boolean; n: number }>({
    page,
    forward: true,
    n: 0,
  });
  if (page !== entering.page) {
    // (a new page: the one on screen starts leaving, the new one entering; set during render so the
    // two never show one frame out of step)
    const forward = page > entering.page;
    setLeaving({ page: entering.page, forward });
    setEntering({ page, forward, n: entering.n + 1 });
  }
  React.useEffect(() => {
    if (!leaving) {
      return;
    }
    const t = setTimeout(() => setLeaving(null), ms);
    return () => clearTimeout(t);
  }, [leaving, ms]);
  const moving = entering.n > 0;
  return (
    <SmoothHeight ms={ms}>
      <div
        css={css`
          position: relative;
          @media (prefers-reduced-motion: reduce) {
            & > * {
              animation: none !important;
            }
          }
        `}
      >
        {leaving && (
          <div
            key={`out-${leaving.page}`}
            aria-hidden={true}
            css={css`
              position: absolute;
              inset: 0 0 auto;
              pointer-events: none;
              animation: ${leaving.forward ? PAGE.outToLeft : PAGE.outToRight} ${ms}ms ${EASE} both;
            `}
          >
            {render(leaving.page)}
          </div>
        )}
        <div
          key={`in-${entering.n}`}
          css={css`
            animation: ${moving
              ? css`
                  ${entering.forward ? PAGE.inFromRight : PAGE.inFromLeft} ${ms}ms ${EASE} both
                `
              : "none"};
          `}
        >
          {render(entering.page)}
        </div>
      </div>
    </SmoothHeight>
  );
}
