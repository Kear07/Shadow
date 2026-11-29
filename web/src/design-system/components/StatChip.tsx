import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

interface StatChipProps {
  /** Icon element */
  icon: ReactNode
  /** Numeric value */
  value: number
  /** Label text */
  label: string
  /** Accent color (primary) — used for updates/highlights */
  accent?: boolean
  className?: string
}

/**
 * StatChip — compact stat display with icon, value, and label.
 *
 * @example
 * <StatChip icon={<Package className="h-3 w-3" />} value={12} label="Instalados" />
 * <StatChip icon={<ArrowUpCircle className="h-3 w-3" />} value={3} label="Atualizações" accent />
 */
export function StatChip({ icon, value, label, accent, className }: Readonly<StatChipProps>) {
  return (
    <div className={cn(
      "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border",
      "transition-colors duration-fast",
      accent
        ? "border-primary/20 bg-primary/5 text-primary"
        : "border-border bg-card text-muted-foreground",
      className,
    )}>
      {icon}
      <span className={cn(
        "text-sm font-semibold tabular-nums",
        accent ? "text-primary" : "text-foreground",
      )}>
        {value}
      </span>
      <span className="text-xs">{label}</span>
    </div>
  )
}
