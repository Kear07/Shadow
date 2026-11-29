import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

interface MetadataGridProps {
  /** Array of [label, value] pairs — null/undefined entries are filtered out */
  items: ([string, ReactNode] | null | undefined | false)[]
  /** Layout: 2-col grid (default) or inline flex */
  layout?: 'grid' | 'inline'
  className?: string
}

/**
 * Grid de metadados label/valor — cards de plugin, skill, connector.
 *
 * @example
 * <MetadataGrid items={[
 *   ["Autor", "Shadow"],
 *   ["Versão", "1.0.0"],
 *   hasScripts && ["Tipo", "MCP Tool"],
 *   category && ["Categoria", category],
 * ]} />
 */
export function MetadataGrid({
  items,
  layout = 'grid',
  className,
}: Readonly<MetadataGridProps>) {
  const filtered = items.filter(Boolean) as [string, ReactNode][]

  if (filtered.length === 0) return null

  if (layout === 'inline') {
    return (
      <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1', className)}>
        {filtered.map(([label, value]) => (
          <span key={label} className="text-xs text-muted-foreground">
            <span className="text-muted-foreground/60">{label}:</span>{' '}
            <span className="text-foreground">{value}</span>
          </span>
        ))}
      </div>
    )
  }

  return (
    <dl className={cn('grid grid-cols-2 gap-x-4 gap-y-1 text-xs', className)}>
      {filtered.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="text-foreground truncate">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
