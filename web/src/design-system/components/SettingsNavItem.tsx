import { cn } from '@/lib/utils'
import type { LucideIcon } from 'lucide-react'

interface SettingsNavItemProps {
  /** Display label */
  label: string
  /** Lucide icon component */
  icon: LucideIcon
  /** Active/selected state */
  active?: boolean
  /** Click handler */
  onClick?: () => void
  /** data-testid for e2e */
  'data-testid'?: string
}

/**
 * Navigation item for the Settings sidebar.
 *
 * Design contract:
 * - Height:     h-7  (28px)
 * - Radius:     rounded-lg
 * - Active:     bg-primary/10 text-primary font-medium
 * - Idle:       text-muted-foreground hover:text-foreground hover:bg-muted/30
 * - Transition: transition-colors duration-100
 * - Font:       text-xs (11px)
 * - Icon:       h-3.5 w-3.5
 */
export function SettingsNavItem({
  label,
  icon: Icon,
  active = false,
  onClick,
  'data-testid': dataTestId,
}: Readonly<SettingsNavItemProps>) {
  return (
    <button
      type="button"
      data-testid={dataTestId}
      onClick={onClick}
      title={label}
      className={cn(
        'flex items-center gap-1.5 w-full px-2 h-7 rounded-lg',
        'transition-colors duration-100 text-xs',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        active
          ? 'bg-primary/10 text-primary font-medium'
          : 'text-muted-foreground hover:text-foreground hover:bg-muted/30',
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  )
}
