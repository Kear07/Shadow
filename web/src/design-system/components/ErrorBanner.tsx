import { Button } from './Button'
import { cn } from '@/lib/utils'
import { AlertCircle, X } from 'lucide-react'

interface ErrorBannerProps {
  /** Error message */
  message: string
  /** Dismiss callback (shows X button when present) */
  onDismiss?: () => void
  /** Additional class */
  className?: string
}

/**
 * Inline error banner for forms and tabs.
 * Replaces 7+ inline error patterns across settings tabs.
 */
export function ErrorBanner({ message, onDismiss, className }: Readonly<ErrorBannerProps>) {
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-lg px-2.5 py-2',
        'bg-destructive/5 border border-destructive/10',
        'text-xs text-destructive',
        className,
      )}
    >
      <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
      <span className="flex-1">{message}</span>
      {onDismiss && (
        <Button size="icon" variant="ghost"
          onClick={onDismiss}
          className="text-destructive/70 hover:text-destructive shrink-0 transition-colors"
          aria-label="Fechar erro"
        >
          <X className="h-3 w-3" />
        </Button>
      )}
    </div>
  )
}

