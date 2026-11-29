import { cn } from '@/lib/utils'
import { forwardRef, type ButtonHTMLAttributes } from 'react'

interface NavIconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /**
   * Whether this nav item is currently active/selected.
   * Active state: left accent bar + foreground color.
   */
  active?: boolean
  /** Whether the adjacent content panel is open (affects active style intensity) */
  panelOpen?: boolean
}

/**
 * Navigation icon button for the sidebar icon strip (L1 nav).
 *
 * DS contract:
 * - 36×36px touch target (w-9 h-9), rounded-lg
 * - Icon: 20×20px (h-5 w-5), strokeWidth 1.75 — uniform, no scale on active
 * - Active + open: bg-accent, text-foreground, left accent bar (2px primary)
 * - Active + closed: text-foreground (subtler, no bar)
 * - Inactive: text-muted-foreground, hover → bg-muted text-foreground
 * - Transition: duration-fast (100ms) on colors
 * - focus-visible:ring-1 ring-ring
 *
 * Usage:
 * ```tsx
 * <NavIconButton active={tab === "agents"} panelOpen={sidebarOpen} aria-label="Agentes">
 *   <Bot className="h-5 w-5" strokeWidth={1.75} />
 * </NavIconButton>
 * ```
 */
export const NavIconButton = forwardRef<HTMLButtonElement, NavIconButtonProps>(
  ({ className, active = false, panelOpen = true, children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        type="button"
        className={cn(
          'relative flex items-center justify-center w-9 h-9 rounded-lg',
          'transition-colors duration-fast',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
          'disabled:pointer-events-none disabled:opacity-50',
          (() => {
            if (active && panelOpen) return 'bg-accent text-foreground';
            if (active) return 'text-foreground';
            return 'text-muted-foreground hover:bg-muted hover:text-foreground';
          })(),
          className,
        )}
        {...props}
      >
        {/* Active indicator — left accent bar */}
        {active && panelOpen && (
          <span className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-4 rounded-full bg-primary" />
        )}
        {children}
      </button>
    )
  },
)

NavIconButton.displayName = 'NavIconButton'
