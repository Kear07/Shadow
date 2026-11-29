import { cn } from '@/lib/utils'
import { forwardRef, useEffect, useRef, type TextareaHTMLAttributes } from 'react'

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Auto-resize to fit content */
  autoResize?: boolean
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, autoResize = false, onChange, ...props }, ref) => {
    const internalRef = useRef<HTMLTextAreaElement | null>(null)

    const setRefs = (el: HTMLTextAreaElement | null) => {
      internalRef.current = el
      if (typeof ref === 'function') ref(el)
      else if (ref) ref.current = el
    }

    const resize = () => {
      const el = internalRef.current
      if (!el || !autoResize) return
      el.style.height = 'auto'
      el.style.height = `${el.scrollHeight}px`
    }

    useEffect(() => {
      resize()
    })

    return (
      <textarea
        ref={setRefs}
        className={cn(
          'w-full rounded-md border border-border bg-transparent px-3 py-2 text-sm text-foreground',
          'placeholder:text-muted-foreground',
          'transition-colors duration-normal',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
          'disabled:cursor-not-allowed disabled:opacity-50',
          autoResize && 'resize-none overflow-hidden',
          className,
        )}
        onChange={(e) => {
          onChange?.(e)
          resize()
        }}
        {...props}
      />
    )
  },
)

Textarea.displayName = 'Textarea'
