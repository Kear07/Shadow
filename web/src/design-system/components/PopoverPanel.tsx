import { forwardRef } from 'react'
import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

/* ── Types ──────────────────────────────────────────────────────────── */

export interface PopoverPanelProps {
  /** Content items */
  children: ReactNode

  /** Predefined width. Default: 'md' */
  width?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'full'

  /** Max-height of the scrollable content area. Omit for no limit. */
  maxHeight?: string

  /** Optional sticky header (search, title, tabs) */
  header?: ReactNode

  /** Optional sticky footer (hints, actions) */
  footer?: ReactNode

  /**
   * Animation origin — controls slide direction.
   * - 'top': panel opens downward (slides in from top)
   * - 'bottom': panel opens upward (slides in from bottom)
   * Default: 'top'
   */
  openFrom?: 'top' | 'bottom'

  /**
   * Animation state — for enter/exit transitions.
   * - 'enter': apply enter animation
   * - 'exit': apply exit animation
   * - null/undefined: use default enter animation
   */
  animating?: 'enter' | 'exit' | null

  className?: string
}

/* ── Width map ───────────────────────────────────────────────────────── */

const widthStyles: Record<string, string> = {
  xs:   'w-44',   // 176px — context menus
  sm:   'w-56',   // 224px — small dropdowns
  md:   'w-72',   // 288px — standard selectors
  lg:   'w-80',   // 320px — rich selectors (skills, MCP)
  xl:   'w-96',   // 384px — wide panels
  full: 'w-full',
}

/* ── Animation map ───────────────────────────────────────────────────── */

const animationStyles: Record<string, string> = {
  top:    'animate-in fade-in slide-in-from-top-2',
  bottom: 'animate-in fade-in slide-in-from-bottom-2',
}

/* ── Component ───────────────────────────────────────────────────────── */

/**
 * Standardized floating panel for dropdowns, selectors, context menus.
 *
 * Design:
 * - Glass surface: backdrop-blur + subtle bg opacity
 * - shadow-glass for depth without harsh borders
 * - Directional entry animation (top → slides down, bottom → slides up)
 * - forwardRef support for external ref/click-outside hooks
 *
 * Positioning is the **consumer's responsibility** — wrap with a positioned div:
 * ```tsx
 * <div className="absolute top-full mt-1.5 right-0">
 *   <PopoverPanel openFrom="top" width="md">
 *     ...
 *   </PopoverPanel>
 * </div>
 * ```
 *
 * With usePopoverPosition:
 * ```tsx
 * const { triggerRef, panelRef, opensUp, recalculate } = usePopoverPosition()
 * <div ref={panelRef} className={cn("absolute", opensUp ? "bottom-full mb-1.5" : "top-full mt-1.5")}>
 *   <PopoverPanel openFrom={opensUp ? "bottom" : "top"}>...</PopoverPanel>
 * </div>
 * ```
 */
export const PopoverPanel = forwardRef<HTMLDivElement, PopoverPanelProps>(
  function PopoverPanel(
    {
      children,
      width = 'md',
      maxHeight,
      header,
      footer,
      openFrom = 'top',
      animating,
      className,
    },
    ref,
  ) {
    return (
      <div
        ref={ref}
        className={cn(
          // Surface
          'bg-popover/95 ds-popover',
          // Shape
          'rounded-lg overflow-hidden',
          // Stacking
          'z-30',
          // Layout
          'flex flex-col',
          // Width
          widthStyles[width],
          // Entry/exit animation
          (() => {
            if (animating === 'exit') return 'animate-popover-out';
            if (animating === 'enter') return 'animate-popover-in';
            return cn('duration-150', animationStyles[openFrom]);
          })(),
          className,
        )}
      >
        {/* Sticky header */}
        {header && (
          <div className="shrink-0 border-b border-border/40 px-2 py-1.5">
            {header}
          </div>
        )}

        {/* Scrollable content */}
        <div
          className={cn(
            'overscroll-contain py-1',
            maxHeight && 'overflow-y-auto scrollbar-thin scrollbar-track-transparent scrollbar-thumb-border/40',
            maxHeight,
          )}
        >
          {children}
        </div>

        {/* Sticky footer */}
        {footer && (
          <div className="shrink-0 border-t border-border/40 px-3 py-2">
            {footer}
          </div>
        )}
      </div>
    )
  },
)

PopoverPanel.displayName = 'PopoverPanel'
