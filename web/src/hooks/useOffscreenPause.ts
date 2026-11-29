"use client";

/**
 * useOffscreenPause — Pauses CSS animations on elements outside the viewport.
 *
 * Uses IntersectionObserver to watch target elements inside a scroll container.
 * When an element scrolls out of view, it gets the `offscreen` class which
 * pauses all descendant animations via CSS. When it scrolls back in, the
 * class is removed and animations resume.
 *
 * Also watches for DOM mutations (new children added/removed) to keep the
 * observer in sync with dynamic lists (agents added, sessions expanded, etc).
 *
 * CSS companion rule (globals.css):
 *   .offscreen *,
 *   .offscreen *::before,
 *   .offscreen *::after { animation-play-state: paused !important; }
 *
 * Cost: zero per-frame work. IntersectionObserver is browser-native and
 * fires only on visibility transitions. MutationObserver fires only on
 * DOM structure changes.
 */

import { useEffect } from "react";

/**
 * Observes elements inside a scroll container and toggles `.offscreen`
 * class on elements that leave/enter the visible area.
 *
 * @param scrollRef - Ref to the scrollable container (overflow-y: auto/scroll).
 *   Used as the IO root (viewport for visibility checks).
 * @param selector - CSS selector for the items to observe inside the container.
 *   Defaults to direct children (":scope > *").
 * @param enabled - Whether to activate observation (default: true).
 */
export function useOffscreenPause(
  scrollRef: React.RefObject<HTMLElement | null>,
  selector = ":scope > *",
  enabled = true,
): void {
  useEffect(() => {
    const root = scrollRef.current;
    if (!root || !enabled) return;

    const observed = new Set<Element>();

    // ── IntersectionObserver: toggle .offscreen on visibility change ──
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.remove("offscreen");
          } else {
            entry.target.classList.add("offscreen");
          }
        }
      },
      {
        root,
        // 50px margin so animations resume slightly before the element
        // scrolls into view — prevents a visible "pop" on fast scroll.
        rootMargin: "50px 0px",
        threshold: 0,
      },
    );

    // Observe all matching elements
    const syncObserved = () => {
      const targets = root.querySelectorAll(selector);
      const current = new Set<Element>();

      for (const el of targets) {
        current.add(el);
        if (!observed.has(el)) {
          io.observe(el);
          observed.add(el);
        }
      }

      // Unobserve removed elements
      for (const el of observed) {
        if (!current.has(el)) {
          io.unobserve(el);
          el.classList.remove("offscreen");
          observed.delete(el);
        }
      }
    };

    syncObserved();

    // ── MutationObserver: re-sync when list children change ──
    const mo = new MutationObserver(() => {
      syncObserved();
    });

    mo.observe(root, { childList: true, subtree: false });

    return () => {
      io.disconnect();
      mo.disconnect();
      // Clean up: remove .offscreen from all observed elements
      for (const el of observed) {
        el.classList.remove("offscreen");
      }
      observed.clear();
    };
  }, [scrollRef, selector, enabled]);
}
