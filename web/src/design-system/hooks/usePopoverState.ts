import { useState, useCallback, useEffect, useRef, type RefObject } from 'react'
import { useClickOutside } from './useClickOutside'

interface UsePopoverStateOptions {
  /** Start open? Default: false */
  defaultOpen?: boolean
  /** Callback when open state changes */
  onOpenChange?: (open: boolean) => void
  /** Close on Escape key? Default: true */
  closeOnEscape?: boolean
  /** Close on click outside? Default: true */
  closeOnClickOutside?: boolean
}

interface PopoverStateResult {
  open: boolean
  setOpen: (open: boolean) => void
  toggle: () => void
  /** Ref for the trigger element */
  triggerRef: RefObject<HTMLElement | null>
  /** Ref for the panel element */
  panelRef: RefObject<HTMLDivElement | null>
  /** Spread on the trigger element for accessibility */
  triggerProps: {
    ref: RefObject<HTMLElement | null>
    onClick: () => void
    'aria-expanded': boolean
    'aria-haspopup': true
  }
}

/**
 * usePopoverState — manages open/close, escape, click-outside for popovers.
 *
 * Centralizes behavior that was previously reimplemented in every popover consumer.
 *
 * @example
 * ```tsx
 * const { open, toggle, triggerRef, panelRef, triggerProps } = usePopoverState()
 *
 * <button {...triggerProps}>Open</button>
 * {open && (
 *   <div ref={panelRef}>
 *     <PopoverPanel>...</PopoverPanel>
 *   </div>
 * )}
 * ```
 */
export function usePopoverState({
  defaultOpen = false,
  onOpenChange,
  closeOnEscape = true,
  closeOnClickOutside = true,
}: UsePopoverStateOptions = {}): PopoverStateResult {
  const [open, setOpenRaw] = useState(defaultOpen)
  const triggerRef = useRef<HTMLElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const setOpen = useCallback(
    (next: boolean) => {
      setOpenRaw(next)
      onOpenChange?.(next)
    },
    [onOpenChange],
  )

  const toggle = useCallback(() => setOpen(!open), [open, setOpen])
  const close = useCallback(() => setOpen(false), [setOpen])

  // Escape key
  useEffect(() => {
    if (!open || !closeOnEscape) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
        // Return focus to trigger
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('keydown', handler, true)
    return () => document.removeEventListener('keydown', handler, true)
  }, [open, closeOnEscape, close])

  // Click outside
  useClickOutside(panelRef, close, open && closeOnClickOutside)

  const triggerProps = {
    ref: triggerRef,
    onClick: toggle,
    'aria-expanded': open,
    'aria-haspopup': true as const,
  }

  return { open, setOpen, toggle, triggerRef, panelRef, triggerProps }
}
