import { cn } from '@/lib/utils'

interface ProgressBarProps {
  /** Progresso de 0 a 100 */
  progress: number
  /** Variante visual */
  variant?: 'default' | 'success' | 'warning' | 'destructive' | 'info' | 'purple'
  /** Altura */
  size?: 'sm' | 'md'
  /** Animar a barra (pulse sutil) */
  animated?: boolean
  className?: string
}

const variantStyles = {
  default: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  destructive: 'bg-destructive',
  info: 'bg-info',
  purple: 'bg-purple',
} as const

/**
 * Barra de progresso determinada.
 */
export function ProgressBar({
  progress,
  variant = 'default',
  size = 'sm',
  animated = false,
  className,
}: Readonly<ProgressBarProps>) {
  const clamped = Math.min(100, Math.max(0, progress))

  return (
    <div
      className={cn(
        'w-full rounded-full bg-muted overflow-hidden',
        size === 'sm' ? 'h-1' : 'h-2',
        className,
      )}
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={cn(
          'h-full rounded-full transition-[width] duration-normal ease-out',
          variantStyles[variant],
          animated && 'animate-pulse',
        )}
        style={{ width: `${clamped}%` }}
      />
    </div>
  )
}
