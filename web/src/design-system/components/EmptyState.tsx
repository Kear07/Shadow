import { cn } from '@/lib/utils'

interface EmptyStateProps {
  /** Icon component (from lucide-react) */
  icon: React.ComponentType<{ className?: string }>
  /** Main message */
  title: string
  /** Secondary description */
  description?: string
  /** Optional action (button, link) */
  action?: React.ReactNode
  /** Additional class */
  className?: string
}

/**
 * Empty state for lists, tabs, and search results.
 * Replaces 7+ inline empty state patterns across settings tabs.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: Readonly<EmptyStateProps>) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center py-12 text-center',
        className,
      )}
    >
      <div className="h-10 w-10 rounded-full bg-muted flex items-center justify-center mb-3">
        <Icon className="h-5 w-5 text-muted-foreground" />
      </div>
      <p className="text-sm text-muted-foreground">{title}</p>
      {description && (
        <p className="text-xs text-muted-foreground/70 mt-1 max-w-[280px]">
          {description}
        </p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}
