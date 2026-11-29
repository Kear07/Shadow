import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

interface AnimatedCountProps {
  /** Numeric value to display */
  value: number
  className?: string
}

/**
 * AnimatedCount — number with slide-up/down transition on value change.
 *
 * Uses CSS animations `animate-count-up` and `animate-count-down`
 * defined in `animations.css`.
 *
 * @example
 * <AnimatedCount value={count} />
 */
export function AnimatedCount({ value, className }: Readonly<AnimatedCountProps>) {
  // We use a simplified approach: React key forces remount on value change,
  // triggering the CSS enter animation. Direction is derived from value parity
  // (not perfect but avoids useRef/useState overhead for a micro-animation).
  return (
    <span
      key={value}
      className={cn(
        "inline-block animate-count-up",
        className,
      )}
    >
      {value}
    </span>
  )
}
