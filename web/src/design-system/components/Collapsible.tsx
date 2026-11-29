'use client'

import { cn } from '@/lib/utils'
import { ChevronDown } from 'lucide-react'
import { useState, useEffect, useRef, type ReactNode } from 'react'

interface CollapsibleProps {
  /** Título da seção */
  title: string
  /** Ícone antes do título */
  icon?: React.ElementType
  /** Cor do ícone (className) */
  iconColor?: string
  /** Badge de contagem — total */
  count?: number
  /** Badge de contagem — ativos (em verde) */
  activeCount?: number
  /** Inicia aberto? (default true) */
  defaultOpen?: boolean
  /** Slot para ações à direita (ex: botão "Add") */
  action?: ReactNode
  /** Conteúdo colapsável */
  children: ReactNode
  /** Classes extras no container */
  className?: string
  /** data-testid */
  testId?: string
}

/**
 * Seção colapsável com chevron animado, título, contagem e slot de ação.
 * Estado gerenciado internamente. Usa grid 0fr→1fr para animação suave.
 *
 * Para colapso controlado externamente, use CollapsibleContent.
 */
export function Collapsible({
  title,
  icon: Icon,
  iconColor,
  count,
  activeCount,
  defaultOpen = true,
  action,
  children,
  className,
  testId,
}: Readonly<CollapsibleProps>) {
  const [open, setOpen] = useState(defaultOpen)

  const prevCountRef = useRef(count)
  useEffect(() => {
    if (count != null && prevCountRef.current === 0 && count > 0) {
      setOpen(true)
    }
    prevCountRef.current = count
  }, [count])

  return (
    <section data-testid={testId} className={cn('px-3', className)}>
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-2 py-1.5 group"
          aria-expanded={open}
        >
          <ChevronDown className={cn(
            'h-3.5 w-3.5 text-muted-foreground/60 group-hover:text-muted-foreground transition-transform duration-fast',
            !open && '-rotate-90',
          )} />
          {Icon && <Icon className={cn('h-3.5 w-3.5', iconColor)} />}
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70 group-hover:text-muted-foreground transition-colors duration-fast">
            {title}
          </span>
          {count != null && (
            <span className="text-xs text-muted-foreground/50">
              {activeCount != null && activeCount > 0 ? (
                <>
                  <span className="text-emerald-400/80">{activeCount}</span>
                  <span>/{count}</span>
                </>
              ) : (
                count
              )}
            </span>
          )}
        </button>
        {action}
      </div>
      <div
        className={cn(
          'grid transition-[grid-template-rows] duration-normal ease-default',
          open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
        )}
      >
        <div className="overflow-hidden">
          <div className="space-y-1.5 mt-1 px-1">
            {children}
          </div>
        </div>
      </div>
    </section>
  )
}

/* ── CollapsibleContent ──────────────────────────────────────────────
 * Controlled collapse panel — no header, no internal state.
 * Uses CSS grid 0fr/1fr trick for smooth height animation.
 * Driven by `open` prop from the parent.
 * ───────────────────────────────────────────────────────────────────── */

interface CollapsibleContentProps {
  /** Whether content is visible */
  open: boolean
  /** Content to collapse */
  children: ReactNode
  /** Extra classes on the outer grid wrapper */
  className?: string
}

/**
 * Animated collapse panel driven by external `open` state.
 * No header, no internal state — compose with SidebarGroupHeader or any trigger.
 *
 * Uses grid-template-rows 0fr → 1fr for smooth height animation with DS duration tokens.
 *
 * Usage:
 * ```tsx
 * <SidebarGroupHeader
 *   label="Em andamento"
 *   collapsed={!open}
 *   onClick={() => setOpen(v => !v)}
 * />
 * <CollapsibleContent open={open}>
 *   {items.map(i => <SessionRow key={i.id} ... />)}
 * </CollapsibleContent>
 * ```
 */
export function CollapsibleContent({ open, children, className }: Readonly<CollapsibleContentProps>) {
  return (
    <div
      className={cn(
        'grid transition-[grid-template-rows] duration-normal ease-default',
        open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
        className,
      )}
    >
      <div className="overflow-hidden">
        <div className="p-0.5">
          {children}
        </div>
      </div>
    </div>
  )
}

