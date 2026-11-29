import { useRef, useLayoutEffect, type RefObject } from "react";

/**
 * FLIP animation hook for reorderable lists.
 *
 * Captures the bounding rect of keyed children before a DOM update,
 * then animates each element from its old position to its new one
 * using the Web Animations API (compositor-friendly translateY).
 *
 * Usage:
 *   const containerRef = useRef<HTMLDivElement>(null);
 *   useFlipAnimation(containerRef, keys, { duration: 200 });
 *   <div ref={containerRef}> ... children with data-flip-key="..." ... </div>
 *
 * Each animated child MUST have a `data-flip-key` attribute with a stable
 * unique identifier (e.g. session id).
 */
export function useFlipAnimation(
  containerRef: RefObject<HTMLElement | null>,
  /** Ordered list of keys — when this changes, animation triggers */
  keys: string[],
  options: { duration?: number; easing?: string } = {},
) {
  const { duration = 200, easing = "cubic-bezier(0.16, 1, 0.3, 1)" } = options;
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map());

  const keyString = keys.join(",");

  // Snapshot "First" positions, then after DOM commit animate "Invert → Play"
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Respect prefers-reduced-motion
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // Still capture rects for next cycle, just skip animation
      const rects = new Map<string, DOMRect>();
      container.querySelectorAll<HTMLElement>("[data-flip-key]").forEach((el) => {
        rects.set(el.dataset.flipKey!, el.getBoundingClientRect());
      });
      prevRectsRef.current = rects;
      return;
    }

    const prev = prevRectsRef.current;
    const children = container.querySelectorAll<HTMLElement>("[data-flip-key]");

    // "Last" — current position after DOM update
    const currRects = new Map<string, DOMRect>();
    children.forEach((el) => {
      const key = el.dataset.flipKey!;
      currRects.set(key, el.getBoundingClientRect());
    });

    // "Invert + Play" — animate from old to new position
    children.forEach((el) => {
      const key = el.dataset.flipKey!;
      const first = prev.get(key);
      const last = currRects.get(key);
      if (!first || !last) return;

      const deltaY = first.top - last.top;
      if (Math.abs(deltaY) < 1) return;

      // Cancel any in-flight animations on this element
      el.getAnimations().forEach((a) => a.cancel());

      el.animate(
        [
          { transform: `translateY(${deltaY}px)` },
          { transform: "translateY(0)" },
        ],
        { duration, easing, fill: "none" },
      );
    });

    // Save current rects as "First" for next cycle
    prevRectsRef.current = currRects;
  }, [keyString, duration, easing, containerRef]);

  // Initial capture — populate prevRects on mount
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const rects = new Map<string, DOMRect>();
    container.querySelectorAll<HTMLElement>("[data-flip-key]").forEach((el) => {
      rects.set(el.dataset.flipKey!, el.getBoundingClientRect());
    });
    prevRectsRef.current = rects;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
