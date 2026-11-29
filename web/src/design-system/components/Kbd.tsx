import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

interface KbdProps {
  children: ReactNode
  className?: string
}

/**
 * Display de atalho de teclado — estilo monospace com borda sutil.
 *
 * @example
 * <Kbd>⌘K</Kbd>
 * <Kbd>Enter</Kbd>
 */
export function Kbd({ children, className }: Readonly<KbdProps>) {
  return (
    <kbd
      className={cn(
        'inline-flex items-center justify-center min-w-[1.25rem]',
        'px-1 py-0.5 text-xs font-mono font-medium',
        'text-muted-foreground bg-muted/50 border border-border/50 rounded',
        className,
      )}
    >
      {children}
    </kbd>
  )
}
