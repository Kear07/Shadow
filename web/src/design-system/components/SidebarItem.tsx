import type { ReactNode, KeyboardEvent, MouseEvent } from 'react'
import { cn } from '@/lib/utils'

/* ── Types ──────────────────────────────────────────────────────── */

export interface SidebarItemProps {
  /** Whether this item is currently active/selected */
  active?: boolean
  /** Icon slot (left side) */
  icon?: ReactNode
  /** Primary label */
  label: ReactNode
  /** Secondary label (below or beside the primary) */
  sublabel?: ReactNode
  /** Trailing slot (right side — badges, counters, action buttons) */
  trailing?: ReactNode
  /** Click handler */
  onClick?: (e: MouseEvent<HTMLDivElement>) => void
  /** Double-click handler */
  onDoubleClick?: (e: MouseEvent<HTMLDivElement>) => void
  /** Context menu handler */
  onContextMenu?: (e: MouseEvent<HTMLDivElement>) => void
  /** Mouse enter handler — used for hover-triggered popovers */
  onMouseEnter?: (e: MouseEvent<HTMLDivElement>) => void
  /** Mouse leave handler — used for hover-triggered popovers */
  onMouseLeave?: (e: MouseEvent<HTMLDivElement>) => void
  /** Additional class names */
  className?: string
  /** Data attributes or other props */
  children?: never
  /** Size variant */
  size?: 'default' | 'compact'
  /** Disabled state */
  disabled?: boolean
  /** HTML role override (defaults to "button") */
  role?: string
  /** Accessible label */
  'aria-label'?: string
  /** data-testid */
  'data-testid'?: string
}

/* ── Sizes ──────────────────────────────────────────────────────── */

const sizeStyles: Record<string, string> = {
  default: 'px-2 py-1.5 gap-2.5',
  compact: 'px-2 py-1 gap-2',
}

/* ── Component ──────────────────────────────────────────────────── */

/**
 * Unified sidebar item for sessions, agents, plans, and similar list items.
 *
 * Visual contract — aligned with AgentsTabContentV2 agent row:
 * - Padding:     px-2 py-1.5 (default) | px-2 py-1 (compact)
 * - Radius:      rounded-xl (radius-xl = 16px — sidebar items hierarchy)
 * - Gap:         2.5 (default) / 2 (compact)
 * - Hover:       bg-muted/60
 * - Active:      bg-primary/10  (sem ring — fundo um pouco mais escuro)
 * - Transition:  background-color + box-shadow, duration-slower, ease-smooth
 *                (matches agent card — slower = more deliberate, not snappy)
 * - Focus:       focus-visible:ring-1 ring-ring
 * - Label text:  text-sm font-medium (14px) — sidebar primary scale
 * - Sublabel:    text-xs (12px), text-muted-foreground/60
 */
export function SidebarItem({
  active = false,
  icon,
  label,
  sublabel,
  trailing,
  onClick,
  onDoubleClick,
  onContextMenu,
  onMouseEnter,
  onMouseLeave,
  className,
  size = 'default',
  disabled = false,
  role = 'button',
  'aria-label': ariaLabel,
  'data-testid': dataTestId,
}: Readonly<SidebarItemProps>) {
  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onClick?.(e as unknown as MouseEvent<HTMLDivElement>)
    }
  }

  return (
    <div
      role={role}
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-selected={active}
      data-testid={dataTestId}
      onClick={disabled ? undefined : onClick}
      onDoubleClick={disabled ? undefined : onDoubleClick}
      onContextMenu={disabled ? undefined : onContextMenu}
      onMouseEnter={disabled ? undefined : onMouseEnter}
      onMouseLeave={disabled ? undefined : onMouseLeave}
      onKeyDown={handleKeyDown}
      className={cn(
        'flex items-center rounded-xl cursor-pointer select-none w-full',
        'transition-[background-color,box-shadow] duration-fast ease-default',
        // Focus
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        // Size
        sizeStyles[size],
        // State
        active
          ? 'bg-primary/10'
          : 'hover:bg-muted/60',
        disabled && 'pointer-events-none opacity-50',
        className,
      )}
    >
      {/* Icon slot */}
      {icon && (
        <div className="shrink-0 flex items-center justify-center">
          {icon}
        </div>
      )}

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="truncate text-sm font-medium leading-snug text-foreground">
          {label}
        </div>
        {sublabel && (
          <div className="truncate text-xs leading-snug text-muted-foreground/60 mt-px">
            {sublabel}
          </div>
        )}
      </div>

      {/* Trailing slot */}
      {trailing && (
        <div className="shrink-0 flex items-center gap-1.5 ml-auto pl-1">
          {trailing}
        </div>
      )}
    </div>
  )
}
