'use client'

import { cn } from '@/lib/utils'
import { useRef, useState, useLayoutEffect, type ReactNode } from 'react'

interface DropdownPanelProps {
  /** Título do header */
  title?: string
  /** Subtítulo / contagem */
  subtitle?: string
  /** Conteúdo do search (slot) */
  search?: ReactNode
  /** Conteúdo da lista (slot) */
  children: ReactNode
  /** Footer text */
  footer?: string
  /** Preferred direction. Auto-flips if not enough viewport space. */
  direction?: 'up' | 'down'
  /** Largura */
  width?: 'sm' | 'md' | 'lg'
  /** When true, skips absolute positioning (for portal + useDropdownPosition use) */
  portal?: boolean
  /** Classe extra */
  className?: string
}

const widthMap = {
  sm: 'w-72',
  md: 'w-80',
  lg: 'w-96',
  full: 'w-auto left-0 right-0',
}

/**
 * Container padrão para dropdowns de seleção (Skills, MCP, Models).
 *
 * Layout: header opcional → search opcional → lista scrollável → footer opcional.
 *
 * Auto-flip: when direction="down" but there's not enough space below,
 * automatically opens upward (and vice versa). Disabled when portal=true
 * (parent controls positioning via useDropdownPosition).
 */
export function DropdownPanel({
  title,
  subtitle,
  search,
  children,
  footer,
  direction = 'up',
  width = 'md',
  portal = false,
  className,
}: Readonly<DropdownPanelProps>) {
  const panelRef = useRef<HTMLDivElement>(null)
  const [resolvedDir, setResolvedDir] = useState(direction)

  // Auto-flip when not in portal mode
  useLayoutEffect(() => {
    if (portal) return
    const panel = panelRef.current
    if (!panel) return

    const parent = panel.offsetParent ?? panel.parentElement
    if (!parent) return

    const parentRect = parent.getBoundingClientRect()
    // Skip flip logic when we can't measure (e.g. jsdom, hidden elements)
    if (parentRect.width === 0 && parentRect.height === 0) {
      setResolvedDir(direction)
      return
    }

    const panelH = panel.offsetHeight
    const vh = window.innerHeight
    const margin = 8

    if (direction === 'down') {
      const spaceBelow = vh - parentRect.bottom - margin
      if (spaceBelow < panelH && parentRect.top > spaceBelow) {
        setResolvedDir('up')
        return
      }
    } else {
      const spaceAbove = parentRect.top - margin
      if (spaceAbove < panelH && (vh - parentRect.bottom) > spaceAbove) {
        setResolvedDir('down')
        return
      }
    }
    setResolvedDir(direction)
  }, [direction, portal])

  const dir = portal ? direction : resolvedDir

  return (
    <div
      ref={panelRef}
      className={cn(
        'rounded-lg bg-popover ds-popover z-[100] flex flex-col',
        'max-h-[520px] overflow-hidden',
        'animate-popover-in',
        widthMap[width],
        !portal && 'absolute',
        !portal && (dir === 'up' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'),
        className,
      )}
    >
      {/* Header */}
      {title && (
        <div className="px-3 py-2 border-b border-border/50 shrink-0">
          <h3 className="text-xs font-semibold text-foreground">{title}</h3>
          {subtitle && (
            <p className="text-xs text-muted-foreground/60 mt-0.5">{subtitle}</p>
          )}
        </div>
      )}

      {/* Search */}
      {search && (
        <div className="px-2 py-1.5 border-b border-border/50 shrink-0">
          {search}
        </div>
      )}

      {/* Lista scrollável */}
      <div className="flex-1 overflow-y-auto scrollbar-none p-1">
        {children}
      </div>

      {/* Footer */}
      {footer && (
        <div className="px-3 py-1.5 border-t border-border/50 shrink-0">
          <p className="text-xs text-muted-foreground/40">{footer}</p>
        </div>
      )}
    </div>
  )
}
