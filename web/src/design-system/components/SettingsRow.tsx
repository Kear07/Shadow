import React from 'react'
import { cn } from '@/lib/utils'
import { Toggle } from './Toggle'

interface SettingsRowBaseProps {
  /** Section label */
  label: string
  /** Optional description text below label */
  description?: string
  /** Optional icon before the label (covers SettingsToggle use case) */
  icon?: React.ComponentType<{ className?: string }>
  /** Additional class */
  className?: string
  /** Content (used when no toggle — e.g. select, slider) */
  children?: React.ReactNode
}

interface SettingsRowToggleProps extends SettingsRowBaseProps {
  /** Toggle state */
  checked: boolean
  /** Toggle callback */
  onChange: (checked: boolean) => void
  /** Disable the toggle */
  disabled?: boolean
}

/**
 * Standard settings row — label + description + optional toggle.
 *
 * Three modes:
 * - Toggle: `<SettingsRow label="..." checked={...} onChange={...} />`
 * - With icon: `<SettingsRow icon={Bell} label="..." checked={...} onChange={...} />`
 * - With content: `<SettingsRow label="..."><Select /></SettingsRow>`
 */
export function SettingsRow(props: SettingsRowToggleProps): React.JSX.Element
export function SettingsRow(props: SettingsRowBaseProps): React.JSX.Element
export function SettingsRow(
  props: SettingsRowBaseProps & Partial<SettingsRowToggleProps>,
) {
  const { label, description, icon: Icon, className, children, checked, onChange, disabled } = props
  const hasToggle = checked !== undefined && onChange !== undefined
  const isInteractive = hasToggle && !!Icon

  // Interaction props — only applied when row is clickable (icon + toggle mode)
  const interactionProps = isInteractive
    ? {
        onClick: () => onChange(!checked),
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onChange(!checked)
          }
        },
        tabIndex: 0,
        role: 'switch' as const,
        'aria-checked': checked,
        'aria-label': label,
      }
    : {}

  return (
    <div
      className={cn(
        'flex items-start justify-between gap-4 py-2',
        Icon && 'px-3 rounded-lg hover:bg-muted/30 transition-colors duration-fast cursor-pointer',
        className,
      )}
      {...interactionProps}
    >
      <div className={cn('flex gap-3', Icon && 'items-start')}>
        {Icon && <Icon className="h-3.5 w-3.5 text-muted-foreground mt-0.5 shrink-0" />}
        <div className="flex-1 min-w-0">
          <div className="text-xs font-medium text-foreground">
            {label}
          </div>
          {description && (
            <div className="mt-0.5 text-xs text-muted-foreground leading-relaxed">
              {description}
            </div>
          )}
        </div>
      </div>
      {hasToggle ? (
        <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
          <Toggle checked={checked} onChange={onChange} disabled={disabled} />
        </div>
      ) : (
        children && <div className="shrink-0">{children}</div>
      )}
    </div>
  )
}
