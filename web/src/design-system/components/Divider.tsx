import { cn } from '@/lib/utils'

interface DividerProps {
  /** Orientação — default horizontal */
  orientation?: 'horizontal' | 'vertical'
  /** Label central (só horizontal) */
  label?: string
  className?: string
}

/**
 * Separador visual — horizontal (border-b) ou vertical (border-l).
 */
export function Divider({
  orientation = 'horizontal',
  label,
  className,
}: Readonly<DividerProps>) {
  if (orientation === 'vertical') {
    return (
      <hr
        className={cn('w-px self-stretch bg-border/50 border-0 m-0', className)}
        aria-orientation="vertical"
      />
    )
  }

  if (label) {
    return (
      <div
        className={cn('flex items-center gap-3', className)}
        role="separator"
      >
        <div className="flex-1 h-px bg-border/50" />
        <span className="text-xs text-muted-foreground/60 uppercase tracking-wider shrink-0">
          {label}
        </span>
        <div className="flex-1 h-px bg-border/50" />
      </div>
    )
  }

  return (
    <hr
      className={cn('h-px w-full bg-border/50 border-0 m-0', className)}
      aria-orientation="horizontal"
    />
  )
}
