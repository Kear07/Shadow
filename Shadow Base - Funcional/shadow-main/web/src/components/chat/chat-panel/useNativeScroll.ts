import { useCallback, useEffect, useRef, useState } from "react";
import { useChatStore } from "@/store/chatStore";
import {
  sharedIsAtBottomRef,
  streamingStickyRef,
  scrollContainerRef,
} from "./constants";

/**
 * Threshold em pixels para considerar o user "at bottom".
 * Usado para: scroll-to-bottom button, auto-scroll em novas mensagens.
 */
const AT_BOTTOM_THRESHOLD = 100;

/**
 * Manages native scroll for the chat message list.
 *
 * Replaces useScrollManagement (Virtuoso-based) with a simpler native approach:
 * - Scroll event listener to track isAtBottom
 * - IntersectionObserver on sentinel to trigger loadOlderMessages
 * - Manual scroll detection (wheel/touch/keyboard up) to disable sticky during streaming
 * - scrollToBottom() via DOM scrollTo
 *
 * The container uses normal flex-col (top-to-bottom). Auto-scroll is done via
 * scrollTo({ top: scrollHeight }) when new content arrives and user is at bottom.
 *
 * Scroll during streaming:
 * Same streamingStickyRef approach — set true when streaming starts with user at bottom,
 * only set false by real user interaction (wheel up / touch up / keyboard up).
 * During streaming, a ResizeObserver on the container triggers scrollToBottom
 * when content grows and sticky is active.
 */
export function useNativeScroll() {
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const hasMoreMessages = useChatStore((s) => s.hasMoreMessages);
  const isLoadingOlder = useChatStore((s) => s.isLoadingOlder);
  const loadOlderMessages = useChatStore((s) => s.loadOlderMessages);

  const containerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const isAtBottomRef = useRef(true);
  const isInitialLoad = useRef(true);
  const prevIsStreamingRef = useRef(false);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  // Sync module-level ref for use by other components (Footer, StreamingListItem)
  const syncContainerRef = useCallback((el: HTMLDivElement | null) => {
    containerRef.current = el;
    scrollContainerRef.current = el;
  }, []);

  // ── Helper: check if at bottom ──
  const checkIsAtBottom = useCallback(() => {
    const el = containerRef.current;
    if (!el) return true;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    return distanceFromBottom <= AT_BOTTOM_THRESHOLD;
  }, []);

  // ── Helper: scroll to bottom ──
  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = containerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    // After programmatic scroll, we ARE at bottom. Force refs so the scroll
    // event handler (which fires async) doesn't disagree due to layout shifts.
    isAtBottomRef.current = true;
    sharedIsAtBottomRef.current = true;
  }, []);

  // ── Reset on session switch ──
  useEffect(() => {
    isAtBottomRef.current = true;
    sharedIsAtBottomRef.current = true;
    streamingStickyRef.current = true;
    setShowScrollToBottom(false);

    // Scroll to bottom on session switch — double-rAF so React has flushed
    // the DOM with the session's messages before we read scrollHeight.
    // A single rAF can fire before the paint, reading scrollHeight ~ 0 and
    // scrolling to the top instead of the bottom.
    const raf = requestAnimationFrame(() => {
      requestAnimationFrame(() => scrollToBottom());
    });
    return () => cancelAnimationFrame(raf);
  }, [activeSessionId, scrollToBottom]);

  // ── Streaming transition: sticky init/teardown ──
  // Grace period ref: after streaming ends, ignore "not at bottom" checks
  // for a brief window. The streaming bubble exit (fade-out + linger) causes
  // scrollHeight to shrink, which can momentarily push scrollTop away from
  // the bottom. Without grace, isAtBottomRef flips to false and the next
  // scrollOnNewContent() won't auto-scroll.
  const postStreamingGraceRef = useRef(false);

  useEffect(() => {
    if (isStreaming && !prevIsStreamingRef.current) {
      // false → true: capture current at-bottom state
      streamingStickyRef.current = isAtBottomRef.current;
      postStreamingGraceRef.current = false;
    }
    if (!isStreaming && prevIsStreamingRef.current) {
      // true → false: if sticky was active, force at-bottom and start grace period
      if (streamingStickyRef.current) {
        isAtBottomRef.current = true;
        sharedIsAtBottomRef.current = true;
        postStreamingGraceRef.current = true;

        // Snap to bottom only if we're close — don't yank up.
        const el = containerRef.current;
        if (el) {
          const target = el.scrollHeight - el.clientHeight;
          if (target > el.scrollTop) {
            el.scrollTop = target;
          }
        }

        // Temporary ResizeObserver during grace period.
        // Catches height changes from: streaming bubble collapse, committed
        // message markdown rendering, thinking block expansion, etc.
        // Without this, the scroll stays pinned at the pre-commit position
        // and the user sees a gap at the bottom.
        let graceObserver: ResizeObserver | null = null;
        if (el) {
          graceObserver = new ResizeObserver(() => {
            // Only scroll down — if content shrinks (streaming bubble exit),
            // don't yank scroll position upward.
            const target = el.scrollHeight - el.clientHeight;
            if (target > el.scrollTop) {
              el.scrollTop = target;
            }
          });
          graceObserver.observe(el);
        }

        // End grace after the committed message settles (~350ms)
        setTimeout(() => {
          postStreamingGraceRef.current = false;
          graceObserver?.disconnect();
          graceObserver = null;
          // After grace, re-check actual position. The ResizeObserver kept us
          // at bottom during grace, so we should still be there.
          const cel = containerRef.current;
          if (cel) {
            const dist = cel.scrollHeight - cel.scrollTop - cel.clientHeight;
            if (dist <= AT_BOTTOM_THRESHOLD) {
              isAtBottomRef.current = true;
              sharedIsAtBottomRef.current = true;
            }
          }
        }, 350);
      }
      streamingStickyRef.current = false;
    }
    prevIsStreamingRef.current = isStreaming;
  }, [isStreaming]);

  // ── Scroll event listener: track at-bottom + button visibility ──
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const controller = new AbortController();

    const handleScroll = () => {
      const atBottom = checkIsAtBottom();

      // During post-streaming grace period, don't let atBottom flip to false.
      // The streaming exit animation shrinks scrollHeight, which can momentarily
      // push us away from the bottom. Force true until grace expires.
      if (postStreamingGraceRef.current && !atBottom) {
        return; // Ignore this scroll event entirely
      }

      isAtBottomRef.current = atBottom;
      sharedIsAtBottomRef.current = atBottom;

      // Re-enable sticky if user scrolled back to bottom during streaming
      if (atBottom && isStreaming) {
        streamingStickyRef.current = true;
      }

      // Show scroll-to-bottom button (hidden during streaming with sticky).
      // Only call setState when the value actually changes to avoid
      // 60fps setState calls during rAF auto-scroll.
      const shouldShow = !atBottom && !(isStreaming && streamingStickyRef.current);
      setShowScrollToBottom((prev) => prev === shouldShow ? prev : shouldShow);
    };

    el.addEventListener("scroll", handleScroll, { passive: true, signal: controller.signal });
    return () => controller.abort();
  }, [isStreaming, checkIsAtBottom]);

  // ── Manual scroll detection: disable sticky on scroll up ──
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const controller = new AbortController();
    const { signal } = controller;
    let touchStartY: number | null = null;

    // Wheel: scroll up disables sticky
    el.addEventListener("wheel", (e: WheelEvent) => {
      if (e.deltaY < 0 && streamingStickyRef.current) {
        streamingStickyRef.current = false;
      }
    }, { passive: true, signal });

    // Touch: capture start position
    el.addEventListener("touchstart", (e: TouchEvent) => {
      touchStartY = e.touches[0]?.clientY ?? null;
    }, { passive: true, signal });

    // Touch: scroll up (finger moves down on screen = scroll up in content)
    el.addEventListener("touchmove", (e: TouchEvent) => {
      if (!streamingStickyRef.current) return;
      const currentY = e.touches[0]?.clientY;
      if (currentY == null || touchStartY == null) return;
      if (currentY > touchStartY) {
        streamingStickyRef.current = false;
      }
    }, { passive: true, signal });

    // Keyboard: PageUp, ArrowUp, Home disable sticky
    el.addEventListener("keydown", (e: KeyboardEvent) => {
      if (!streamingStickyRef.current) return;
      if (e.key === "PageUp" || e.key === "ArrowUp" || e.key === "Home") {
        streamingStickyRef.current = false;
      }
    }, { passive: true, signal });

    return () => controller.abort();
  }, []);

  // ── IntersectionObserver: lazy load older messages ──
  useEffect(() => {
    const sentinel = sentinelRef.current;
    const container = containerRef.current;
    if (!sentinel || !container) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasMoreMessages && !isLoadingOlder) {
          void loadOlderMessages();
        }
      },
      { root: container, rootMargin: "200px 0px 0px 0px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMoreMessages, isLoadingOlder, loadOlderMessages]);

  // ── Scroll position preservation on prepend (older messages loaded) ──
  const prevScrollHeightRef = useRef<number>(0);

  const saveScrollPosition = useCallback(() => {
    const el = containerRef.current;
    if (el) {
      prevScrollHeightRef.current = el.scrollHeight;
    }
  }, []);

  const restoreScrollPosition = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const delta = el.scrollHeight - prevScrollHeightRef.current;
    if (delta > 0) {
      el.scrollTop += delta;
    }
  }, []);

  // ── Auto-scroll when new messages arrive (non-streaming) ──
  // When displayItems count changes and user was at bottom, scroll to bottom.
  // This handles: user sends message → new message appears → scroll follows.
  // Also checks postStreamingGraceRef — after streaming ends the bubble exit
  // animation can briefly push isAtBottomRef to false, but we still want
  // auto-scroll for the committed message that replaces the streaming bubble.
  const scrollOnNewContent = useCallback(() => {
    if (isAtBottomRef.current || streamingStickyRef.current || postStreamingGraceRef.current) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => scrollToBottom());
      });
    }
  }, [scrollToBottom]);

  // ── Auto-scroll during streaming ──
  // Polls scrollHeight at ~10fps (100ms interval) to detect content growth
  // and scroll to bottom. Previous implementation used rAF (60fps) which
  // forced a layout read every frame (~60 scrollHeight reads/s), causing
  // significant CPU usage when combined with Streamdown's DOM updates.
  //
  // 100ms interval is imperceptible for auto-scroll — content grows at
  // ~50-120ms intervals (StreamingText throttle), so 100ms catches every
  // meaningful change. CPU cost: ~10 layout reads/s vs ~60.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !isStreaming) return;

    let lastScrollHeight = el.scrollHeight;

    const tick = () => {
      if (!streamingStickyRef.current) return; // User scrolled up

      const currentScrollHeight = el.scrollHeight;
      if (currentScrollHeight !== lastScrollHeight) {
        // Only scroll DOWN — never pull scroll up when content shrinks
        // (e.g. thinking block collapse, re-render).
        const target = currentScrollHeight - el.clientHeight;
        if (target > el.scrollTop) {
          el.scrollTop = target;
        }
        lastScrollHeight = currentScrollHeight;
      }
    };

    // Initial scroll to bottom when streaming starts (only down)
    const initTarget = el.scrollHeight - el.clientHeight;
    if (initTarget > el.scrollTop) {
      el.scrollTop = initTarget;
    }

    const intervalId = setInterval(tick, 100);

    return () => clearInterval(intervalId);
  }, [isStreaming]);

  // ── Exposed scroll-to-bottom for button click ──
  // Uses instant scroll + a delayed retry. smooth scroll can be interrupted
  // by layout changes (markdown rendering, message commit, etc.), leaving
  // the user stranded mid-scroll. Instant is reliable, and the retry
  // catches cases where scrollHeight grows after the first scroll.
  const handleScrollToBottom = useCallback(() => {
    scrollToBottom("auto");
    // Retry after a tick — content may still be rendering
    requestAnimationFrame(() => scrollToBottom("auto"));
  }, [scrollToBottom]);

  return {
    containerRef,
    syncContainerRef,
    sentinelRef,
    isInitialLoad,
    isAtBottomRef,
    showScrollToBottom,
    scrollToBottom,
    scrollOnNewContent,
    handleScrollToBottom,
    saveScrollPosition,
    restoreScrollPosition,
  };
}
