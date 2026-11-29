"use client";

import { useRef, useState, useEffect, useCallback, type ReactNode } from "react";

/**
 * WidgetReveal — animates enter/exit of a child widget using CSS transitions.
 *
 * Enter: height grows from 0 + fade-in + subtle scale (feels like "growing into place")
 * Exit:  height shrinks to 0 + fade-out (feels like "collapsing away")
 *
 * Uses CSS grid-template-rows 0fr→1fr trick for smooth height animation
 * without needing to know the child's height in advance.
 *
 * Usage:
 *   <WidgetReveal visible={!!pendingQuestion} onExitDone={handleCleanup}>
 *     <QuestionWizard ... />
 *   </WidgetReveal>
 */
interface WidgetRevealProps {
  /** Whether the widget should be visible */
  visible: boolean;
  /** Called after exit animation finishes */
  onExitDone?: () => void;
  children: ReactNode;
  className?: string;
}

export function WidgetReveal({ visible, onExitDone, children, className }: Readonly<WidgetRevealProps>) {
  // Track mount state so we can delay unmount until exit animation finishes
  const [mounted, setMounted] = useState(visible);
  // Track whether we should show the "open" state (drives CSS transition)
  const [show, setShow] = useState(false);
  const onExitDoneRef = useRef(onExitDone);
  onExitDoneRef.current = onExitDone;

  useEffect(() => {
    if (!visible) return;
    // Mount immediately, then show on next frame (so CSS transition triggers)
    setMounted(true);
    const raf = requestAnimationFrame(() => setShow(true));
    return () => cancelAnimationFrame(raf);
  }, [visible]);

  useEffect(() => {
    if (visible) return;
    // Start exit animation
    setShow(false);
  }, [visible]);

  const handleTransitionEnd = useCallback(() => {
    if (!visible) {
      setMounted(false);
      onExitDoneRef.current?.();
    }
  }, [visible]);

  if (!mounted) return null;

  return (
    <div
      className={`widget-reveal ${className ?? ""}`}
      data-open={show}
      onTransitionEnd={handleTransitionEnd}
    >
      <div className="widget-reveal-inner">
        {children}
      </div>
    </div>
  );
}
