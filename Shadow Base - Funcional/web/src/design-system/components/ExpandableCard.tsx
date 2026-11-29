import { cn } from '@/lib/utils'
import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { Pressable } from './Pressable'

interface ExpandableCardProps {
  /** Ícone do item */
  icon?: ReactNode
  /** Título principal */
  title: string
  /** Descrição curta (truncada) */
  description?: string
  /** Badges ao lado do título (version, status, etc.) */
  badges?: ReactNode
  /** Ação do lado direito (toggle, button) */
  action?: ReactNode
  /** Está expandido? */
  expanded: boolean
  /** Callback de toggle expand */
  onToggle: () => void
  /** Conteúdo expandido */
  children?: ReactNode
  /** Disabled state */
  disabled?: boolean
  className?: string
}

/**
 * Card expansível para listas de itens (plugins, skills, MCP servers, connectors).
 * Usa grid 0fr→1fr para animação suave de expand/collapse.
 *
 * @example
 * <ExpandableCard
 *   icon={<Puzzle className="h-4 w-4 text-primary" />}
 *   title="My Plugin"
 *   description="Does amazing things"
 *   badges={<Badge>v1.0.0</Badge>}
 *   action={<Toggle checked={enabled} onChange={toggle} />}
 *   expanded={open}
 *   onToggle={() => setOpen(!open)}
 * >
 *   <div>Expanded content here</div>
 * </ExpandableCard>
 */
export function ExpandableCard({
  icon,
  title,
  description,
  badges,
  action,
  expanded,
  onToggle,
  children,
  disabled = false,
  className,
}: Readonly<ExpandableCardProps>) {
  return (
    <div
      className={cn(
        'border rounded-lg transition-colors duration-fast',
        disabled
          ? 'border-border/50 bg-muted/5 opacity-70'
          : 'border-border bg-card',
        className,
      )}
    >
      {/* Header row */}
      <div className="flex items-center gap-3 px-3 py-2.5">
        <button
          type="button"
          onClick={onToggle}
          className="p-0.5 hover:bg-muted rounded transition-colors duration-fast shrink-0"
          aria-expanded={expanded}
        >
          <ChevronDown className={cn(
            'h-3.5 w-3.5 text-muted-foreground transition-transform duration-fast',
            !expanded && '-rotate-90',
          )} />
        </button>

        {icon && (
          <div className="h-8 w-8 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
            {icon}
          </div>
        )}

        <Pressable className="flex-1 min-w-0" onClick={onToggle}>
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium truncate">{title}</span>
            {badges}
          </div>
          {description && (
            <p className="text-xs text-muted-foreground truncate">{description}</p>
          )}
        </Pressable>

        {action && (
          <div role="toolbar" className="shrink-0" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
            {action}
          </div>
        )}
      </div>

      {/* Expanded content — animated via grid 0fr/1fr */}
      {children && (
        <div
          className={cn(
            'grid transition-[grid-template-rows] duration-normal ease-default',
            expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
          )}
        >
          <div className="overflow-hidden">
            <div className="border-t border-border px-3 py-3 space-y-3">
              {children}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
