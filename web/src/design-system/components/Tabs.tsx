import { cn } from '@/lib/utils'

interface TabItem {
  id: string
  label: string
  icon?: React.ReactNode
  badge?: React.ReactNode
}

interface TabsProps {
  /** Tab definitions */
  items: TabItem[]
  /** Currently active tab id */
  activeId: string
  /** Callback when tab changes */
  onTabChange: (id: string) => void
  /** Visual variant:
   *  - "pill" (default) — bg highlight, rounded, for toolbars/dialogs
   *  - "underline" — border-bottom indicator, for installed/available tabs
   */
  variant?: 'pill' | 'underline'
  /** Orientation (default horizontal) */
  orientation?: 'horizontal' | 'vertical'
  /** Additional class for the tab list */
  className?: string
}

const wrapperStyles = {
  pill: {
    horizontal: 'flex items-center gap-1',
    vertical: 'flex flex-col gap-0.5',
  },
  underline: {
    horizontal: 'flex border-b border-border',
    vertical: 'flex flex-col border-r border-border',
  },
} as const

/**
 * Accessible tab navigation with pill and underline variants.
 * Keyboard: Arrow keys + Home/End.
 *
 * - `<Tabs variant="pill" />` — settings dialog sidebar, agent tabs
 * - `<Tabs variant="underline" />` — installed/available sub-tabs (Skills, Plugins)
 */
export function Tabs({
  items,
  activeId,
  onTabChange,
  variant = 'pill',
  orientation = 'horizontal',
  className,
}: Readonly<TabsProps>) {
  const isVertical = orientation === 'vertical'

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const nextKey = isVertical ? 'ArrowDown' : 'ArrowRight'
    const prevKey = isVertical ? 'ArrowUp' : 'ArrowLeft'

    let nextIdx: number
    if (e.key === nextKey) nextIdx = (idx + 1) % items.length
    else if (e.key === prevKey) nextIdx = (idx - 1 + items.length) % items.length
    else if (e.key === 'Home') nextIdx = 0
    else if (e.key === 'End') nextIdx = items.length - 1
    else return

    e.preventDefault()
    onTabChange(items[nextIdx].id)
    const btn = (e.currentTarget as HTMLElement)
      .parentElement?.children[nextIdx] as HTMLElement | undefined
    btn?.focus()
  }

  return (
    <div
      role="tablist"
      aria-orientation={orientation}
      className={cn(
        wrapperStyles[variant][isVertical ? 'vertical' : 'horizontal'],
        className,
      )}
    >
      {items.map((item, idx) => {
        const isActive = item.id === activeId
        return (
          <button
            key={item.id}
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onTabChange(item.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              'flex items-center gap-1.5 text-xs font-medium transition-colors duration-fast',
              'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
              variant === 'pill' && 'px-3 py-1.5 rounded-md',
              variant === 'pill' && isActive && 'bg-accent text-foreground',
              variant === 'pill' && !isActive && 'text-muted-foreground hover:text-foreground hover:bg-muted/50',
              variant === 'underline' && 'px-3 py-2',
              variant === 'underline' && isActive && 'text-foreground border-b-2 border-primary',
              variant === 'underline' && !isActive && 'text-muted-foreground hover:text-foreground',
            )}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge}
          </button>
        )
      })}
    </div>
  )
}
