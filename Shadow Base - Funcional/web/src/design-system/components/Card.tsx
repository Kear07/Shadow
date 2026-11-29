import { cn } from '@/lib/utils'
import type { HTMLAttributes } from 'react'

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Visual variant */
  variant?: 'default' | 'glass' | 'raised' | 'ghost'
}

const variantStyles: Record<string, string> = {
  default: 'bg-card border border-border',
  glass: 'bubble',
  raised: 'bg-card border border-border shadow-md',
  ghost: 'bg-transparent',
}

export function Card({ variant = 'default', className, children, ...props }: Readonly<CardProps>) {
  return (
    <div
      className={cn(
        'rounded-lg',
        variantStyles[variant],
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

type CardHeaderProps = HTMLAttributes<HTMLDivElement>

export function CardHeader({ className, children, ...props }: Readonly<CardHeaderProps>) {
  return (
    <div
      className={cn('px-4 py-3 border-b border-border', className)}
      {...props}
    >
      {children}
    </div>
  )
}

type CardBodyProps = HTMLAttributes<HTMLDivElement>

export function CardBody({ className, children, ...props }: Readonly<CardBodyProps>) {
  return (
    <div className={cn('p-4', className)} {...props}>
      {children}
    </div>
  )
}
