import React from "react";

/**
 * Animates a list's children when they move, come or go (the "FLIP" technique): each child marked
 * data-flip-key is measured before and after a render; one that moved slides from where it was,
 * one that is new fades and rises in. No library; skipped for a person who asked their system
 * for less motion.
 */
export function useFlip<T extends HTMLElement>(deps: React.DependencyList, ms = 260): React.RefObject<T> {
  const ref = React.useRef<T>(null);
  const last = React.useRef(new Map<string, DOMRect>());

  React.useLayoutEffect(() => {
    const root = ref.current;
    if (!root) {
      return;
    }
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const now = new Map<string, DOMRect>();
    root.querySelectorAll<HTMLElement>(":scope > [data-flip-key]").forEach((el) => {
      const key = el.dataset.flipKey!;
      const rect = el.getBoundingClientRect();
      now.set(key, rect);
      if (reduce || !el.animate) {
        return;
      }
      const before = last.current.get(key);
      if (!before) {
        if (last.current.size > 0) {
          el.animate(
            [
              { opacity: 0, transform: "translateY(8px) scale(0.98)" },
              { opacity: 1, transform: "none" },
            ],
            { duration: ms, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" },
          );
        }
        return;
      }
      const dx = before.left - rect.left;
      const dy = before.top - rect.top;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
          duration: ms,
          easing: "cubic-bezier(0.2, 0.7, 0.2, 1)",
        });
      }
    });
    last.current = now;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return ref;
}
