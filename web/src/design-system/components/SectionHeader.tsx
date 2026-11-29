import { cn } from '@/lib/utils'

interface SectionHeaderProps {
  /** Section title */
  children: React.ReactNode
  /** Size maps to text hierarchy:
   *  - "lg" → page-level (text-base, font-medium) — settings main sections
   *  - "md" → subsection (text-xs, font-semibold) — category headers
   *  - "sm" → label (text-xs, font-medium) — dividers, metadata
   *  Default: "sm" */
  size?: 'sm' | 'md' | 'lg'
  /** Optional icon before the title */
  icon?: React.ComponentType<{ className?: string }>
  /** Optional right-side content (count badge, action button, chevron) */
  trailing?: React.ReactNode
  /** Additional class (spacing, padding — the component has no default padding) */
  className?: string
}

const sizeStyles = {
  sm: 'text-xs font-medium',
  md: 'text-xs font-semibold',
  lg: 'text-xs font-medium',
} as const

/**
 * Section header — uppercase tracking-wider label.
 *
 * Covers 45 inline patterns across 3 sizes:
 * - `<SectionHeader size="lg">Exibição</SectionHeader>` — page section
 * - `<SectionHeader size="md" icon={Key}>API Keys</SectionHeader>` — subsection
 * - `<SectionHeader trailing={<Badge>3</Badge>}>Filtros</SectionHeader>` — label with trailing
 */
export function SectionHeader({
  children,
  size = 'sm',
  icon: Icon,
  trailing,
  className,
}: Readonly<SectionHeaderProps>) {
  return (
    <div className={cn('flex items-center justify-between', className)}>
      <span
        className={cn(
          'uppercase tracking-wider text-muted-foreground flex items-center gap-1.5',
          sizeStyles[size],
        )}
      >
        {Icon && <Icon className="h-3.5 w-3.5" />}
        {children}
      </span>
      {trailing && <div className="flex items-center gap-1">{trailing}</div>}
    </div>
  )
}
