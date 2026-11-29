import { cn } from '@/lib/utils'

interface SkeletonProps {
  /** className for width, height, and shape overrides */
  className?: string
}

/**
 * Animated placeholder for loading states.
 * Use className to set dimensions: `<Skeleton className="h-4 w-3/4" />`
 */
export function Skeleton({ className }: Readonly<SkeletonProps>) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-md bg-muted',
        className,
      )}
    />
  )
}
