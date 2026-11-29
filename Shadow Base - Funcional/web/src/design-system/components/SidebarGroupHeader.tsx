import { cn } from '@/lib/utils'
import { ChevronDown } from 'lucide-react'
import type { ReactNode, MouseEvent } from 'react'

interface SidebarGroupHeaderProps {
  /** Group label text */
  label: string
  /** Count shown on the right */
  count?: number
  /** Whether the group is collapsed */
  collapsed?: boolean
  /** Click handler — toggles collapsed state */
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void
  /** Optional icon before the label */
  icon?: ReactNode
  /** className override */
  className?: string
}

/**
 * Collapsible group header for sidebar lists (plans, pinned agents, sub-sections).
 *
 * Design contract:
 * - text-xs uppercase tracking-wider (matches SectionHeader "sm" size)
 * - ChevronDown rotates -90° when collapsed (duration-fast)
 * - Count badge on the right (text-muted-foreground/40)
 * - Full-width clickable, focus-visible ring
 * - No padding — caller sets padding via className
 *
 * Usage:
 * ```tsx
 * <SidebarGroupHeader
 *   label="Em andamento"
 *   count={activeCount}
 *   collapsed={isCollapsed}
 *   onClick={() => toggleGroup("active")}
 *   className="px-1 py-1"
 * />
 * ```
 */
export function SidebarGroupHeader({
  label,
  count,
  collapsed = false,
  onClick,
  icon,
  className,
}: Readonly<SidebarGroupHeaderProps>) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex items-center gap-1.5 w-full text-left group/gh',
        'rounded-md',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        'transition-colors duration-fast',
        className,
      )}
    >
      {/* Chevron */}
      <ChevronDown
        className={cn(
          'h-2.5 w-2.5 text-muted-foreground/50 shrink-0',
          'transition-transform duration-fast',
          collapsed && '-rotate-90',
        )}
      />

      {/* Icon */}
      {icon && (
        <span className="shrink-0 text-muted-foreground/40 flex items-center">
          {icon}
        </span>
      )}

      {/* Label */}
      <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground/60 truncate">
        {label}
      </span>

      {/* Count */}
      {count !== undefined && (
        <span className="text-xs text-muted-foreground/40 ml-auto shrink-0">
          {count}
        </span>
      )}
    </button>
  )
}
