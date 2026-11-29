'use client'

import { cn } from '@/lib/utils'
import { forwardRef } from 'react'
import type { ReactNode } from 'react'

interface ChatInputShellProps {
  /** Slot: selector bar (MCP, Skills, etc) — acima do input */
  selectors?: ReactNode
  /** Slot: conteúdo principal (editor + botões) */
  children: ReactNode
  /** Slot: preview de reply — acima de tudo */
  replyPreview?: ReactNode
  /** Slot: preview de arquivos — acima dos selectors */
  filePreview?: ReactNode
  /** Borda superior com separador (quando tem question wizard acima) */
  divided?: boolean
  /** Efeito de glow quando processando */
  processing?: boolean
  /** Elevado (shadow extra quando tem conteúdo) */
  elevated?: boolean
  /** Classe extra no wrapper */
  className?: string
}

/**
 * Shell visual do input de chat — DS component.
 *
 * Layout vertical:
 * 1. Reply preview (opcional)
 * 2. File preview (opcional)
 * 3. Selector bar (opcional)
 * 4. Input area (children)
 *
 * Usa classe `.bubble-input` do globals.css (bg-card, border-border, shadow).
 * Padding e espaçamento padronizado pelo DS.
 */
export const ChatInputShell = forwardRef<HTMLDivElement, ChatInputShellProps>(
  function ChatInputShell(
    {
      selectors,
      children,
      replyPreview,
      filePreview,
      divided = false,
      processing = false,
      elevated = false,
      className,
    },
    ref,
  ) {
    return (
      <div ref={ref} className={cn('relative px-2.5 pb-2.5 pt-1', className)}>
        {/* Reply preview */}
        {replyPreview && <div className="mb-1.5">{replyPreview}</div>}

        {/* File preview */}
        {filePreview && <div className="mb-1.5">{filePreview}</div>}

        {/* Selector bar */}
        {selectors && <div className="mb-1">{selectors}</div>}

        {/* Input container */}
        <div className="relative">
          <div
            className={cn(
              'bubble-input flex flex-col overflow-hidden',
              'rounded-2xl transition-[box-shadow,border-color] duration-200',
              processing && 'input-processing-glow',
              elevated && 'chat-input-elevated',
            )}
          >
            {children}
          </div>
        </div>
      </div>
    )
  },
)
