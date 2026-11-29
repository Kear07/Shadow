'use client'

/**
 * Popover System — compound component
 *
 * ## Patterns de uso
 *
 * ### 1. Compound simples (recomendado para menus)
 * ```tsx
 * <Popover placement="bottom-end">
 *   <PopoverTrigger asChild>
 *     <Button>Open</Button>
 *   </PopoverTrigger>
 *   <PopoverContent width="md">
 *     <PopoverItem label="Item 1" onClick={...} />
 *   </PopoverContent>
 * </Popover>
 * ```
 *
 * ### 2. Render prop (quando precisa de open/setOpen dentro do children)
 * ```tsx
 * <Popover placement="top-end">
 *   {({ open, setOpen }) => (
 *     <>
 *       <PopoverTrigger asChild>
 *         <button className={open ? "active" : ""}>Trigger</button>
 *       </PopoverTrigger>
 *       <PopoverContent>
 *         <PopoverItem label="Close" onClick={() => setOpen(false)} />
 *       </PopoverContent>
 *     </>
 *   )}
 * </Popover>
 * ```
 *
 * ### 3. Controlado
 * ```tsx
 * <Popover open={open} onOpenChange={setOpen}>
 *   ...
 * </Popover>
 * ```
 *
 * ## Posicionamento
 * O `PopoverContent` usa `createPortal` para escapar de `overflow:hidden`.
 * O posicionamento é calculado via `getBoundingClientRect` e se ajusta
 * automaticamente quando não há espaço suficiente no viewport.
 */

import {
  createContext,
  useContext,
  useRef,
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  forwardRef,
  cloneElement,
  isValidElement,
  type ReactNode,
  type CSSProperties,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import { Pressable } from './Pressable'

// ─── Types ────────────────────────────────────────────────────────────────────

export type PopoverPlacement =
  | 'top'
  | 'top-start'
  | 'top-end'
  | 'bottom'
  | 'bottom-start'
  | 'bottom-end'

export interface PopoverContextValue {
  open: boolean
  setOpen: (v: boolean) => void
  triggerRef: RefObject<HTMLElement | null>
  contentRef: RefObject<HTMLDivElement | null>
  placement: PopoverPlacement
  offset: number
}

// ─── Context ──────────────────────────────────────────────────────────────────

const PopoverContext = createContext<PopoverContextValue | null>(null)

function usePopoverCtx() {
  const ctx = useContext(PopoverContext)
  if (!ctx) throw new Error('Popover compound must be used inside <Popover>')
  return ctx
}

/** Hook to access popover state from inside any child */
export function usePopover() {
  return usePopoverCtx()
}

// ─── Root ─────────────────────────────────────────────────────────────────────

type PopoverChildren =
  | ReactNode
  | ((ctx: { open: boolean; setOpen: (v: boolean) => void }) => ReactNode)

interface PopoverRootProps {
  children: PopoverChildren
  /** Controlled open state */
  open?: boolean
  /** Uncontrolled initial open. Default: false */
  defaultOpen?: boolean
  /** Open change callback */
  onOpenChange?: (open: boolean) => void
  /** Preferred placement — flips automatically near viewport edges. Default: bottom-end */
  placement?: PopoverPlacement
  /** Gap between trigger and content in px. Default: 6 */
  offset?: number
}

export function Popover({
  children,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  placement = 'bottom-end',
  offset = 6,
}: Readonly<PopoverRootProps>) {
  const [uncontrolled, setUncontrolled] = useState(defaultOpen)
  const isControlled = controlledOpen !== undefined
  const open = isControlled ? controlledOpen : uncontrolled

  const triggerRef = useRef<HTMLElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)

  const setOpen = useCallback(
    (v: boolean) => {
      if (!isControlled) setUncontrolled(v)
      onOpenChange?.(v)
    },
    [isControlled, onOpenChange],
  )

  const ctxValue: PopoverContextValue = {
    open,
    setOpen,
    triggerRef,
    contentRef,
    placement,
    offset,
  }

  return (
    <PopoverContext.Provider value={ctxValue}>
      {typeof children === 'function'
        ? children({ open, setOpen })
        : children}
    </PopoverContext.Provider>
  )
}

// ─── Trigger ──────────────────────────────────────────────────────────────────

interface PopoverTriggerProps {
  children: ReactNode
  /** Merge props into the child element instead of wrapping. Default: false */
  asChild?: boolean
  className?: string
}

export function PopoverTrigger({ children, asChild = false, className }: Readonly<PopoverTriggerProps>) {
  const { open, setOpen, triggerRef } = usePopoverCtx()

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      setOpen(!open)
    },
    [open, setOpen],
  )

  const extraProps = {
    ref: triggerRef,
    onClick: handleClick,
    'aria-expanded': open,
    'aria-haspopup': true as const,
  }

  if (asChild && isValidElement(children)) {
    // Merge with child's own onClick
    const childClick = (children.props as Record<string, unknown>).onClick
    return cloneElement(children as React.ReactElement<Record<string, unknown>>, {
      ...extraProps,
      onClick: (e: React.MouseEvent) => {
        handleClick(e)
        if (typeof childClick === 'function') childClick(e)
      },
    })
  }

  return (
    <Pressable
      ref={triggerRef as RefObject<HTMLDivElement>}
      className={cn('inline-flex', className)}
      onClick={handleClick}
      aria-expanded={open}
      aria-haspopup={true}
    >
      {children}
    </Pressable>
  )
}

// ─── Content ──────────────────────────────────────────────────────────────────

interface PopoverContentProps {
  children: ReactNode
  /** Panel width preset. Default: md (288px) */
  width?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'full'
  /** Max scroll height. Omit or pass empty string for no limit. Default: none */
  maxHeight?: string
  /** Sticky header slot */
  header?: ReactNode
  /** Sticky footer slot */
  footer?: ReactNode
  /** Override placement from root */
  placement?: PopoverPlacement
  className?: string
}

const widthMap: Record<string, string> = {
  xs:   'w-44',
  sm:   'w-56',
  md:   'w-72',
  lg:   'w-80',
  xl:   'w-96',
  full: 'w-full',
}

export function PopoverContent({
  children,
  width = 'md',
  maxHeight,
  header,
  footer,
  placement: placementProp,
  className,
}: PopoverContentProps) {
  const { open, setOpen, triggerRef, contentRef, placement: ctxPlacement, offset } = usePopoverCtx()
  const placement = placementProp ?? ctxPlacement

  const [style, setStyle] = useState<CSSProperties>({})
  const [openFrom, setOpenFrom] = useState<'top' | 'bottom'>('bottom')
  const [mounted, setMounted] = useState(false)

  useEffect(() => setMounted(true), [])

  // ── Position calculation ───────────────────────────────────────────────────

  const calculatePosition = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return

    const tr = trigger.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const content = contentRef.current
    const panelW = content?.offsetWidth ?? 288
    const panelH = content?.offsetHeight ?? 320
    const gap = offset
    const margin = 8

    // ── Vertical placement + auto-flip ──
    const prefersTop = placement.startsWith('top')
    const spaceBelow = vh - tr.bottom - gap - margin
    const spaceAbove = tr.top - gap - margin

    let openUp: boolean
    if (prefersTop) {
      // Prefers top, flip down only if no space above and more space below
      openUp = spaceAbove >= panelH || spaceAbove >= spaceBelow
    } else {
      // Prefers bottom, flip up only if no space below and more space above
      openUp = spaceBelow < panelH && spaceAbove > spaceBelow
    }

    const topValue = openUp
      ? tr.top + window.scrollY - panelH - gap
      : tr.bottom + window.scrollY + gap

    setOpenFrom(openUp ? 'bottom' : 'top')

    // ── Horizontal placement ──
    const endsEnd = placement.endsWith('-end')
    const endsStart = placement.endsWith('-start')

    let left: number
    if (endsEnd) {
      left = tr.right - panelW
    } else if (endsStart) {
      left = tr.left
    } else {
      left = tr.left + tr.width / 2 - panelW / 2
    }

    // Clamp to viewport with margin
    left = Math.max(margin, Math.min(left, vw - panelW - margin))

    setStyle({ position: 'fixed', top: topValue, left, zIndex: 60 })
  }, [triggerRef, contentRef, placement, offset])

  // Recalculate when open, when content resizes, or when window resizes/scrolls
  useLayoutEffect(() => {
    if (!open) return
    calculatePosition()

    const panel = contentRef.current
    let ro: ResizeObserver | null = null
    if (panel) {
      ro = new ResizeObserver(calculatePosition)
      ro.observe(panel)
    }

    window.addEventListener('resize', calculatePosition, { passive: true })
    window.addEventListener('scroll', calculatePosition, { passive: true, capture: true })

    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', calculatePosition)
      window.removeEventListener('scroll', calculatePosition, true)
    }
  }, [open, calculatePosition, contentRef])

  // ── Escape to close ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
        // Return focus to trigger for keyboard accessibility
        ;(triggerRef.current)?.focus()
      }
    }
    document.addEventListener('keydown', handler, true)
    return () => document.removeEventListener('keydown', handler, true)
  }, [open, setOpen, triggerRef])

  // ── Click outside ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      const target = e.target as Node
      if (contentRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open, setOpen, triggerRef, contentRef])

  if (!open || !mounted) return null

  const animClass = openFrom === 'top'
    ? 'animate-in fade-in slide-in-from-top-2'
    : 'animate-in fade-in slide-in-from-bottom-2'

  const panel = (
    <div
      ref={contentRef}
      style={style}
      role="dialog"
      aria-modal="false"
      className={cn(
        // Surface — subtle glass
        'bg-popover/95 backdrop-blur-sm',
        // Shape + elevation
        'rounded-xl overflow-hidden ds-glass',
        // Layout
        'flex flex-col',
        widthMap[width],
        // Entry animation
        'duration-150',
        animClass,
        className,
      )}
    >
      {header && (
        <div className="shrink-0 border-b border-border/30 px-2 py-1.5">
          {header}
        </div>
      )}
      <div
        className={cn(
          'overscroll-contain py-1',
          maxHeight && 'overflow-y-auto scrollbar-thin scrollbar-track-transparent scrollbar-thumb-border/30',
          maxHeight,
        )}
      >
        {children}
      </div>
      {footer && (
        <div className="shrink-0 border-t border-border/30 px-3 py-2">
          {footer}
        </div>
      )}
    </div>
  )

  return createPortal(panel, document.body)
}
