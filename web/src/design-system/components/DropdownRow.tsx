'use client'

import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

interface DropdownRowProps {
  /** Ícone à esquerda (Lucide ou ReactNode) */
  icon?: ReactNode
  /** Texto principal */
  label: string
  /** Texto secundário abaixo do label */
  description?: string
  /** Conteúdo à direita (toggle, badge, check, etc) */
  trailing?: ReactNode
  /** Estado ativo — destaque sutil no bg */
  active?: boolean
  /** Estado selecionado por teclado — destaque mais forte (bg-primary/10) */
  selected?: boolean
  /** Cor do ícone container quando ativo */
  activeColor?: string
  /** Cor do ícone container quando inativo */
  inactiveColor?: string
  /** Clique na row inteira */
  onClick?: () => void
  /** Mouse down (preventDefault para não perder foco do input) */
  onMouseDown?: (e: React.MouseEvent) => void
  /** Mouse enter (para keyboard nav hover tracking) */
  onMouseEnter?: () => void
  /** Classe extra no container */
  className?: string
  title?: string
  /** ARIA role override */
  role?: string
  /** ARIA selected */
  'aria-selected'?: boolean
  /** data-selected for scroll-into-view queries */
  'data-selected'?: boolean
}

/**
 * Row padronizada para dropdowns de seleção (Skills, MCP, Models).
 *
 * Compacta: py-1.5, icon h-4, label text-sm, description text-xs.
 * Mesmo tamanho visual do ModelSelector.
 */
export function DropdownRow({
  icon,
  label,
  description,
  trailing,
  active = false,
  selected = false,
  className,
  onClick,
  onMouseDown,
  onMouseEnter,
  title,
  role,
  'aria-selected': ariaSelected,
  'data-selected': dataSelected,
}: Readonly<DropdownRowProps>) {
  const Wrapper = onClick || onMouseDown ? 'button' : 'div'

  return (
    <Wrapper
      type={onClick || onMouseDown ? 'button' : undefined}
      onClick={onClick}
      onMouseDown={onMouseDown}
      onMouseEnter={onMouseEnter}
      role={role}
      aria-selected={ariaSelected}
      data-selected={dataSelected}
      title={title}
      className={cn(
        'flex items-center gap-2.5 w-full px-2.5 py-1.5 rounded-md text-left',
        'hover:bg-muted/50 transition-colors duration-100 group',
        selected && 'bg-primary/10',
        active && !selected && 'bg-primary/5',
        (onClick || onMouseDown) && 'cursor-pointer',
        className,
      )}
    >
      {/* Ícone */}
      {icon && (
        <div className="shrink-0 flex items-center justify-center h-4 w-4 text-muted-foreground/60">
          {icon}
        </div>
      )}

      {/* Conteúdo */}
      <div className="flex-1 min-w-0">
        <span className="text-sm font-medium text-foreground block truncate leading-snug">
          {label}
        </span>
        {description && (
          <p className="text-xs text-muted-foreground/50 truncate leading-tight mt-0.5">
            {description}
          </p>
        )}
      </div>

      {/* Trailing (toggle, badge, etc) */}
      {trailing && (
        <div role="toolbar" className="shrink-0 flex items-center gap-1.5" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          {trailing}
        </div>
      )}
    </Wrapper>
  )
}
