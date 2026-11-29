"use client";

import { useState, useEffect, useRef } from "react";

interface ThinkingTimerProps {
  /** Whether thinking is currently in progress (timer ticks) */
  isActive: boolean;
  /** Fixed duration to display (overrides live timer when set) */
  finalDurationMs?: number;
}

/**
 * Formats milliseconds into a human-readable duration.
 * < 1s: "0.Xs"
 * < 60s: "X.Ys"
 * >= 60s: "Xm Ys"
 */
function formatDuration(ms: number): string {
  const seconds = ms / 1000;
  if (seconds < 60) {
    return `${seconds.toFixed(1)}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);
  return `${minutes}m ${remainingSeconds}s`;
}

/**
 * Live timer that ticks during thinking phase, freezes when done.
 * Shows elapsed time in compact format.
 *
 * Uses setInterval(250ms) instead of requestAnimationFrame — we only
 * need 4 updates/sec for a human-readable timer, not 60fps.
 */
export function ThinkingTimer({ isActive, finalDurationMs }: Readonly<ThinkingTimerProps>) {
  const [elapsed, setElapsed] = useState(0);
  const startTimeRef = useRef<number | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!isActive) {
      // Stop ticking — freeze at current elapsed
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }

    // Start or resume
    if (startTimeRef.current === null) {
      startTimeRef.current = performance.now();
    }

    intervalRef.current = setInterval(() => {
      const ms = performance.now() - startTimeRef.current!;
      setElapsed(ms);
    }, 250);

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [isActive]);

  // Reset when a new thinking session starts (active transitions from false → true)
  const wasActiveRef = useRef(false);
  useEffect(() => {
    if (isActive && !wasActiveRef.current) {
      // New thinking session
      startTimeRef.current = performance.now();
      setElapsed(0);
    }
    wasActiveRef.current = isActive;
  }, [isActive]);

  const displayMs = finalDurationMs ?? elapsed;

  return (
    <span className="text-muted-foreground/60 font-mono tabular-nums">
      {formatDuration(displayMs)}
    </span>
  );
}

export { formatDuration };
