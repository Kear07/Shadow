/**
 * useDropdownPosition — Calculates fixed position for portal dropdowns with auto-flip.
 *
 * When the dropdown would overflow the viewport bottom, it flips to open above
 * the trigger. Same logic for horizontal overflow (flips left).
 *
 * Designed for createPortal + position:fixed dropdowns (not CSS-relative popovers).
 *
 * @example
 * ```tsx
 * const { style, recalculate } = useDropdownPosition(triggerRef, { placement: 'bottom-start' });
 *
 * <button ref={triggerRef} onClick={() => { setOpen(true); recalculate(); }}>
 * {open && createPortal(
 *   <div className="fixed z-50" style={style}>...</div>,
 *   document.body
 * )}
 * ```
 */

import { useState, useCallback, useLayoutEffect, type RefObject, type CSSProperties } from 'react';

interface DropdownPositionOptions {
  /** Preferred placement. Default: 'bottom-start' */
  placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end';
  /** Gap between trigger and dropdown in px. Default: 4 */
  gap?: number;
  /** Min viewport margin before flipping (px). Default: 8 */
  margin?: number;
  /** Estimated dropdown height for pre-flip (px). Default: 320 */
  estimatedHeight?: number;
  /** Estimated dropdown width (px). Default: 240 */
  estimatedWidth?: number;
  /** Whether dropdown is open (controls ResizeObserver). Default: true */
  open?: boolean;
}

interface DropdownPositionResult {
  /** CSS properties to apply to the dropdown (top/left/bottom) */
  style: CSSProperties;
  /** Recalculate position — call when opening */
  recalculate: () => void;
}

export function useDropdownPosition(
  triggerRef: RefObject<HTMLElement | null>,
  panelRef: RefObject<HTMLElement | null>,
  options: DropdownPositionOptions = {},
): DropdownPositionResult {
  const {
    placement = 'bottom-start',
    gap = 4,
    margin = 8,
    estimatedHeight = 320,
    estimatedWidth = 240,
    open = true,
  } = options;

  const [style, setStyle] = useState<CSSProperties>({});

  const recalculate = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const panelH = panelRef.current?.offsetHeight ?? estimatedHeight;
    const panelW = panelRef.current?.offsetWidth ?? estimatedWidth;

    // Vertical: prefer below, flip to above if not enough space
    const spaceBelow = vh - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const prefersUp = placement.startsWith('top');
    const openUp = prefersUp
      ? spaceAbove >= panelH || spaceAbove > spaceBelow
      : spaceBelow < panelH && spaceAbove > spaceBelow;

    // Horizontal: align to trigger edge, flip if overflow
    const prefersEnd = placement.endsWith('end');
    let left: number;
    if (prefersEnd) {
      // Align right edge of dropdown to right edge of trigger
      left = rect.right - panelW;
      if (left < margin) left = rect.left; // flip to start
    } else {
      left = rect.left;
      if (left + panelW + margin > vw) left = rect.right - panelW; // flip to end
    }
    // Clamp to viewport
    left = Math.max(margin, Math.min(left, vw - panelW - margin));

    const newStyle: CSSProperties = { left };

    if (openUp) {
      newStyle.bottom = vh - rect.top + gap;
    } else {
      newStyle.top = rect.bottom + gap;
    }

    setStyle(newStyle);
  }, [triggerRef, panelRef, placement, gap, margin, estimatedHeight, estimatedWidth]);

  // Recalculate on panel mount/resize
  useLayoutEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    recalculate();
    if (!panel) return;
    const ro = new ResizeObserver(() => recalculate());
    ro.observe(panel);
    return () => ro.disconnect();
  }, [open, recalculate, panelRef]);

  return { style, recalculate };
}
