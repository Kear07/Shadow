import { cn } from '@/lib/utils'
import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react'

interface SliderProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'type' | 'onChange'> {
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  step?: number
  label?: ReactNode
  hint?: ReactNode
  showValue?: boolean
  valueSuffix?: string
  leftAdornment?: ReactNode
  rightAdornment?: ReactNode
  sliderSize?: 'sm' | 'md'
}

const trackStyles = {
  sm: 'h-1.5',
  md: 'h-2',
} as const

const thumbStyles = {
  sm: '[&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-moz-range-thumb]:h-3 [&::-moz-range-thumb]:w-3',
  md: '[&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4',
} as const

/**
 * Slider — native range input with DS styling.
 *
 * Use for percentages, volumes, confidence thresholds and compact numeric tuning.
 */
export const Slider = forwardRef<HTMLInputElement, SliderProps>(function Slider(
  {
    className,
    value,
    onChange,
    min = 0,
    max = 100,
    step = 1,
    label,
    hint,
    showValue = false,
    valueSuffix = '',
    leftAdornment,
    rightAdornment,
    sliderSize = 'md',
    disabled,
    ...props
  },
  ref,
) {
  return (
    <div className={cn('space-y-1.5', className)}>
      {(label || hint || showValue) && (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            {label && <div className="text-xs font-medium text-foreground">{label}</div>}
            {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
          </div>
          {showValue && (
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              {value}
              {valueSuffix}
            </span>
          )}
        </div>
      )}

      <div className="flex items-center gap-2">
        {leftAdornment && <div className="shrink-0 text-muted-foreground">{leftAdornment}</div>}
        <input
          {...props}
          ref={ref}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value))}
          className={cn(
            'w-full appearance-none bg-transparent cursor-pointer disabled:cursor-not-allowed disabled:opacity-50',
            '[&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-muted/60',
            '[&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-muted/60',
            '[&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-background [&::-webkit-slider-thumb]:shadow-sm [&::-webkit-slider-thumb]:mt-[-4px]',
            '[&::-moz-range-thumb]:appearance-none [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-background [&::-moz-range-thumb]:bg-primary [&::-moz-range-thumb]:shadow-sm',
            trackStyles[sliderSize],
            thumbStyles[sliderSize],
          )}
        />
        {rightAdornment && <div className="shrink-0 text-muted-foreground">{rightAdornment}</div>}
      </div>
    </div>
  )
})
