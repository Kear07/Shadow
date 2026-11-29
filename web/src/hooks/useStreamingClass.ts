"use client";

import { useEffect } from "react";
import { useChatStore } from "@/store/chatStore";

/**
 * Adds/removes a `streaming-active` class on <html> when ANY session is busy.
 * CSS rules keyed on `.streaming-active` pause Tailwind infinite animations
 * (animate-pulse, animate-spin, animate-bounce-subtle), thinking rings,
 * subagent comet paths, and input-processing-glow to reduce compositor work
 * during the most CPU-intensive phase.
 *
 * Sidebar status indicators (avatar-ring-busy, sidebar-spinner, session-bar-busy,
 * working-dots) use custom compositor-only classes and are NOT paused — they
 * keep running during streaming at near-zero CPU cost.
 *
 * Previously this only checked `isStreaming` (active session), which meant
 * background sessions streaming would leave animations running at 60fps.
 * Now checks `busySessionIds.length > 0` to cover all concurrent streams.
 *
 * Should be called once at the app root level (alongside usePageVisibility).
 */
export function useStreamingClass(): void {
  const anyBusy = useChatStore((s) => s.busySessionIds.length > 0);

  useEffect(() => {
    if (anyBusy) {
      document.documentElement.classList.add("streaming-active");
    } else {
      document.documentElement.classList.remove("streaming-active");
    }
  }, [anyBusy]);
}
