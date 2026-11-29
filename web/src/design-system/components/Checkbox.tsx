'use client'

import { cn } from '@/lib/utils'
import { Check } from 'lucide-react'

interface CheckboxProps {
  /** Checked state */
  checked: boolean
  /** Change handler */
  onChange: (checked: boolean) => void
  /** Radio mode — round shape instead of square */
  radio?: boolean
  /** Disabled */
  disabled?: boolean
  /** Accessible label */
  label?: string
  className?: string
}

/**
 * Custom checkbox / radio indicator with Check icon.
 *
 * @example
 * <Checkbox checked={value} onChange={setValue} />
 * <Checkbox checked={value} onChange={setValue} radio />
 */
export function Checkbox({
  checked,
  onChange,
  radio = false,
  disabled = false,
  label,
  className,
}: Readonly<CheckboxProps>) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'h-4 w-4 shrink-0 border-[1.5px] flex items-center justify-center',
        'transition-colors duration-fast',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        'disabled:pointer-events-none disabled:opacity-50',
        radio ? 'rounded-full' : 'rounded',
        checked
          ? 'bg-primary border-primary'
          : 'border-muted-foreground/50 hover:border-muted-foreground',
        className,
      )}
    >
      {checked && <Check className="h-2.5 w-2.5 text-primary-foreground" />}
    </button>
  )
}
