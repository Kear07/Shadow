'use client'

import { cn } from '@/lib/utils'
import { Check, Copy } from 'lucide-react'
import { useState, useCallback, useRef } from 'react'

interface CopyButtonProps {
  /** Texto a copiar */
  value: string
  /** Duração do feedback visual em ms (default 2000) */
  feedbackMs?: number
  /** Tamanho do ícone */
  size?: 'xs' | 'sm' | 'md'
  className?: string
}

const sizeStyles = {
  xs: 'h-5 w-5 [&_svg]:h-3 [&_svg]:w-3',
  sm: 'h-6 w-6 [&_svg]:h-3.5 [&_svg]:w-3.5',
  md: 'h-7 w-7 [&_svg]:h-4 [&_svg]:w-4',
} as const

/**
 * Botão de copiar para clipboard com feedback visual (Copy → Check).
 */
export function CopyButton({
  value,
  feedbackMs = 2000,
  size = 'sm',
  className,
}: Readonly<CopyButtonProps>) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const handleCopy = useCallback(() => {
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(true)
      clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setCopied(false), feedbackMs)
    })
  }, [value, feedbackMs])

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={cn(
        'inline-flex items-center justify-center shrink-0 rounded-md',
        'transition-colors duration-fast',
        'text-muted-foreground hover:text-foreground hover:bg-muted/50',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        sizeStyles[size],
        copied && 'text-success hover:text-success',
        className,
      )}
      aria-label={copied ? 'Copiado' : 'Copiar'}
    >
      {copied ? <Check /> : <Copy />}
    </button>
  )
}
