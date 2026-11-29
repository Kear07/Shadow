'use client'

import { cn } from '@/lib/utils'
import { forwardRef, type ReactNode } from 'react'

interface IconStripProps {
  /** Top section — navigation items */
  children: ReactNode
  /** Bottom section — collapse/settings/avatar */
  footer?: ReactNode
  className?: string
}

/**
 * Vertical icon navigation strip — the L1 sidebar rail.
 *
 * DS contract:
 * - Fixed width: w-12 (48px, matches ICON_STRIP_WIDTH constant)
 * - Full height, border-r, bg-background
 * - Top icons flex-col with gap-1.5
 * - Footer mt-auto (sticks to bottom)
 * - Padding: py-2.5, centered items
 *
 * Usage:
 * ```tsx
 * <IconStrip
 *   footer={<>
 *     <NavIconButton ...><PanelLeft /></NavIconButton>
 *     <NavIconButton ...><Settings /></NavIconButton>
 *     <UserAvatarButton />
 *   </>}
 * >
 *   <NavIconButton active ...><Bot /></NavIconButton>
 *   <NavIconButton ...><MessageSquare /></NavIconButton>
 * </IconStrip>
 * ```
 */
export const IconStrip = forwardRef<HTMLElement, IconStripProps>(
  ({ children, footer, className }, ref) => {
    return (
      <nav
        ref={ref}
        className={cn(
          'w-12 h-full shrink-0 z-30',
          'border-r border-border',
          'bg-background',
          'flex flex-col items-center py-2.5',
          className,
        )}
      >
        {/* ─── Top: nav icons ─── */}
        <div className="flex flex-col gap-1.5 w-full items-center">
          {children}
        </div>

        {/* ─── Bottom: actions + avatar ─── */}
        {footer && (
          <div className="mt-auto flex flex-col gap-1.5 items-center w-full">
            {footer}
          </div>
        )}
      </nav>
    )
  },
)

IconStrip.displayName = 'IconStrip'
