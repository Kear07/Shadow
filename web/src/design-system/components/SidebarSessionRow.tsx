'use client'

import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'
import { Pressable } from './Pressable'

interface SidebarSessionRowProps {
  /** Ícone de status à esquerda */
  statusIcon?: ReactNode
  /** Avatar pequeno (pra child sessions com agente) */
  avatar?: ReactNode
  /** Texto principal */
  title: string
  /** Subtexto (timestamp, status) */
  subtitle?: string
  /** Estado ativo */
  active?: boolean
  /** Não lida */
  unread?: boolean
  /** Trailing (badges, botões) */
  trailing?: ReactNode
  /** Click */
  onClick?: () => void
  /** Classe extra */
  className?: string
  'data-testid'?: string
}

/**
 * Row de sessão na sidebar — DS component.
 *
 * Compacto: py-1, text-xs, borda esquerda indicando sessão ativa.
 * Usado tanto pra sessões diretas quanto child sessions.
 */
export function SidebarSessionRow({
  statusIcon,
  avatar,
  title,
  subtitle,
  active = false,
  unread = false,
  trailing,
  onClick,
  className,
  'data-testid': testId,
}: Readonly<SidebarSessionRowProps>) {
  return (
    <Pressable
      data-testid={testId}
      className={cn(
        'group flex items-center gap-1.5 px-2 py-1 rounded-md',
        'transition-colors duration-100',
        'hover:bg-muted/30',
        active && 'bg-primary/10',
        className,
      )}
      onClick={onClick}
    >
      {/* Borda esquerda de sessão ativa */}
      <div
        className={cn(
          'w-0.5 self-stretch rounded-full shrink-0 transition-colors duration-100',
          active ? 'bg-primary' : 'bg-transparent',
        )}
      />

      {statusIcon && <div className="shrink-0 flex items-center">{statusIcon}</div>}
      {avatar && <div className="shrink-0">{avatar}</div>}

      <div className="flex-1 min-w-0">
        <p
          className={cn(
            'text-xs leading-snug truncate',
            active ? 'text-foreground font-medium' : 'text-muted-foreground',
            unread && 'font-semibold text-foreground',
          )}
        >
          {title}
        </p>
        {subtitle && (
          <p className="text-xs text-muted-foreground/60 leading-tight mt-px truncate">
            {subtitle}
          </p>
        )}
      </div>

      {trailing && (
        <div className="shrink-0 flex items-center gap-1">{trailing}</div>
      )}
    </Pressable>
  )
}
