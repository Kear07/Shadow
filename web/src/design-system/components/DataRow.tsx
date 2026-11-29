import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

interface DataRowProps {
  /** Label descritivo */
  label: string
  /** Valor — string ou ReactNode */
  value: ReactNode
  /** Layout horizontal (default) ou stacked (label em cima do valor) */
  layout?: 'horizontal' | 'stacked'
  /** Mono font no valor */
  mono?: boolean
  className?: string
}

/**
 * Par label/valor para info displays, detail panes, user info popovers.
 *
 * @example
 * <DataRow label="Email" value="user@example.com" mono />
 * <DataRow label="Criado em" value="2026-03-29" layout="stacked" />
 */
export function DataRow({
  label,
  value,
  layout = 'horizontal',
  mono = false,
  className,
}: Readonly<DataRowProps>) {
  if (layout === 'stacked') {
    return (
      <div className={cn('space-y-0.5', className)}>
        <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground/70">
          {label}
        </dt>
        <dd className={cn('text-xs text-foreground', mono && 'font-mono')}>
          {value}
        </dd>
      </div>
    )
  }

  return (
    <div className={cn('flex items-baseline justify-between gap-2', className)}>
      <dt className="text-xs text-muted-foreground shrink-0">{label}</dt>
      <dd
        className={cn(
          'text-xs text-foreground text-right truncate',
          mono && 'font-mono',
        )}
      >
        {value}
      </dd>
    </div>
  )
}
