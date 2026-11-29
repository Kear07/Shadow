import { useRef, useState, useCallback, useLayoutEffect } from 'react'

export type PopoverPlacement =
  | 'bottom'
  | 'top'
  | 'bottom-start'
  | 'bottom-end'
  | 'top-start'
  | 'top-end'

interface PopoverPositionOptions {
  /** Preferred placement. Will flip if not enough space. Default: 'bottom-end' */
  placement?: PopoverPlacement
  /** Gap between trigger and panel in px. Default: 6 */
  gap?: number
  /** Min viewport margin (px) before flipping. Default: 8 */
  margin?: number
  /** Estimated panel height for pre-flip detection. Default: 320 */
  estimatedHeight?: number
}

interface PopoverPositionResult {
  /** Ref to attach to the trigger element */
  triggerRef: React.RefObject<HTMLElement | null>
  /** Ref to attach to the panel element */
  panelRef: React.RefObject<HTMLDivElement | null>
  /** Whether the panel opens upward */
  opensUp: boolean
  /** Whether the panel opens to the left */
  opensLeft: boolean
  /** Recalculate — call on open */
  recalculate: () => void
}

/**
 * Hook for intelligent popover positioning with viewport boundary detection.
 *
 * Returns booleans (`opensUp`, `opensLeft`) that the consumer uses to set
 * CSS position classes on the panel wrapper. Automatically flips when the
 * panel would overflow the viewport.
 *
 * @example
 * ```tsx
 * const { triggerRef, panelRef, opensUp, recalculate } = usePopoverPosition({
 *   placement: 'bottom-end',
 *   gap: 8,
 * })
 *
 * <div ref={triggerRef} onClick={() => { setOpen(true); recalculate(); }}>
 *   Trigger
 * </div>
 * {open && (
 *   <div ref={panelRef} className={opensUp ? 'bottom-full mb-2' : 'top-full mt-2'}>
 *     <PopoverPanel>...</PopoverPanel>
 *   </div>
 * )}
 * ```
 */
export function usePopoverPosition({
  placement = 'bottom-end',
  gap = 6,
  margin = 8,
  estimatedHeight = 320,
}: PopoverPositionOptions = {}): PopoverPositionResult {
  const triggerRef = useRef<HTMLElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const [opensUp, setOpensUp] = useState(placement.startsWith('top'))
  const [opensLeft, setOpensLeft] = useState(
    placement.endsWith('end')
  )

  const recalculate = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return

    const rect = trigger.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight

    // Account for gap in available space calculation
    const spaceBelow = vh - rect.bottom - margin - gap
    const spaceAbove = rect.top - margin - gap
    const panelH = panelRef.current?.offsetHeight ?? estimatedHeight

    const prefersUp = placement.startsWith('top')
    const flipToUp = !prefersUp && spaceBelow < panelH && spaceAbove > spaceBelow
    const flipToDown = prefersUp && spaceAbove < panelH && spaceBelow > spaceAbove
    const shouldOpenUp = prefersUp ? !flipToDown : flipToUp

    const panelW = panelRef.current?.offsetWidth ?? 240
    const prefersEnd = placement.endsWith('end')
    const wouldOverflowRight = !prefersEnd && rect.left + panelW + margin > vw
    const wouldOverflowLeft = prefersEnd && rect.right - panelW - margin < 0
    const shouldOpenLeft = prefersEnd ? !wouldOverflowLeft : wouldOverflowRight

    setOpensUp(shouldOpenUp)
    setOpensLeft(shouldOpenLeft)
  }, [placement, gap, margin, estimatedHeight])

  // Observe panel size changes and recalculate.
  // Deps array includes `recalculate` so we don't re-subscribe every render.
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const ro = new ResizeObserver(() => recalculate())
    ro.observe(panel)
    recalculate()
    return () => ro.disconnect()
  }, [recalculate])

  return { triggerRef, panelRef, opensUp, opensLeft, recalculate }
}
