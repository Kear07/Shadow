import { cn } from '@/lib/utils'
import type { MouseEvent } from 'react'

interface ResizeHandleProps {
  /** Drag direction */
  orientation?: 'horizontal' | 'vertical'
  /** Mouse down handler — starts the resize drag */
  onMouseDown: (e: MouseEvent<HTMLDivElement>) => void
  /** Extra classes */
  className?: string
}

/**
 * Resize drag handle — thin interactive bar that highlights on hover/active.
 *
 * - horizontal: full-width, h-1.5, row-resize cursor (drag up/down)
 * - vertical: full-height, w-1, col-resize cursor (drag left/right)
 *
 * Uses DS tokens: transition-colors duration-fast, bg-primary/20 hover, bg-primary/30 active.
 */
export function ResizeHandle({
  orientation = 'horizontal',
  onMouseDown,
  className,
}: Readonly<ResizeHandleProps>) {
  if (orientation === 'vertical') {
    return (
      <div
        role="presentation"
        aria-label="Resize handle"
        onMouseDown={onMouseDown}
        className={cn(
          'absolute top-0 right-0 w-1 h-full cursor-col-resize z-10',
          'hover:bg-primary/20 active:bg-primary/30 transition-colors duration-fast',
          className,
        )}
      />
    )
  }

  return (
    <div
      role="presentation"
      aria-label="Resize handle"
      onMouseDown={onMouseDown}
      className={cn(
        'h-1.5 shrink-0 cursor-row-resize flex items-center justify-center group/resize',
        'hover:bg-primary/10 active:bg-primary/20 transition-colors duration-fast',
        className,
      )}
    >
      <div className="w-8 h-px bg-border group-hover/resize:bg-primary/40 transition-colors duration-fast rounded-full" />
    </div>
  )
}
