import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

/** Resolve item background/text color */
function popoverItemColor(isDestructive: boolean, selected: boolean, focused: boolean): string {
  if (isDestructive) return 'text-destructive hover:bg-destructive/10'
  if (selected) return 'bg-primary/10 text-foreground'
  if (focused) return 'bg-muted/60 text-foreground'
  return 'text-foreground hover:bg-muted/50'
}

/** Resolve icon container color */
function popoverIconColor(isDestructive: boolean, selected: boolean): string {
  if (isDestructive) return 'text-destructive'
  if (selected) return 'bg-primary/15 text-primary'
  return 'text-muted-foreground'
}

interface PopoverItemProps {
  /** Left icon slot */
  icon?: ReactNode
  /** Primary label */
  label: string
  /** Secondary description */
  description?: string
  /** Right slot (badge, kbd, checkbox) */
  trailing?: ReactNode
  /** Selected state (checkmark visual) */
  selected?: boolean
  /** Keyboard focus highlight */
  focused?: boolean
  /** Click handler */
  onClick?: () => void
  /** Visual variant */
  variant?: 'default' | 'destructive'
  /** Compact mode (smaller padding/text) */
  compact?: boolean
  /** Disabled state */
  disabled?: boolean
  /** HTML id — used for aria-activedescendant */
  id?: string
  /** role override (default: menuitem) */
  role?: string
  className?: string
}

/**
 * PopoverItem — standard item inside PopoverPanel.
 *
 * Covers menu items, selection lists, command palette rows.
 * Supports icon, label, description, trailing slot, selected/focused states.
 *
 * Visual contract:
 * - Hover:    bg-muted/50
 * - Selected: bg-primary/10 text-foreground
 * - Focused:  bg-muted/60 (keyboard highlight)
 * - Press:    scale-[0.98]
 * - Transition: colors + transform unified
 * - Duration: duration-fast
 */
export function PopoverItem({
  icon,
  label,
  description,
  trailing,
  selected = false,
  focused = false,
  onClick,
  variant = 'default',
  compact = false,
  disabled = false,
  id,
  role = 'menuitem',
  className,
}: Readonly<PopoverItemProps>) {
  const isDestructive = variant === 'destructive'

  return (
    <button
      type="button"
      id={id}
      role={role}
      aria-selected={selected || undefined}
      aria-disabled={disabled || undefined}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'w-full flex items-center text-left',
        'transition-[color,background-color,transform] duration-fast',
        'rounded-lg',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        'active:scale-[0.98]',
        'disabled:pointer-events-none disabled:opacity-40',
        compact ? 'gap-2 px-2 py-1 text-xs' : 'gap-2.5 px-2.5 py-1.5 text-sm',
        popoverItemColor(isDestructive, selected, focused),
        className,
      )}
    >
      {icon && (
        <div
          className={cn(
            'flex items-center justify-center shrink-0 rounded-md',
            compact ? 'h-5 w-5' : 'h-6 w-6',
            popoverIconColor(isDestructive, selected),
          )}
        >
          {icon}
        </div>
      )}
      <div className="flex-1 min-w-0">
        <div className={cn('font-medium truncate leading-snug', compact && 'text-xs')}>
          {label}
        </div>
        {description && (
          <div className="text-xs text-muted-foreground truncate leading-snug mt-0.5">
            {description}
          </div>
        )}
      </div>
      {trailing && (
        <div className="shrink-0 ml-auto pl-2 text-muted-foreground">
          {trailing}
        </div>
      )}
    </button>
  )
}
