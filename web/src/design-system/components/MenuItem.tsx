/**
 * @deprecated Use PopoverItem from '@/design-system' instead.
 * MenuItem is kept for backward compatibility only.
 */

import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

interface MenuItemProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Visual state */
  active?: boolean
  /** Danger item (delete, remove) */
  variant?: 'default' | 'destructive'
  /** Compact for sidebar (less padding) */
  compact?: boolean
}

/**
 * Full-width clickable row for menus, lists, popovers, dropdowns.
 * NOT a CTA — use Button for actions like "Salvar", "Instalar".
 *
 * Usage:
 * ```tsx
 * <MenuItem onClick={...} active={isSelected}>
 *   <Icon className="h-3.5 w-3.5" />
 *   <span>Label</span>
 * </MenuItem>
 * ```
 */
export const MenuItem = forwardRef<HTMLButtonElement, MenuItemProps>(
  ({ className, active, variant = 'default', compact, ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={cn(
          'w-full flex items-center gap-2 text-left text-xs font-medium',
          'transition-colors duration-fast',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
          'disabled:pointer-events-none disabled:opacity-50',
          compact ? 'px-2 py-1 rounded-md' : 'px-2.5 py-1.5 rounded-lg',
          (() => {
            if (variant === 'destructive') return 'text-destructive hover:bg-destructive/10';
            if (active) return 'bg-muted text-foreground';
            return 'text-muted-foreground hover:text-foreground hover:bg-muted/30';
          })(),
          className,
        )}
        {...props}
      />
    )
  },
)

MenuItem.displayName = 'MenuItem'
