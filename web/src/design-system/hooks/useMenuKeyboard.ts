import { useState, useCallback, useMemo, type KeyboardEvent } from 'react'

interface MenuKeyboardOptions {
  /** Total number of items */
  itemCount: number
  /** Callback when item is selected via Enter/Space */
  onSelect: (index: number) => void
  /** Callback when Escape is pressed */
  onClose?: () => void
  /** Navigation direction. Default: 'vertical' */
  orientation?: 'vertical' | 'horizontal'
  /** Enable looping at boundaries. Default: true */
  loop?: boolean
  /** Initial highlighted index. Default: -1 (nothing) */
  initialIndex?: number
}

interface MenuKeyboardResult {
  /** Currently highlighted index (-1 = nothing highlighted) */
  highlightedIndex: number
  /** Set highlighted index manually (e.g. on mouse enter) */
  setHighlightedIndex: (index: number) => void
  /** Spread on the list container */
  listProps: {
    role: 'menu'
    'aria-orientation': 'vertical' | 'horizontal'
    onKeyDown: (e: KeyboardEvent) => void
  }
  /** Get props for each item */
  getItemProps: (index: number) => {
    id: string
    role: 'menuitem'
    'aria-selected': boolean
    onMouseEnter: () => void
    onMouseLeave: () => void
  }
  /** Reset to initial state */
  reset: () => void
}

/**
 * useMenuKeyboard — arrow key navigation for menu lists.
 *
 * Implements roving highlight pattern:
 * - ArrowUp/Down (vertical) or ArrowLeft/Right (horizontal)
 * - Home/End for first/last
 * - Enter/Space to select
 * - Escape to close
 * - Mouse enter/leave to highlight
 *
 * @example
 * ```tsx
 * const { highlightedIndex, listProps, getItemProps } = useMenuKeyboard({
 *   itemCount: items.length,
 *   onSelect: (i) => handleSelect(items[i]),
 *   onClose: () => setOpen(false),
 * })
 *
 * <div {...listProps}>
 *   {items.map((item, i) => (
 *     <PopoverItem
 *       key={item.id}
 *       focused={highlightedIndex === i}
 *       {...getItemProps(i)}
 *     />
 *   ))}
 * </div>
 * ```
 */
export function useMenuKeyboard({
  itemCount,
  onSelect,
  onClose,
  orientation = 'vertical',
  loop = true,
  initialIndex = -1,
}: MenuKeyboardOptions): MenuKeyboardResult {
  const [highlightedIndex, setHighlightedIndex] = useState(initialIndex)

  const nextKey = orientation === 'vertical' ? 'ArrowDown' : 'ArrowRight'
  const prevKey = orientation === 'vertical' ? 'ArrowUp' : 'ArrowLeft'

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (itemCount === 0) return

      switch (e.key) {
        case nextKey: {
          e.preventDefault()
          setHighlightedIndex((prev) => {
            if (prev >= itemCount - 1) return loop ? 0 : prev
            return prev + 1
          })
          break
        }
        case prevKey: {
          e.preventDefault()
          setHighlightedIndex((prev) => {
            if (prev <= 0) return loop ? itemCount - 1 : 0
            return prev - 1
          })
          break
        }
        case 'Home': {
          e.preventDefault()
          setHighlightedIndex(0)
          break
        }
        case 'End': {
          e.preventDefault()
          setHighlightedIndex(itemCount - 1)
          break
        }
        case 'Enter':
        case ' ': {
          e.preventDefault()
          if (highlightedIndex >= 0 && highlightedIndex < itemCount) {
            onSelect(highlightedIndex)
          }
          break
        }
        case 'Escape': {
          e.preventDefault()
          e.stopPropagation()
          onClose?.()
          break
        }
      }
    },
    [itemCount, highlightedIndex, onSelect, onClose, nextKey, prevKey, loop],
  )

  const getItemProps = useCallback(
    (index: number) => ({
      id: `menu-item-${index}`,
      role: 'menuitem' as const,
      'aria-selected': highlightedIndex === index,
      onMouseEnter: () => setHighlightedIndex(index),
      onMouseLeave: () => setHighlightedIndex(-1),
    }),
    [highlightedIndex],
  )

  const reset = useCallback(() => setHighlightedIndex(initialIndex), [initialIndex])

  const listProps = useMemo(
    () => ({
      role: 'menu' as const,
      'aria-orientation': orientation,
      onKeyDown: handleKeyDown,
    }),
    [orientation, handleKeyDown],
  )

  return { highlightedIndex, setHighlightedIndex, listProps, getItemProps, reset }
}
