import { cn } from '@/lib/utils'

interface PopoverSectionProps {
  /** Section label */
  label?: string
  /** Children items */
  children: React.ReactNode
  /** Show a top divider line above the section */
  divider?: boolean
  className?: string
}

/**
 * Section grouping inside PopoverPanel.
 *
 * Label is uppercase tracking-wider, muted — acts as a category header.
 * Use `divider` to add a separator above this section.
 *
 * @example
 * <PopoverSection label="Modelos rápidos">
 *   <PopoverItem ... />
 * </PopoverSection>
 * <PopoverSection label="Experimental" divider>
 *   <PopoverItem ... />
 * </PopoverSection>
 */
export function PopoverSection({
  label,
  children,
  divider = false,
  className,
}: Readonly<PopoverSectionProps>) {
  return (
    <div className={cn('py-0.5', divider && 'mt-1 pt-1 border-t border-border/50', className)}>
      {label && (
        <div className="px-3 py-1 text-xs font-semibold text-muted-foreground/50 uppercase tracking-wider select-none">
          {label}
        </div>
      )}
      {children}
    </div>
  )
}
