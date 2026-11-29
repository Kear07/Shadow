'use client'

import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

interface SidebarFooterProps {
  children: ReactNode
  className?: string
  'data-testid'?: string
}

/**
 * Footer da sidebar — DS component.
 *
 * Visual contract:
 * - border-t border-border, px-3 py-1.5
 * - text-xs text-muted-foreground
 * - shrink-0 (não comprime com scroll)
 */
export function SidebarFooter({
  children,
  className,
  'data-testid': testId,
}: Readonly<SidebarFooterProps>) {
  return (
    <div
      data-testid={testId}
      className={cn(
        'px-3 py-1.5 border-t border-border text-xs text-muted-foreground shrink-0',
        className,
      )}
    >
      {children}
    </div>
  )
}
