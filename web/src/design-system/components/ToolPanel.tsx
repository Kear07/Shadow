'use client'

import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

interface ToolPanelProps {
  children: ReactNode
  className?: string
}

/**
 * Container pra tool steps dentro da bolha de mensagem.
 *
 * Borda sutil que respeita o tema (usa border-border que muda dark/light).
 * Fundo transparente — a bolha glass é o fundo.
 * Divide-y entre steps pra separação clara.
 */
export function ToolPanel({ children, className }: Readonly<ToolPanelProps>) {
  return (
    <div className={cn('mt-1 mb-1.5 rounded-md border border-foreground/10 overflow-hidden', className)}>
      <div className="divide-y divide-foreground/8">{children}</div>
    </div>
  )
}
