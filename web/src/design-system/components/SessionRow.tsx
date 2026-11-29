import { forwardRef, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { SessionStatusBar, resolveSessionStatusVariant } from './SessionStatusBar'
import { Pressable } from './Pressable'

/* ── Types ──────────────────────────────────────────────────────────── */

export interface SessionRowProps {
  /** Primary title text */
  title: ReactNode
  /** Secondary line below title — timestamp, status label, role */
  meta?: ReactNode
  /** Left slot — avatar, icon, status indicator */
  leading?: ReactNode
  /** Right slot — actions, timestamp, badges */
  trailing?: ReactNode
  /** Force trailing to always be visible (e.g. confirm-delete state) */
  trailingVisible?: boolean
  /** Semantic status — drives the left status bar color */
  status?: 'busy' | 'error' | 'question' | 'active' | 'unread' | 'idle'
  /** Hide the status bar (when leading already conveys status) */
  hideStatusBar?: boolean
  /** Active/selected */
  active?: boolean
  /** Disabled */
  disabled?: boolean
  onClick?: (e: MouseEvent<HTMLElement>) => void
  onDoubleClick?: (e: MouseEvent<HTMLElement>) => void
  onContextMenu?: (e: MouseEvent<HTMLElement>) => void
  onMouseEnter?: (e: MouseEvent<HTMLElement>) => void
  onMouseLeave?: (e: MouseEvent<HTMLElement>) => void
  className?: string
  style?: CSSProperties
  'aria-label'?: string
  'data-testid'?: string
}

/* ── Title color by status ───────────────────────────────────────────── */

const titleColor: Record<string, string> = {
  error:    'text-destructive',
  question: 'text-warning',
  busy:     'text-foreground',
  active:   'text-foreground',
  unread:   'text-foreground',
  idle:     'text-muted-foreground',
}

const metaColor: Record<string, string> = {
  error:    'text-destructive',
  question: 'text-warning',
  busy:     'text-primary',
  active:   'text-primary',
  unread:   'text-success',
  idle:     'text-muted-foreground',
}

/* ── Component ──────────────────────────────────────────────────────── */

/**
 * SessionRow — canonical session list row for the entire sidebar.
 *
 * Used in: sessions tab, agent session list, child/sub-agent rows.
 *
 * Visual anatomy:  [leading?] [statusBar?] [title + meta] [trailing?]
 *
 * Design contract (all DS tokens, no arbitrary values):
 * - Padding:    py-1.5 px-2  (DS spacing scale)
 * - Radius:     rounded-lg   (radius-lg = 12px)
 * - Gap:        gap-2
 * - Active:     bg-primary/10  (sem ring — fundo um pouco mais escuro)
 * - Hover:      bg-muted/60
 * - Transition: transition-[background-color,box-shadow] duration-fast
 * - Easing:     ease-default (DS token)
 * - Title:      text-xs, font-medium when active, color from DS semantic palette
 * - Meta:       text-xs, color from DS semantic palette
 * - Focus:      focus-visible:ring-1 ring-ring
 */
export const SessionRow = forwardRef<HTMLDivElement, SessionRowProps>(
  function SessionRow(
    {
      title,
      meta,
      leading,
      trailing,
      trailingVisible = false,
      status = 'idle',
      hideStatusBar = false,
      active = false,
      disabled = false,
      onClick,
      onDoubleClick,
      onContextMenu,
      onMouseEnter,
      onMouseLeave,
      className,
      style,
      'aria-label': ariaLabel,
      'data-testid': dataTestId,
    },
    ref,
  ) {
    return (
      <Pressable
        ref={ref}
        aria-label={ariaLabel}
        aria-pressed={active}
        data-testid={dataTestId}
        style={style}
        disabled={disabled}
        onClick={disabled ? undefined : onClick}
        onDoubleClick={disabled ? undefined : onDoubleClick}
        onContextMenu={disabled ? undefined : onContextMenu}
        onMouseEnter={disabled ? undefined : onMouseEnter}
        onMouseLeave={disabled ? undefined : onMouseLeave}
        className={cn(
          'group/row relative flex items-center gap-2 rounded-lg select-none',
          'py-1.5 px-2',
          'border',
          'transition-[background-color,box-shadow,border-color] duration-fast ease-default',
          active
            ? 'bg-primary/10 border-border/50'
            : 'border-transparent hover:bg-muted/60',
          disabled && 'pointer-events-none opacity-50',
          className,
        )}
      >
        {/* Leading slot */}
        {leading && (
          <div className="shrink-0 flex items-center">
            {leading}
          </div>
        )}

        {/* Status bar */}
        {!hideStatusBar && (
          <SessionStatusBar variant={status} />
        )}

        {/* Content — takes full width, trailing overlays on hover */}
        <div className="flex-1 min-w-0">
          <div className={cn(
            'text-xs leading-snug truncate',
            active ? 'font-medium text-foreground' : titleColor[status],
          )}>
            {title}
          </div>
          {meta && (
            <div className={cn(
              'text-xs leading-snug mt-px truncate',
              active ? 'text-muted-foreground' : metaColor[status],
            )}>
              {meta}
            </div>
          )}
        </div>

        {/* Trailing — absolute overlay, appears on hover with gradient fade */}
        {trailing && (
          <div className={cn(
            'absolute right-0 top-0 bottom-0 flex items-center',
            'pl-8 pr-1.5 rounded-r-lg',
            'transition-opacity duration-150',
            trailingVisible
              ? 'pointer-events-auto opacity-100'
              : 'pointer-events-none opacity-0 group-hover/row:pointer-events-auto group-hover/row:opacity-100',
          )}>
            {/* Gradient mask — adapts to row background */}
            <div className={cn(
              'absolute inset-0 rounded-r-lg',
              active
                ? '[background:linear-gradient(to_right,transparent,color-mix(in_srgb,var(--color-primary)_10%,var(--color-background))_50%)]'
                : '[background:linear-gradient(to_right,transparent,var(--color-background)_50%)]',
              'group-hover/row:[background:linear-gradient(to_right,transparent,var(--color-muted)_50%)]',
            )} />
            <div className="relative flex items-center">
              {trailing}
            </div>
          </div>
        )}
      </Pressable>
    )
  },
)

SessionRow.displayName = 'SessionRow'

export { resolveSessionStatusVariant }
