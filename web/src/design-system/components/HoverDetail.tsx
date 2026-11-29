"use client";

import { cn } from "@/lib/utils";
import { useState, useRef, useCallback, useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface HoverDetailProps {
  /** Content shown in the hover card — string or rich ReactNode */
  detail: ReactNode;
  /** Delay before showing in ms. Default: 400 */
  delay?: number;
  /** Width class. Default: "w-64" */
  width?: string;
  /** Max height before scrolling. Default: "max-h-52" */
  maxHeight?: string;
  /** Enable overflow scroll on the card itself. Default: true */
  scroll?: boolean;
  /** The trigger element */
  children: ReactNode;
  className?: string;
}

/**
 * HoverDetail — shows a detail card on hover via portal.
 *
 * Uses portal to escape overflow-hidden on parent containers.
 * Positioning trick: uses CSS `bottom` (distance from viewport bottom)
 * so the card grows upward without needing to know its own height.
 * Falls back to `top` when trigger is near the top of the viewport.
 *
 * Interactive: user can hover over the card to scroll.
 * 150ms grace period when moving mouse between trigger and card.
 */
export function HoverDetail({
  detail,
  delay = 400,
  width = "w-64",
  maxHeight = "max-h-52",
  scroll = true,
  children,
  className,
}: Readonly<HoverDetailProps>) {
  const [visible, setVisible] = useState(false);
  const [showBelow, setShowBelow] = useState(false);
  const [coords, setCoords] = useState({ value: 0, left: 0 });
  const triggerRef = useRef<HTMLDivElement>(null);
  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const cancelHide = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const cancelShow = useCallback(() => {
    if (showTimerRef.current) {
      clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
  }, []);

  const show = useCallback(() => {
    cancelHide();
    showTimerRef.current = setTimeout(() => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const gap = 8;
      const below = rect.top < 200;

      setShowBelow(below);
      setCoords({
        // For "above": use bottom = viewport height - trigger top + gap
        // For "below": use top = trigger bottom + gap
        value: below
          ? rect.bottom + gap
          : window.innerHeight - rect.top + gap,
        left: rect.left + rect.width / 2,
      });
      setVisible(true);
    }, delay);
  }, [delay, cancelHide]);

  const hide = useCallback(() => {
    cancelShow();
    hideTimerRef.current = setTimeout(() => setVisible(false), 150);
  }, [cancelShow]);

  useEffect(() => {
    return () => {
      if (showTimerRef.current) clearTimeout(showTimerRef.current);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

  return (
    <div
      ref={triggerRef}
      role="group"
      className={cn("relative", className)}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}

      {visible &&
        mounted &&
        createPortal(
          <div
            role="tooltip"
            className={cn(
              "fixed -translate-x-1/2 z-[9000]",
              "rounded-lg bg-popover/95 backdrop-blur-sm",
              "border border-border/50 shadow-lg",
              "animate-in fade-in duration-150",
              scroll && "overflow-y-auto overscroll-contain",
              maxHeight,
              width,
              showBelow ? "slide-in-from-top-1" : "slide-in-from-bottom-1",
            )}
            style={
              showBelow
                ? { top: coords.value, left: coords.left }
                : { bottom: coords.value, left: coords.left }
            }
            onMouseEnter={cancelHide}
            onMouseLeave={hide}
          >
            {typeof detail === "string" ? (
              <p className="px-3 py-2 text-sm text-muted-foreground leading-relaxed">
                {detail}
              </p>
            ) : (
              detail
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
