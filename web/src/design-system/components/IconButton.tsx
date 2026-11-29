import { cn } from '@/lib/utils'
import { forwardRef, type ButtonHTMLAttributes } from 'react'

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Pixel size of the clickable area (default 28 = h-7 w-7) */
  size?: 'xs' | 'sm' | 'md' | 'lg'
  /** Color variant */
  variant?: 'ghost' | 'muted' | 'destructive'
}

const sizeStyles = {
  xs: 'h-5 w-5 rounded',
  sm: 'h-6 w-6 rounded-md',
  md: 'h-7 w-7 rounded-md',
  lg: 'h-8 w-8 rounded-lg',
} as const

const variantStyles = {
  ghost: 'text-muted-foreground hover:text-foreground hover:bg-muted/50',
  muted: 'text-muted-foreground/50 hover:text-muted-foreground hover:bg-muted/30',
  destructive: 'text-muted-foreground hover:text-destructive hover:bg-destructive/10',
} as const

/**
 * Small square button for icons — close, pin, expand, edit, delete.
 * NOT for CTAs with text — use Button for that.
 */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ className, size = 'md', variant = 'ghost', ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={cn(
          'inline-flex items-center justify-center shrink-0',
          'transition-colors duration-fast',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
          'disabled:pointer-events-none disabled:opacity-50',
          sizeStyles[size],
          variantStyles[variant],
          className,
        )}
        {...props}
      />
    )
  },
)

IconButton.displayName = 'IconButton'
