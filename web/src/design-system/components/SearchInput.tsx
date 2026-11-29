import { Button } from './Button'
import { cn } from '@/lib/utils'
import { Search, X } from 'lucide-react'
import { forwardRef, type InputHTMLAttributes } from 'react'

interface SearchInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** Current value — needed for clear button visibility */
  value: string
  /** Callback to clear the input */
  onClear?: () => void
  /** Compact variant for sidebars */
  compact?: boolean
  /** Ghost variant — no border, subtle background only */
  ghost?: boolean
}

/**
 * Replaces 15+ inline search input implementations.
 * Includes search icon, clear button, and consistent styling.
 */
export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  ({ className, value, onClear, compact = false, ghost = false, ...props }, ref) => {
    return (
      <div className={cn('relative', className)}>
        <Search
          size={compact ? 13 : 15}
          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
        />
        <input
          ref={ref}
          type="text"
          value={value}
          className={cn(
            'w-full rounded-md text-foreground',
            'placeholder:text-muted-foreground/60',
            'transition-colors duration-normal',
            'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
            ghost
              ? 'border-0 bg-muted/30'
              : 'border border-border bg-transparent',
            compact
              ? 'h-8 pl-7 pr-7 text-sm'
              : 'h-9 pl-8 pr-8 text-sm',
          )}
          {...props}
        />
        {value && onClear && (
          <Button variant="ghost"
            type="button"
            onClick={onClear}
            className={cn(
              'absolute right-2 top-1/2 -translate-y-1/2',
              'text-muted-foreground hover:text-foreground transition-colors',
            )}
            aria-label="Limpar busca"
          >
            <X size={compact ? 13 : 15} />
          </Button>
        )}
      </div>
    )
  },
)

SearchInput.displayName = 'SearchInput'
