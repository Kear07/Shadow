import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

/* ── Types ──────────────────────────────────────────────────────── */

export type ActivityEventKind = 'installed' | 'updated' | 'available' | 'removed'

export interface ActivityEvent {
  id: string
  kind: ActivityEventKind
  icon: ReactNode
  title: string
  description?: string
  timestamp?: string
  badge?: ReactNode
}

export interface ActivityFeedProps {
  events: ActivityEvent[]
  /** Max events to show before "ver mais" */
  limit?: number
  /** Empty state message */
  emptyMessage?: string
  className?: string
}

/* ── Style map ──────────────────────────────────────────────────── */

const kindIndicator: Record<ActivityEventKind, string> = {
  installed: 'bg-success',
  updated: 'bg-primary',
  available: 'bg-info',
  removed: 'bg-destructive',
}

/* ── Component ──────────────────────────────────────────────────── */

/**
 * ActivityFeed — compact timeline for activity events.
 *
 * Each event renders as a row with:
 * - Colored dot indicator (by kind)
 * - Icon
 * - Title + description
 * - Timestamp (relative)
 * - Optional badge
 *
 * DS-compliant: uses tokens, no custom colors.
 */
export function ActivityFeed({
  events,
  limit = 8,
  emptyMessage = "Nenhuma atividade recente",
  className,
}: Readonly<ActivityFeedProps>) {
  const visible = events.slice(0, limit)

  if (visible.length === 0) {
    return (
      <p className={cn("text-xs text-muted-foreground/50 py-4 text-center", className)}>
        {emptyMessage}
      </p>
    )
  }

  return (
    <div className={cn("space-y-0.5", className)}>
      {visible.map((event, idx) => (
        <div
          key={event.id}
          className={cn(
            "flex items-center gap-2.5 px-3 py-2 rounded-md",
            "transition-colors duration-fast",
            "hover:bg-muted/30",
            "animate-card-enter",
          )}
          style={idx > 0 ? { animationDelay: `${idx * 30}ms` } : undefined}
        >
          {/* Timeline dot */}
          <div className="flex flex-col items-center shrink-0">
            <span className={cn("h-1.5 w-1.5 rounded-full", kindIndicator[event.kind])} />
          </div>

          {/* Icon */}
          <div className="h-6 w-6 rounded-md bg-muted/50 flex items-center justify-center shrink-0">
            {event.icon}
          </div>

          {/* Content */}
          <div className="flex-1 min-w-0">
            <span className="text-xs font-medium text-foreground truncate block">
              {event.title}
            </span>
            {event.description && (
              <span className="text-[10px] text-muted-foreground truncate block">
                {event.description}
              </span>
            )}
          </div>

          {/* Badge */}
          {event.badge && <div className="shrink-0">{event.badge}</div>}

          {/* Timestamp */}
          {event.timestamp && (
            <span className="text-[10px] text-muted-foreground/40 shrink-0 tabular-nums">
              {event.timestamp}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}
