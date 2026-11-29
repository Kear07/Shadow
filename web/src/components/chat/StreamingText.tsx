"use client";

import { useRef, useState, useEffect } from "react";
import { MarkdownLazyStreaming as MarkdownRendererStreaming } from "@/components/MarkdownLazy";

/**
 * Adaptive throttle for markdown re-parsing during streaming.
 *
 * The Streamdown library runs `remend` (incomplete markdown preprocessor)
 * on the ENTIRE text every render — profiled at ~50ms for 7KB content.
 * Cost scales linearly with content length.
 *
 * Strategy: throttle interval grows with content size so total CPU cost
 * stays bounded regardless of response length.
 *   < 2KB  →  50ms (~20fps) — short replies stay snappy
 *   2-5KB  →  80ms (~12fps) — medium content, still smooth
 *   5-10KB → 120ms  (~8fps) — long content, minimal CPU
 *  10-20KB → 200ms  (~5fps) — very long content, caret still provides "live" feel
 *   > 20KB → 300ms  (~3fps) — extreme content, avoid blocking main thread
 *
 * The caret blink + tool pills continue at full frame rate since they
 * don't go through Streamdown.
 *
 * When streaming stops (isAnimating=false), the final content renders
 * immediately (no throttle on the last frame).
 */
function getThrottleMs(contentLength: number): number {
  if (contentLength < 2000) return 50;
  if (contentLength < 5000) return 80;
  if (contentLength < 10000) return 120;
  if (contentLength < 20000) return 200;
  return 300;
}

interface StreamingTextProps {
  content: string;
  className?: string;
  /** Whether streaming is active — controls caret, copy-button disable */
  isAnimating?: boolean;
}

/**
 * Streaming text with Streamdown mode=streaming.
 *
 * Throttles markdown re-parsing to ~20fps during active streaming.
 * When streaming stops, renders the final content immediately.
 */
export function StreamingText({ content, className, isAnimating = true }: Readonly<StreamingTextProps>) {
  const [throttled, setThrottled] = useState(content);
  const lastRenderRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Always holds the latest content — read by the trailing timer
  const latestContentRef = useRef(content);
  latestContentRef.current = content;

  useEffect(() => {
    // When streaming stops, render final content immediately
    if (!isAnimating) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setThrottled(content);
      return;
    }

    const throttleMs = getThrottleMs(content.length);
    const now = performance.now();
    const elapsed = now - lastRenderRef.current;

    if (elapsed >= throttleMs) {
      // Enough time passed — render immediately
      lastRenderRef.current = now;
      setThrottled(content);
    } else if (!timerRef.current) {
      // Schedule trailing render — reads latest content via ref
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        lastRenderRef.current = performance.now();
        setThrottled(latestContentRef.current);
      }, throttleMs - elapsed);
    }
  }, [content, isAnimating]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <MarkdownRendererStreaming content={throttled} className={className} isAnimating={isAnimating} />
  );
}
