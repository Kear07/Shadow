import { useCallback, useEffect, useRef, useState } from "react";
import {
  SIDEBAR_MIN_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_WIDTH_KEY,
  ICON_STRIP_WIDTH,
  LIST_MIN_HEIGHT_VH,
  LIST_MAX_HEIGHT_VH,
  LIST_HEIGHT_KEY,
  getSavedWidth,
  getSavedListHeight,
} from "./constants";

/**
 * Hook for horizontal sidebar width resize via drag.
 *
 * During drag: applies width via CSS variable directly on the DOM element
 * (zero React re-renders). On mouseUp: syncs React state + persists to
 * localStorage in a single setState.
 *
 * Returns a ref that must be attached to the resizable container so the
 * hook can manipulate its style directly during drag.
 */
export function useSidebarWidthResize() {
  const [sidebarWidth, setSidebarWidth] = useState(getSavedWidth);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDragging = useRef(false);
  const dragStartX = useRef(0);
  const dragStartWidth = useRef(0);
  const currentWidth = useRef(sidebarWidth);

  // Keep ref in sync when state changes (e.g. initial load, programmatic set)
  currentWidth.current = sidebarWidth;

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      isDragging.current = true;
      dragStartX.current = e.clientX;
      dragStartWidth.current = currentWidth.current;
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";

      // Disable CSS transition during drag — transition is for open/close toggle
      const el = containerRef.current;
      if (el) el.style.transition = "none";
    },
    [],
  );

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging.current) return;
      const raw = dragStartWidth.current + (e.clientX - dragStartX.current);
      const clamped = Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, raw));
      currentWidth.current = clamped;

      // Apply directly to DOM — no React re-render
      // Subtract ICON_STRIP_WIDTH because the container is the content panel,
      // not the full sidebar (icon strip is a separate element).
      const el = containerRef.current;
      if (el) el.style.width = `${clamped - ICON_STRIP_WIDTH}px`;
    };

    const handleMouseUp = () => {
      if (!isDragging.current) return;
      isDragging.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";

      // Re-enable CSS transition
      const el = containerRef.current;
      if (el) el.style.transition = "";

      // Single setState to sync React + persist
      setSidebarWidth(currentWidth.current);
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, []);

  // Persist width when React state changes (mouseUp or programmatic)
  const prevWidthRef = useRef(sidebarWidth);
  useEffect(() => {
    if (sidebarWidth !== prevWidthRef.current) {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth));
      prevWidthRef.current = sidebarWidth;
    }
  }, [sidebarWidth]);

  return { sidebarWidth, containerRef, handleWidthMouseDown: handleMouseDown };
}

/** Hook for vertical list height resize via drag */
export function useListHeightResize() {
  const [listHeightVh, setListHeightVh] = useState(getSavedListHeight);
  const isDraggingHeight = useRef(false);
  const dragStartY = useRef(0);
  const dragStartHeightPx = useRef(0);

  const handleHeightMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      isDraggingHeight.current = true;
      dragStartY.current = e.clientY;
      dragStartHeightPx.current = listHeightVh * window.innerHeight;
      document.body.style.cursor = "row-resize";
      document.body.style.userSelect = "none";
    },
    [listHeightVh],
  );

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDraggingHeight.current) return;
      const rawPx = dragStartHeightPx.current + (e.clientY - dragStartY.current);
      const rawVh = rawPx / window.innerHeight;
      const clamped = Math.min(LIST_MAX_HEIGHT_VH, Math.max(LIST_MIN_HEIGHT_VH, rawVh));
      setListHeightVh(clamped);
    };

    const handleMouseUp = () => {
      if (!isDraggingHeight.current) return;
      isDraggingHeight.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, []);

  // Persist height when it changes (separate effect avoids stale capture)
  const prevHeightRef = useRef(listHeightVh);
  useEffect(() => {
    if (listHeightVh !== prevHeightRef.current) {
      localStorage.setItem(LIST_HEIGHT_KEY, String(listHeightVh));
      prevHeightRef.current = listHeightVh;
    }
  }, [listHeightVh]);

  return { listHeightVh, setListHeightVh, handleHeightMouseDown };
}
