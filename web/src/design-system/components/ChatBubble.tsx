'use client'

import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

type BubbleVariant = 'assistant' | 'user'

interface ChatBubbleProps {
  /** Quem enviou */
  variant: BubbleVariant
  /** Conteúdo da bolha */
  children: ReactNode
  /** Última mensagem do grupo — canto do lado do avatar fica menor */
  isLastInGroup?: boolean
  /** Double-click handler (ex: copiar) */
  onDoubleClick?: (e: React.MouseEvent) => void
  /** Touch handler (ex: long press) */
  onTouchEnd?: (e: React.TouchEvent) => void
  /** Classe extra */
  className?: string
}

/**
 * Chat message bubble — DS component.
 *
 * Visual:
 * - All bubbles: rounded-xl
 * - Last in group: tail corner (rounded-bl-sm for assistant, rounded-br-sm for user)
 * - Uses .bubble / .bubble-user classes from globals.css for theme-aware colors
 */
export function ChatBubble({
  variant,
  children,
  isLastInGroup = true,
  onDoubleClick,
  onTouchEnd,
  className,
}: Readonly<ChatBubbleProps>) {
  return (
    <div
      onDoubleClick={onDoubleClick}
      onTouchEnd={onTouchEnd}
      className={cn(
        'relative group/bubble px-3 py-2 text-sm leading-relaxed cursor-default select-text rounded-xl',
        variant === 'user'
          ? cn('bubble-user', isLastInGroup && 'rounded-br-sm')
          : cn('bubble', isLastInGroup && 'rounded-bl-sm'),
        className,
      )}
    >
      {children}
    </div>
  )
}
