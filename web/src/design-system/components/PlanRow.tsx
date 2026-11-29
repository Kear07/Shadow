'use client'

import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'
import { Pressable } from './Pressable'

interface PlanRowProps {
  /** Status dot className (e.g. "bg-success", "bg-warning") */
  statusDot: string
  /** Plan title */
  title: string
  /** Tags to display (max 2 recommended) */
  tags?: string[]
  /** Date string (formatted by caller) */
  date?: string
  /** Selected state */
  selected?: boolean
  /** Newly created — pulse ring */
  isNew?: boolean
  /** Click handler */
  onClick?: () => void
  /** Trailing slot (delete button, etc) */
  trailing?: ReactNode
  'data-testid'?: string
}

/**
 * Row de plano na sidebar — DS component.
 *
 * Visual contract (aligned with SidebarItem/AgentCard):
 * - px-2 py-1.5 rounded-lg
 * - Status dot (1.5px = 6px) à esquerda
 * - Title text-xs, tags text-xs, date text-xs
 * - Selected: bg-primary/10 + border-primary/20
 * - Hover: bg-muted/50
 * - Duration: 150ms
 */
export function PlanRow({
  statusDot,
  title,
  tags,
  date,
  selected = false,
  isNew = false,
  onClick,
  trailing,
  'data-testid': testId,
}: Readonly<PlanRowProps>) {
  return (
    <Pressable
      data-testid={testId}
      onClick={onClick}
      className={cn(
        'group flex items-start gap-2 px-2 py-1.5 rounded-lg',
        'transition-[background-color,border-color,box-shadow] duration-150',
        selected
          ? 'bg-primary/10 border border-primary/20 shadow-sm shadow-primary/5'
          : 'border border-transparent hover:bg-muted/50',
        isNew && 'ring-1 ring-accent ring-offset-1 ring-offset-background animate-pulse',
      )}
    >
      {/* Status dot */}
      <div className="h-4 flex items-center shrink-0">
        <span className={cn('h-1.5 w-1.5 rounded-full', statusDot)} aria-hidden="true" />
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <p
          className={cn(
            'text-sm leading-tight truncate',
            selected ? 'text-foreground font-medium' : 'text-muted-foreground',
          )}
        >
          {title}
        </p>
        {(tags?.length || date) && (
          <div className="flex items-center gap-1.5 mt-0.5">
            {tags?.slice(0, 2).map((tag) => (
              <span key={tag} className="text-xs text-muted-foreground/50 truncate">
                {tag}
              </span>
            ))}
            {date && (
              <span className="text-xs text-muted-foreground/40 ml-auto shrink-0">
                {date}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Trailing */}
      {trailing && (
        <div className="shrink-0 flex items-center">{trailing}</div>
      )}
    </Pressable>
  )
}
