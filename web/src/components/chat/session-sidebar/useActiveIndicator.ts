import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { SessionListItem } from "@shadow/shared";

interface ActiveIndicatorState {
  top: number;
  height: number;
}

/**
 * Hook for floating active indicator (sliding background), ResizeObserver, and auto-scroll.
 */
export function useActiveIndicator(
  activeSessionId: string | null,
  expandedParents: Set<string>,
  sortedSessions: SessionListItem[],
) {
  const listWrapperRef = useRef<HTMLDivElement>(null);
  const sessionItemRefs = useRef<Map<string, HTMLElement>>(new Map());
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [activeIndicator, setActiveIndicator] = useState<ActiveIndicatorState | null>(null);
  const hasAnimated = useRef(false);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);

  /** Callback ref for registering/unregistering session item elements */
  const setSessionItemRef = useCallback((sessionId: string, el: HTMLDivElement | null) => {
    if (el) {
      sessionItemRefs.current.set(sessionId, el);
    } else {
      sessionItemRefs.current.delete(sessionId);
    }
  }, []);

  // Mede posição do item ativo relativo ao wrapper da lista
  const updateActiveIndicator = useCallback(() => {
    if (!activeSessionId || !listWrapperRef.current) {
      setActiveIndicator(null);
      return;
    }

    const el = sessionItemRefs.current.get(activeSessionId);
    if (!el) {
      setActiveIndicator(null);
      return;
    }

    const wrapperRect = listWrapperRef.current.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();

    setActiveIndicator({
      top: elRect.top - wrapperRect.top,
      height: elRect.height,
    });
  }, [activeSessionId]);

  // ResizeObserver — observa o item ativo e re-mede quando a altura muda
  useEffect(() => {
    resizeObserverRef.current?.disconnect();

    if (!activeSessionId) {
      resizeObserverRef.current = null;
      return;
    }

    const el = sessionItemRefs.current.get(activeSessionId);
    if (!el) return;

    const observer = new ResizeObserver(() => {
      updateActiveIndicator();
    });
    observer.observe(el);
    resizeObserverRef.current = observer;

    return () => {
      observer.disconnect();
      resizeObserverRef.current = null;
    };
  }, [activeSessionId, updateActiveIndicator, sortedSessions]);

  // Atualiza indicador quando muda sessão ativa, expande/colapsa, ou sessões mudam
  useLayoutEffect(() => {
    const raf = requestAnimationFrame(() => {
      updateActiveIndicator();
      if (!hasAnimated.current) {
        requestAnimationFrame(() => {
          hasAnimated.current = true;
        });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [activeSessionId, expandedParents, sortedSessions, updateActiveIndicator]);

  // Auto-scroll pra centralizar a sessão ativa
  useEffect(() => {
    if (!activeSessionId || !scrollContainerRef.current) return;

    const el = sessionItemRefs.current.get(activeSessionId);
    if (!el) return;

    const timer = setTimeout(() => {
      const container = scrollContainerRef.current;
      if (!container) return;

      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();

      const containerCenter = containerRect.height / 2;
      const elCenter = elRect.top - containerRect.top + elRect.height / 2;
      const scrollDelta = elCenter - containerCenter;
      const targetScroll = container.scrollTop + scrollDelta;

      container.scrollTo({
        top: targetScroll,
        behavior: "smooth",
      });
    }, 50);

    return () => clearTimeout(timer);
  }, [activeSessionId]);

  return {
    listWrapperRef,
    scrollContainerRef,
    sessionItemRefs,
    activeIndicator,
    hasAnimated,
    setSessionItemRef,
  };
}
