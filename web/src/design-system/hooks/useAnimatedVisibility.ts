'use client'

import { useState, useEffect, useCallback, useRef } from 'react'

/**
 * Hook for animated mount/unmount — keeps element in DOM during exit animation.
 *
 * Returns:
 * - `mounted`: whether the element should be in the DOM
 * - `animating`: 'enter' | 'exit' | null — use for CSS class switching
 * - `show()` / `hide()` — trigger enter/exit
 *
 * Usage:
 * ```tsx
 * const { mounted, animating, show, hide } = useAnimatedVisibility({ duration: 150 })
 *
 * <div onMouseEnter={show} onMouseLeave={hide}>
 *   {mounted && (
 *     <div className={cn(
 *       animating === 'enter' && 'animate-tooltip-in',
 *       animating === 'exit' && 'animate-tooltip-out',
 *     )} />
 *   )}
 * </div>
 * ```
 */
export function useAnimatedVisibility({
  duration = 150,
  delay = 0,
}: {
  /** Exit animation duration (ms) — element stays mounted this long after hide() */
  duration?: number
  /** Delay before showing (ms) — useful for tooltips */
  delay?: number
} = {}) {
  const [mounted, setMounted] = useState(false)
  const [animating, setAnimating] = useState<'enter' | 'exit' | null>(null)
  const showTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const show = useCallback(() => {
    clearTimeout(hideTimer.current)
    clearTimeout(showTimer.current)

    if (delay > 0) {
      showTimer.current = setTimeout(() => {
        setMounted(true)
        setAnimating('enter')
      }, delay)
    } else {
      setMounted(true)
      setAnimating('enter')
    }
  }, [delay])

  const hide = useCallback(() => {
    clearTimeout(showTimer.current)
    clearTimeout(hideTimer.current)

    if (!mounted) return

    setAnimating('exit')
    hideTimer.current = setTimeout(() => {
      setMounted(false)
      setAnimating(null)
    }, duration)
  }, [mounted, duration])

  // Cleanup
  useEffect(() => () => {
    clearTimeout(showTimer.current)
    clearTimeout(hideTimer.current)
  }, [])

  return { mounted, animating, show, hide }
}
