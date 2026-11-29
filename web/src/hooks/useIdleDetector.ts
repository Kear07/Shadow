"use client";

import { useEffect } from "react";

/**
 * Detects user inactivity and adds `.user-idle` class to <html>.
 *
 * When the user is focused on the app but not interacting, the Chromium
 * compositor keeps generating frames at 120Hz if there's any "damage" —
 * like the textarea caret blink (~500ms cycle) or micro CSS animations.
 *
 * CRITICAL: `caret-color: transparent` does NOT stop the compositor blink
 * timer. Chromium toggles opacity 1.0 ↔ 0.001f internally every 500ms,
 * causing damage regardless of caret color. The only way to stop it:
 * 1. blur() the focused element — stops the timer completely
 * 2. caret-animation: manual (CSS, Chromium 133+)
 *
 * Strategy: after IDLE_TIMEOUT_MS of no interaction, blur() the active
 * element if it's a text input. On the next keydown/mouse event, restore
 * focus automatically — the user doesn't notice the round-trip.
 *
 * Default timeout is 5s — long enough to not affect normal UX, short
 * enough to stop unnecessary compositor damage while reading.
 *
 * Call once at the application root.
 */
const IDLE_TIMEOUT_MS = 5_000;

/** Focusable elements whose caret blink causes compositor damage */
const FOCUSABLE_SELECTORS =
  "textarea, input[type='text'], input:not([type]), [contenteditable]";

export function useIdleDetector(): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let isIdle = false;
    /** Element that was blurred on idle — restore on markActive */
    let blurredElement: HTMLElement | null = null;

    function markActive() {
      if (isIdle) {
        isIdle = false;
        document.documentElement.classList.remove("user-idle");

        // Restore focus to the element we blurred on idle entry.
        // rAF ensures the DOM has processed the input event before
        // moving focus — avoids race condition with keydown handlers.
        if (blurredElement && document.body.contains(blurredElement)) {
          const el = blurredElement;
          blurredElement = null;
          requestAnimationFrame(() => el.focus());
        } else {
          blurredElement = null;
        }
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(markIdle, IDLE_TIMEOUT_MS);
    }

    function markIdle() {
      if (!isIdle) {
        isIdle = true;
        document.documentElement.classList.add("user-idle");

        // Blur the focused element if it's an input/textarea — stops the
        // Chromium compositor caret blink timer. Without this, the compositor
        // generates 1 frame every 500ms even with caret-color: transparent.
        const active = document.activeElement;
        if (
          active &&
          active instanceof HTMLElement &&
          active.matches(FOCUSABLE_SELECTORS)
        ) {
          blurredElement = active;
          active.blur();
        }
      }
    }

    const events: Array<keyof WindowEventMap> = [
      "mousemove",
      "mousedown",
      "keydown",
      "scroll",
      "touchstart",
      "wheel",
      "pointerdown",
    ];

    const opts: AddEventListenerOptions = { passive: true, capture: true };

    for (const evt of events) {
      window.addEventListener(evt, markActive, opts);
    }

    timer = setTimeout(markIdle, IDLE_TIMEOUT_MS);

    return () => {
      for (const evt of events) {
        window.removeEventListener(evt, markActive, opts);
      }
      if (timer) clearTimeout(timer);
      blurredElement = null;
      document.documentElement.classList.remove("user-idle");
    };
  }, []);
}
