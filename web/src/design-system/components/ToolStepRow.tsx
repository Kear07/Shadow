'use client'

import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'

interface ToolStepRowProps {
  statusIcon: ReactNode
  categoryIcon?: ReactNode
  label: string
  chips?: ReactNode
  duration?: string
  durationIcon?: ReactNode
  expanded?: boolean
  children?: ReactNode
  onToggle?: () => void
}

/**
 * Step row — flat, sem borda, sem fundo.
 * Header clicável. Conteúdo expandido indentado.
 * A separação entre steps vem do divide-y do ToolPanel.
 */
export function ToolStepRow({
  statusIcon,
  categoryIcon,
  label,
  chips,
  duration,
  durationIcon,
  expanded = false,
  children,
  onToggle,
}: Readonly<ToolStepRowProps>) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        className={cn(
          'flex items-center gap-1.5 w-full px-2 py-1 text-left',
          'text-xs transition-colors duration-75',
          'hover:text-foreground',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded',
          expanded ? 'text-foreground/90' : 'text-foreground/70',
        )}
      >
        <ChevronRight
          className={cn(
            'h-2.5 w-2.5 text-muted-foreground/40 shrink-0 transition-transform duration-100',
            expanded && 'rotate-90 text-muted-foreground/70',
          )}
        />
        <div className="shrink-0 flex items-center">{statusIcon}</div>
        {categoryIcon && <div className="shrink-0 flex items-center">{categoryIcon}</div>}
        <span className="font-medium truncate min-w-0 flex-1">
          {label}
        </span>
        {chips && <div className="shrink-0 flex items-center gap-0.5">{chips}</div>}
        {duration && (
          <span className="text-xs text-muted-foreground/40 flex items-center gap-0.5 shrink-0 tabular-nums">
            {durationIcon}
            {duration}
          </span>
        )}
      </button>

      {children && (
        <div className="collapsible-wrapper" data-open={expanded}>
          <div className="collapsible-inner">
            <div className="pl-6 pr-2 pb-2.5 pt-0.5 space-y-2">
              {children}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
