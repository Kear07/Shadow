"use client";

import { useEffect } from "react";

/**
 * Adds/removes a `tab-hidden` class on <html> when the page is not visible.
 * CSS rules keyed on `.tab-hidden` pause all infinite animations, saving CPU/GPU
 * when the user switches to another tab or minimizes the window.
 *
 * Should be called once at the app root level.
 */
export function usePageVisibility(): void {
  useEffect(() => {
    function handleVisibilityChange() {
      if (document.hidden) {
        document.documentElement.classList.add("tab-hidden");
      } else {
        document.documentElement.classList.remove("tab-hidden");
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    // Set initial state
    handleVisibilityChange();

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      document.documentElement.classList.remove("tab-hidden");
    };
  }, []);
}
