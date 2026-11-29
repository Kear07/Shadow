import { cn } from '@/lib/utils'
import { Loader2 } from 'lucide-react'

interface SpinnerProps {
  /** Pixel size (default 16) */
  size?: number
  /** Additional class */
  className?: string
}

/**
 * Replaces 88+ occurrences of `<Loader2 className="animate-spin" />`.
 * Single source of truth for loading indicator.
 *
 * Uses `ds-spin` (DS-owned keyframe) instead of Tailwind's `animate-spin`
 * so the spinner keeps rotating during streaming, user-idle, and
 * power-save — those pause selectors only target `animate-spin`.
 */
export function Spinner({ size = 16, className }: Readonly<SpinnerProps>) {
  return (
    <Loader2
      size={size}
      className={cn('ds-spin text-muted-foreground', className)}
    />
  )
}
