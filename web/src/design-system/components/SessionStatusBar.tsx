import { cn } from '@/lib/utils'

type SessionStatusBarVariant = 'busy' | 'error' | 'question' | 'active' | 'unread' | 'idle'

interface SessionStatusBarProps {
  /** Semantic status */
  variant?: SessionStatusBarVariant
  /** Animate (pulsing for busy) */
  animate?: boolean
  /** className override */
  className?: string
}

const variantStyles: Record<SessionStatusBarVariant, string> = {
  busy:     'bg-primary session-bar-busy',
  error:    'bg-destructive shadow-[0_0_6px_-1px_rgba(239,68,68,0.4)]',
  question: 'bg-warning shadow-[0_0_6px_-1px_rgba(245,158,11,0.4)]',
  active:   'bg-primary shadow-[0_0_6px_-1px_rgba(5,150,105,0.3)]',
  unread:   'bg-success shadow-[0_0_6px_-1px_rgba(34,197,94,0.3)]',
  idle:     'bg-muted-foreground/20',
}

/**
 * Thin vertical status bar used in agent session rows.
 *
 * Encapsulates the 5-condition status color logic that was
 * repeated inline across AgentsTabContent and AgentsTabContentV2.
 *
 * Design contract:
 * - Width: 3.5px (w-[3.5px])
 * - Height: self-stretch (aligns to row height)
 * - Rounded ends: rounded-full
 * - Colors map to semantic DS tokens
 * - Busy: uses .session-bar-busy CSS animation
 *
 * Usage:
 * ```tsx
 * <SessionStatusBar variant={
 *   hasError ? "error" :
 *   hasQuestion ? "question" :
 *   isBusy ? "busy" :
 *   isActive ? "active" :
 *   hasUnread ? "unread" :
 *   "idle"
 * } />
 * ```
 */
export function SessionStatusBar({
  variant = 'idle',
  className,
}: Readonly<SessionStatusBarProps>) {
  return (
    <div
      className={cn(
        'w-[3.5px] self-stretch rounded-full shrink-0',
        'transition-colors duration-normal',
        variantStyles[variant],
        className,
      )}
      aria-hidden="true"
    />
  )
}

/**
 * Utility to derive SessionStatusBar variant from session state flags.
 * Eliminates repeated ternary chains.
 *
 * @example
 * const variant = resolveSessionStatusVariant({ hasError, hasQuestion, isBusy, isActive, hasUnread })
 * <SessionStatusBar variant={variant} />
 */
export function resolveSessionStatusVariant({
  hasError = false,
  hasQuestion = false,
  isBusy = false,
  isActive = false,
  hasUnread = false,
}: {
  hasError?: boolean
  hasQuestion?: boolean
  isBusy?: boolean
  isActive?: boolean
  hasUnread?: boolean
}): SessionStatusBarVariant {
  if (hasError) return 'error'
  if (hasQuestion) return 'question'
  if (isBusy) return 'busy'
  if (isActive) return 'active'
  if (hasUnread) return 'unread'
  return 'idle'
}
