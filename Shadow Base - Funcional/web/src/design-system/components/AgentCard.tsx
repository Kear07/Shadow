'use client'

import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'
import { Pressable } from './Pressable'

type StatusRing = 'none' | 'error' | 'warning' | 'active' | 'busy'

interface AgentCardAvatarProps {
  /** URL da imagem do avatar */
  src?: string | null
  /** Emoji fallback */
  emoji?: string
  /** Nome pra alt text */
  name: string
  /** Status ring ao redor do avatar */
  status?: StatusRing
  /** Dot de status no canto inferior direito */
  statusDot?: ReactNode
  /** Size — number (px) or string with unit (e.g. "2rem") */
  size?: number | string
  className?: string
}

const ringStyles: Record<StatusRing, string> = {
  none: '',
  error: 'ring-2 ring-destructive/50',
  warning: 'ring-2 ring-warning/50',
  active: 'ring-2 ring-primary/40',
  busy: 'ring-2 ring-primary/40',
}

/**
 * Avatar de agente na sidebar — DS component.
 *
 * Círculo com imagem ou emoji, ring de status, dot no canto.
 */
export function AgentCardAvatar({
  src,
  emoji,
  name,
  status = 'none',
  statusDot,
  size = 36,
  className,
}: Readonly<AgentCardAvatarProps>) {
  const sizeVal = typeof size === 'number' ? `${size}px` : size
  const emojiFontSize = typeof size === 'number' ? `${size * 0.45}px` : `calc(${size} * 0.45)`

  return (
    <div className={cn('relative shrink-0', className)} style={{ width: sizeVal, height: sizeVal }}>
      {src ? (
        <img
          src={src}
          alt={name}
          className={cn(
            'w-full h-full rounded-full object-cover ring-1 ring-border/30',
            ringStyles[status],
          )}
        />
      ) : (
        <div
          className={cn(
            'w-full h-full rounded-full bg-muted flex items-center justify-center ring-1 ring-border/30',
            ringStyles[status],
          )}
          style={{ fontSize: emojiFontSize }}
        >
          {emoji ?? '🤖'}
        </div>
      )}
      {statusDot && (
        <div className="absolute bottom-0 right-0 translate-x-[45%] translate-y-[25%]">
          {statusDot}
        </div>
      )}
    </div>
  )
}

/* ── AgentCard ─────────────────────────────────────────────── */

interface AgentCardProps {
  /** Avatar slot */
  avatar: ReactNode
  /** Nome do agente */
  name: string
  /** Role/descrição ou status summary */
  subtitle?: ReactNode
  /** Ações à direita (pin, menu, new session) */
  trailing?: ReactNode
  /** Estado ativo (sessão atual pertence a esse agente) */
  active?: boolean
  /** Estado viewing (agente selecionado pra ver detalhes) */
  viewing?: boolean
  /** Click handler */
  onClick?: () => void
  /** Context menu */
  onContextMenu?: (e: React.MouseEvent) => void
  /** Classe extra */
  className?: string
  'data-testid'?: string
}

/**
 * Card de agente na sidebar — DS component.
 *
 * Layout: [avatar] [name + subtitle] [trailing actions]
 * Hover sutil, active/viewing com tint de primary.
 */
export function AgentCard({
  avatar,
  name,
  subtitle,
  trailing,
  active = false,
  viewing = false,
  onClick,
  onContextMenu,
  className,
  'data-testid': testId,
}: Readonly<AgentCardProps>) {
  return (
    <Pressable
      data-testid={testId}
      className={cn(
        'group flex items-center gap-2 rounded-lg',
        'transition-colors duration-100',
        'px-2 py-1.5',
        'hover:bg-muted/40',
        active && 'bg-primary/5',
        viewing && 'bg-primary/8 ring-1 ring-primary/20',
        className,
      )}
      onClick={onClick}
      onContextMenu={onContextMenu}
    >
      {avatar}
      <div className="flex-1 min-w-0">
        <span className="text-sm font-medium text-foreground truncate block leading-snug">
          {name}
        </span>
        {subtitle && (
          <div className="text-xs text-muted-foreground truncate leading-snug mt-px">
            {subtitle}
          </div>
        )}
      </div>
      {trailing && (
        <div className="shrink-0 flex items-center gap-0.5">
          {trailing}
        </div>
      )}
    </Pressable>
  )
}
