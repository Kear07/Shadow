import { cn } from '@/lib/utils'

interface BusySpinnerProps {
  /** Pixel size (default 12) */
  size?: number
  /** Additional class */
  className?: string
}

/**
 * Busy spinner for sidebar — DS component.
 *
 * Uses `sidebar-spinner` CSS class which runs on its own keyframe
 * (`sidebar-spin`) to avoid being paused by streaming-active, user-idle,
 * or power-save rules that target `animate-spin`.
 *
 * Visual: 2px border ring with primary-colored arc, 1.2s rotation.
 *
 * @example
 * <BusySpinner />                  // 12px default
 * <BusySpinner size={10} />        // smaller, for inline use
 */
export function BusySpinner({ size = 12, className }: Readonly<BusySpinnerProps>) {
  return (
    <span
      className={cn('sidebar-spinner inline-block rounded-full', className)}
      style={{
        width: size,
        height: size,
        border: '2px solid var(--color-border)',
        borderTopColor: 'var(--color-primary)',
      }}
      aria-hidden="true"
    />
  )
}
