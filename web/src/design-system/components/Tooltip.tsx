'use client'

import { cn } from '@/lib/utils'
import { useAnimatedVisibility } from '../hooks/useAnimatedVisibility'

interface TooltipProps {
  /** Text to display */
  content: string
  /** Trigger element */
  children: React.ReactElement
  /** Position (default "top") */
  side?: 'top' | 'bottom' | 'left' | 'right'
  /** Delay before showing (ms, default 400) */
  delay?: number
  /** Additional class */
  className?: string
}

const positionStyles: Record<string, string> = {
  top: 'bottom-full left-1/2 -translate-x-1/2 mb-1.5',
  bottom: 'top-full left-1/2 -translate-x-1/2 mt-1.5',
  left: 'right-full top-1/2 -translate-y-1/2 mr-1.5',
  right: 'left-full top-1/2 -translate-y-1/2 ml-1.5',
}

/**
 * Tooltip with enter/exit animations.
 *
 * DS contract:
 * - rounded-md, bg-popover, border-border, shadow-md
 * - text-xs font-medium
 * - Enter: scale 0.96→1 + fade in (120ms ease-out)
 * - Exit: scale 1→0.96 + fade out (100ms ease-in)
 * - Delay: 400ms default before showing
 */
export function Tooltip({
  content,
  children,
  side = 'top',
  delay = 400,
  className,
}: Readonly<TooltipProps>) {
  const { mounted, animating, show, hide } = useAnimatedVisibility({
    duration: 100,
    delay,
  })

  return (
    <div
      className="relative inline-flex"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {mounted && (
        <div
          role="tooltip"
          className={cn(
            'absolute z-[70] pointer-events-none',
            'rounded-md bg-popover px-2 py-1 ds-popover',
            'text-xs font-medium text-foreground whitespace-nowrap',
            animating === 'enter' && 'animate-tooltip-in',
            animating === 'exit' && 'animate-tooltip-out',
            positionStyles[side],
            className,
          )}
        >
          {content}
        </div>
      )}
    </div>
  )
}
