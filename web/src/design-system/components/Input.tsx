import { cn } from '@/lib/utils'
import { forwardRef, type InputHTMLAttributes } from 'react'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Visual variant */
  variant?: 'default' | 'ghost'
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, variant = 'default', ...props }, ref) => {
    return (
      <input
        ref={ref}
        className={cn(
          'w-full rounded-md bg-transparent text-foreground placeholder:text-muted-foreground',
          'transition-colors duration-normal',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
          'disabled:cursor-not-allowed disabled:opacity-50',
          variant === 'default' &&
            'h-9 border border-border px-3 text-sm',
          variant === 'ghost' &&
            'h-8 px-2 text-sm hover:bg-muted/50',
          className,
        )}
        {...props}
      />
    )
  },
)

Input.displayName = 'Input'
