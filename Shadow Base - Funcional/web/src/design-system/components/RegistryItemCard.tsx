import { cn } from '@/lib/utils'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { IconButton } from './IconButton'
import { Toggle } from './Toggle'
import type { ReactNode } from 'react'

interface RegistryItemCardProps {
  /** Icon slot (rendered inside h-8 w-8 bg-primary/10 box) */
  icon: ReactNode
  /** Item name */
  title: string
  /** Short description */
  description?: string
  /** Badges after title (version, source, status, update) */
  badges?: ReactNode
  /** Is enabled/active */
  enabled: boolean
  /** Toggle callback */
  onToggle: () => void
  /** Toggle disabled */
  toggleDisabled?: boolean
  /** Is expanded */
  expanded: boolean
  /** Toggle expand */
  onToggleExpand: () => void
  /** Has update available — highlights card border */
  hasUpdate?: boolean
  /** Update action (rendered before toggle) */
  updateAction?: ReactNode
  /** Extra actions between update and toggle (e.g., open plugin button) */
  extraActions?: ReactNode
  /** Progress bar (install/update) — rendered below header row */
  progress?: ReactNode
  /** Expanded content (metadata, settings, uninstall) */
  children?: ReactNode
  className?: string
}

export function RegistryItemCard({
  icon,
  title,
  description,
  badges,
  enabled,
  onToggle,
  toggleDisabled,
  expanded,
  onToggleExpand,
  hasUpdate,
  updateAction,
  extraActions,
  progress,
  children,
  className,
}: Readonly<RegistryItemCardProps>) {
  return (
    <div className={cn(
      "border rounded-lg transition-colors duration-fast",
      enabled ? "border-border bg-card" : "border-border/50 bg-muted/5 opacity-70",
      hasUpdate && enabled && "border-primary/30",
      className,
    )}>
      {/* Header row */}
      <div className="flex items-center gap-3 px-3 py-2.5">
        {/* Expand chevron */}
        <IconButton
          variant="ghost"
          size="xs"
          onClick={onToggleExpand}
          aria-label={expanded ? "Recolher" : "Expandir"}
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
          )}
        </IconButton>

        {/* Icon */}
        <div className="h-8 w-8 rounded-md bg-primary/10 flex items-center justify-center shrink-0 overflow-hidden">
          {icon}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium truncate">{title}</span>
            {badges}
          </div>
          {description && (
            <p className="text-xs text-muted-foreground line-clamp-2">{description}</p>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {updateAction}
          {extraActions}
          <Toggle
            checked={enabled}
            onChange={onToggle}
            disabled={toggleDisabled}
          />
        </div>
      </div>

      {/* Progress (install/update) */}
      {progress}

      {/* Expanded content */}
      {expanded && (
        <div className="border-t border-border px-3 py-3 space-y-4">
          {children}
        </div>
      )}
    </div>
  )
}

export type { RegistryItemCardProps }
