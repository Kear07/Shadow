import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

export interface SegmentedControlOption {
  value: string
  label: string
  icon?: ReactNode
  badge?: ReactNode
  disabled?: boolean
}

interface SegmentedControlProps {
  value: string
  onChange: (value: string) => void
  options: SegmentedControlOption[]
  size?: 'sm' | 'md'
  fullWidth?: boolean
  className?: string
}

const containerStyles = {
  sm: 'p-0.5 rounded-lg gap-0.5',
  md: 'p-0.5 rounded-xl gap-1',
} as const

const itemStyles = {
  sm: 'min-h-8 px-2.5 py-1 text-xs rounded-md',
  md: 'min-h-9 px-3 py-1.5 text-sm rounded-lg',
} as const

/**
 * SegmentedControl — grouped single-choice selector.
 *
 * Use for compact option groups like theme, active/archived filters,
 * small category switches and binary/multi-choice settings.
 */
export function SegmentedControl({
  value,
  onChange,
  options,
  size = 'md',
  fullWidth = false,
  className,
}: Readonly<SegmentedControlProps>) {
  return (
    <div
      role="tablist"
      aria-orientation="horizontal"
      className={cn(
        'inline-flex items-center bg-muted/40',
        fullWidth && 'w-full',
        containerStyles[size],
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 font-medium transition-colors duration-fast',
              'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
              'disabled:pointer-events-none disabled:opacity-50',
              fullWidth && 'flex-1',
              itemStyles[size],
              active
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
            )}
          >
            {option.icon}
            <span className="truncate">{option.label}</span>
            {option.badge}
          </button>
        )
      })}
    </div>
  )
}
