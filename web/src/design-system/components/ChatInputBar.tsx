'use client'

import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

interface ChatInputBarProps {
  /** Slot esquerdo: mode toggle (build/plan) */
  leading?: ReactNode
  /** Slot central: editor/textarea */
  children: ReactNode
  /** Slot direito: file upload, send button, etc */
  trailing?: ReactNode
  /** Separador superior (quando tem question wizard acima) */
  divided?: boolean
  /** Classe extra */
  className?: string
}

/**
 * Barra interna do input — layout [leading] [editor] [trailing].
 *
 * Padding compacto, items alinhados ao bottom (pra textarea multiline).
 */
export function ChatInputBar({
  leading,
  children,
  trailing,
  divided = false,
  className,
}: Readonly<ChatInputBarProps>) {
  return (
    <div
      className={cn(
        'px-3 py-2 shrink-0',
        divided && 'border-t border-border/40',
        className,
      )}
    >
      <div className="flex items-end gap-2">
        {leading}
        <div className="flex-1 min-w-0">{children}</div>
        {trailing && <div className="flex items-center gap-1.5 shrink-0">{trailing}</div>}
      </div>
    </div>
  )
}
