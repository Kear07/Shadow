"use client";

/**
 * PulsingDots — Pure CSS animated dots with zero main-thread cost.
 *
 * Previously used JS setInterval(400ms) → setState → re-render to animate
 * dot opacity. Each instance cost ~2.5 React renders/s on the main thread.
 * With 5+ busy sessions, that's 12+ renders/s just for dots.
 *
 * Now uses CSS @keyframes (dot-pulse) with opacity-only animation — runs
 * entirely on the GPU compositor thread. Zero JS callbacks, zero React
 * renders, zero style recalcs. The nth-child delays in CSS create the
 * cascading round-robin effect.
 *
 * The component is a pure render with zero hooks — React never re-renders
 * it after mount.
 */

import { memo } from "react";

interface PulsingDotsProps {
  /** CSS class for the container (e.g. "working-dots", "thinking-dots") */
  className?: string;
  /** CSS class for each dot (overrides default "dot") */
  dotClassName?: string;
  /** Number of dots */
  count?: number;
}

/**
 * Renders dots animated via CSS @keyframes (compositor-only).
 * No hooks, no timers, no re-renders.
 */
export const PulsingDots = memo(function PulsingDots({
  className = "working-dots",
  dotClassName,
  count = 3,
}: PulsingDotsProps) {
  return (
    <span className={className} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span key={`dot-${i}`} className={dotClassName ?? "dot"} />
      ))}
    </span>
  );
});
