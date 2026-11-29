'use client'

import { forwardRef } from 'react'
import { cn } from '@/lib/utils'
import type { LucideIcon } from 'lucide-react'
import { ChevronUp, ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'

type ChipColor = 'primary' | 'warning' | 'info' | 'muted'

interface SelectorChipProps {
  /** Lucide icon component */
  icon?: LucideIcon
  /** Ícone custom (ReactNode) — usado quando não é Lucide */
  iconNode?: ReactNode
  /** Label text */
  label?: string
  /** Active item count — shown as badge when > 0 */
  count?: number
  /** Forçar estado ativo (independente de count) */
  active?: boolean
  /** Color accent when active */
  color?: ChipColor
  /** Open state — rotates chevron */
  open?: boolean
  /** Show chevron arrow */
  showChevron?: boolean
  /** Direção do chevron */
  chevronDirection?: 'up' | 'down'
  onClick?: () => void
  className?: string
  title?: string
  'data-testid'?: string
}

const colorMap: Record<ChipColor, { active: string; idle: string; badge: string }> = {
  primary: {
    active: 'text-primary bg-primary/10 hover:bg-primary/15',
    idle: 'text-primary/40 bg-primary/5 hover:bg-primary/10 hover:text-primary/60',
    badge: 'bg-primary/20 text-primary',
  },
  warning: {
    active: 'text-warning bg-warning/10 hover:bg-warning/15',
    idle: 'text-warning/40 bg-warning/5 hover:bg-warning/10 hover:text-warning/60',
    badge: 'bg-warning/20 text-warning',
  },
  info: {
    active: 'text-info bg-info/10 hover:bg-info/15',
    idle: 'text-info/40 bg-info/5 hover:bg-info/10 hover:text-info/60',
    badge: 'bg-info/20 text-info',
  },
  muted: {
    active: 'text-foreground/80 bg-muted/30 hover:bg-muted/50',
    idle: 'text-muted-foreground/50 bg-muted/15 hover:bg-muted/30 hover:text-muted-foreground/70',
    badge: 'bg-muted text-foreground/70',
  },
}

/**
 * Chip compacto para SelectorBar — MCP, Skills, Thinking, Model, Directory.
 *
 * h-6, text-xs, padding mínimo.
 * Badge integrado com contagem. Chevron rotaciona com state.
 * Aceita LucideIcon ou ReactNode como ícone.
 */
export const SelectorChip = forwardRef<HTMLButtonElement, SelectorChipProps>(
  function SelectorChip(
    {
      icon: Icon,
      iconNode,
      label,
      count,
      active,
      color = 'muted',
      open = false,
      showChevron = true,
      chevronDirection = 'up',
      onClick,
      className,
      title,
      'data-testid': testId,
    },
    ref,
  ) {
    const isActive = active ?? (count != null && count > 0)
    const scheme = colorMap[color]
    const Chevron = chevronDirection === 'down' ? ChevronDown : ChevronUp

    return (
      <button
        ref={ref}
        type="button"
        data-testid={testId}
        onClick={onClick}
        title={title}
        className={cn(
          'inline-flex items-center gap-1 h-6 px-2 rounded-md',
          'text-xs font-medium whitespace-nowrap',
          'transition-colors duration-100',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
          isActive
            ? scheme.active
            : scheme.idle,
          className,
        )}
      >
        {Icon && <Icon className="h-2.5 w-2.5 shrink-0" />}
        {iconNode && <span className="shrink-0 flex items-center [&>*]:h-2.5 [&>*]:w-2.5">{iconNode}</span>}
        {label && <span className="truncate max-w-[160px]">{label}</span>}
        {isActive && count != null && count > 0 && (
          <span
            className={cn(
              'inline-flex items-center justify-center h-3.5 min-w-[14px] px-1',
              'rounded-full text-[10px] font-semibold leading-none',
              scheme.badge,
            )}
          >
            {count}
          </span>
        )}
        {showChevron && (
          <Chevron
            className={cn(
              'h-2 w-2 shrink-0 transition-transform duration-150',
              open && 'rotate-180',
            )}
          />
        )}
      </button>
    )
  },
)
