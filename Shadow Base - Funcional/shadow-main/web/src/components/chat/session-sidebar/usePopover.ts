import { useCallback, useRef, useState } from "react";

/**
 * Hook for managing the hover popover (delayed show/hide with timer management).
 */
export function usePopover(sessionItemRefs: React.RefObject<Map<string, HTMLElement>>) {
  const [popoverSessionId, setPopoverSessionId] = useState<string | null>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number } | null>(null);
  const popoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const popoverCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  /** Inicia timer pra mostrar popover após delay */
  const startPopoverTimer = useCallback(
    (sessionId: string) => {
      // Cancela qualquer fechamento pendente
      if (popoverCloseTimer.current) {
        clearTimeout(popoverCloseTimer.current);
        popoverCloseTimer.current = null;
      }
      if (popoverTimer.current) clearTimeout(popoverTimer.current);
      popoverTimer.current = setTimeout(() => {
        const el = sessionItemRefs.current.get(sessionId);
        if (el) {
          const rect = el.getBoundingClientRect();
          setPopoverPos({
            top: rect.top + rect.height / 2,
            left: rect.right + 4,
          });
        }
        setPopoverSessionId(sessionId);
        popoverTimer.current = null;
      }, 400);
    },
    [sessionItemRefs],
  );

  /** Fecha popover imediatamente */
  const cancelPopoverNow = useCallback(() => {
    if (popoverTimer.current) {
      clearTimeout(popoverTimer.current);
      popoverTimer.current = null;
    }
    if (popoverCloseTimer.current) {
      clearTimeout(popoverCloseTimer.current);
      popoverCloseTimer.current = null;
    }
    setPopoverSessionId(null);
    setPopoverPos(null);
  }, []);

  /** Fecha popover com delay (dá tempo do mouse ir pro popover) */
  const cancelPopover = useCallback(() => {
    if (popoverTimer.current) {
      clearTimeout(popoverTimer.current);
      popoverTimer.current = null;
    }
    if (popoverCloseTimer.current) clearTimeout(popoverCloseTimer.current);
    popoverCloseTimer.current = setTimeout(() => {
      setPopoverSessionId(null);
      setPopoverPos(null);
      popoverCloseTimer.current = null;
    }, 150);
  }, []);

  return {
    popoverSessionId,
    popoverPos,
    popoverRef,
    popoverTimer,
    popoverCloseTimer,
    startPopoverTimer,
    cancelPopover,
    cancelPopoverNow,
  };
}
