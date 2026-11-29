import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { ErrorBanner } from './ErrorBanner'
import { SearchInput } from './SearchInput'
import { Spinner } from './Spinner'
import { Tabs } from './Tabs'

/* ── Types ──────────────────────────────────────────────────────── */

export interface SettingsTabItem {
  /** Unique tab identifier */
  id: string
  /** Display label */
  label: string
  /** Optional icon before the label */
  icon?: ReactNode
  /** Optional badge rendered after the label */
  badge?: ReactNode
}

export interface SettingsPageLayoutProps {
  /** Maximum content width — "2xl" (672px), "4xl" (896px), or "full" */
  maxWidth?: '2xl' | '4xl' | 'full'

  /* ── Header ───────────────────────────────── */

  /** Page title */
  title?: string
  /** Subtitle text or node (counts, descriptions) */
  subtitle?: ReactNode
  /** Action buttons rendered in the header row */
  headerActions?: ReactNode

  /* ── Error ────────────────────────────────── */

  /** Error message shown as an ErrorBanner below the header */
  error?: string | null
  /** Dismiss handler for the error banner */
  onDismissError?: () => void

  /* ── Search ───────────────────────────────── */

  /** Controlled search value. Omit to hide search. */
  searchQuery?: string
  /** Search change handler */
  onSearchChange?: (value: string) => void
  /** Search clear handler */
  onSearchClear?: () => void
  /** Placeholder for the search input */
  searchPlaceholder?: string

  /* ── Tabs ─────────────────────────────────── */

  /** Tab definitions. Omit to hide tab bar. */
  tabs?: SettingsTabItem[]
  /** Currently active tab id */
  activeTab?: string
  /** Tab change handler */
  onTabChange?: (id: string) => void

  /* ── Loading ──────────────────────────────── */

  /** Show a centered loading spinner instead of children */
  loading?: boolean
  /** Loading message */
  loadingText?: string

  /* ── Content ──────────────────────────────── */

  children: ReactNode
  className?: string
}

/* ── Width map ──────────────────────────────────────────────────── */

const maxWidthStyles: Record<string, string> = {
  '2xl': 'max-w-2xl mx-auto',
  '4xl': 'max-w-4xl mx-auto',
  full: '',
}

/* ── Component ──────────────────────────────────────────────────── */

/**
 * Standardized settings page layout.
 * Renders header → error → search → tabs → loading/content in a consistent structure.
 * All sections are optional — omit props to skip them.
 */
export function SettingsPageLayout({
  maxWidth = 'full',
  title,
  subtitle,
  headerActions,
  error,
  onDismissError,
  searchQuery,
  onSearchChange,
  onSearchClear,
  searchPlaceholder,
  tabs,
  activeTab,
  onTabChange,
  loading,
  loadingText,
  children,
  className,
}: Readonly<SettingsPageLayoutProps>) {
  const hasHeader = title || subtitle || headerActions
  const hasSearch = searchQuery !== undefined && onSearchChange
  const hasTabs = tabs && tabs.length > 0

  return (
    <div className={cn('px-5 space-y-3', maxWidthStyles[maxWidth], className)}>
      {/* ── Header ──────────────────────────────── */}
      {hasHeader && (
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            {title && (
              <h3 className="text-xs font-semibold text-foreground">{title}</h3>
            )}
            {subtitle && (
              <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
            )}
          </div>
          {headerActions && (
            <div className="flex items-center gap-1.5 shrink-0">
              {headerActions}
            </div>
          )}
        </div>
      )}

      {/* ── Error ───────────────────────────────── */}
      {error && (
        <ErrorBanner message={error} onDismiss={onDismissError} />
      )}

      {/* ── Search ──────────────────────────────── */}
      {hasSearch && (
        <SearchInput
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          onClear={onSearchClear}
          placeholder={searchPlaceholder}
        />
      )}

      {/* ── Tabs ────────────────────────────────── */}
      {hasTabs && (
        <Tabs
          variant="underline"
          items={tabs.map((t) => ({
            id: t.id,
            label: t.label,
            icon: t.icon,
            badge: t.badge,
          }))}
          activeId={activeTab ?? tabs[0].id}
          onTabChange={(id) => onTabChange?.(id)}
        />
      )}

      {/* ── Content ─────────────────────────────── */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-12 gap-3">
          <Spinner size={20} />
          {loadingText && (
            <p className="text-xs text-muted-foreground">{loadingText}</p>
          )}
        </div>
      ) : (
        children
      )}
    </div>
  )
}
