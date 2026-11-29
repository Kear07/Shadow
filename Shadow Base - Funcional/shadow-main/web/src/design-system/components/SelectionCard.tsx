import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

interface SelectionCardProps {
  /** Is this card selected? */
  selected: boolean
  /** Click handler */
  onClick: () => void
  /** Disabled state */
  disabled?: boolean
  children: ReactNode
  className?: string
}

/**
 * Selectable card for option grids — provider selection, format selection, skill picker.
 *
 * @example
 * <div className="grid grid-cols-2 gap-1.5">
 *   <SelectionCard selected={format === 'md'} onClick={() => setFormat('md')}>
 *     <FileText className="h-4 w-4" /> Markdown
 *   </SelectionCard>
 *   <SelectionCard selected={format === 'json'} onClick={() => setFormat('json')}>
 *     <Code className="h-4 w-4" /> JSON
 *   </SelectionCard>
 * </div>
 */
export function SelectionCard({
  selected,
  onClick,
  disabled = false,
  children,
  className,
}: Readonly<SelectionCardProps>) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex items-center gap-2 px-3 py-2 rounded-lg border text-left text-sm',
        'transition-colors duration-fast',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        'disabled:pointer-events-none disabled:opacity-50',
        selected
          ? 'bg-primary/10 border-primary/30 text-foreground'
          : 'border-border/50 text-muted-foreground hover:text-foreground hover:bg-muted/30',
        className,
      )}
    >
      {children}
    </button>
  )
}
