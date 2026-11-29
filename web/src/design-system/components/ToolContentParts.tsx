'use client'

import { useState } from 'react'
import { cn } from '@/lib/utils'
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'

/* ── ToolResultToggle ─────────────────────────────────────────────── */

interface ToolResultToggleProps {
  children: ReactNode
  size?: string
  label?: string
  defaultOpen?: boolean
}

/**
 * Toggle pra resultados — inline, sem borda, apenas chevron + label.
 * Conteúdo expandido indentado com fonte mono menor.
 */
export function ToolResultToggle({
  children,
  size,
  label = 'Resultado',
  defaultOpen = false,
}: Readonly<ToolResultToggleProps>) {
  const [open, setOpen] = useState(defaultOpen)

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1 text-xs text-muted-foreground/70 hover:text-muted-foreground transition-colors"
      >
        <ChevronRight
          className={cn(
            'h-2 w-2 shrink-0 transition-transform duration-100',
            open && 'rotate-90',
          )}
        />
        <span className="text-primary/70 font-medium">{label}</span>
        {size && <span className="text-muted-foreground/40 text-xs font-mono">{size}</span>}
      </button>
      <div className="collapsible-wrapper" data-open={open}>
        <div className="collapsible-inner">
          <div className="mt-0.5">{children}</div>
        </div>
      </div>
    </div>
  )
}

/* ── ToolCodeBlock ────────────────────────────────────────────────── */

interface ToolCodeBlockProps {
  icon?: ReactNode
  caption?: string
  children: string
  maxLength?: number
}

/**
 * Bloco de código compacto — mono, fundo sutil, inline.
 */
export function ToolCodeBlock({
  icon,
  caption,
  children,
  maxLength = 500,
}: Readonly<ToolCodeBlockProps>) {
  const truncated = children.length > maxLength
    ? children.slice(0, maxLength) + '…'
    : children

  return (
    <div>
      {caption && (
        <span className="text-xs text-muted-foreground/40 block mb-0.5">{caption}</span>
      )}
      <div className="flex items-start gap-1.5">
        {icon && <div className="shrink-0 mt-px text-muted-foreground/40">{icon}</div>}
        <code className="text-xs text-foreground/70 font-mono break-all leading-normal">
          {truncated}
        </code>
      </div>
    </div>
  )
}

/* ── ToolQuote ────────────────────────────────────────────────────── */

interface ToolQuoteProps {
  children: ReactNode
  color?: 'default' | 'primary' | 'success' | 'warning' | 'destructive'
  maxHeight?: string
}

const quoteColors = {
  default: 'border-muted-foreground/20',
  primary: 'border-primary/20',
  success: 'border-success/20',
  warning: 'border-warning/20',
  destructive: 'border-destructive/20',
}

/**
 * Citação com borda esquerda fina — pra prompts e resultados markdown.
 */
export function ToolQuote({
  children,
  color = 'default',
  maxHeight = 'max-h-48',
}: Readonly<ToolQuoteProps>) {
  return (
    <div className={cn('border-l pl-2.5 py-1.5', quoteColors[color])}>
      <div className={cn('text-xs leading-relaxed overflow-y-auto', maxHeight)}>
        {children}
      </div>
    </div>
  )
}

/* ── ToolErrorBlock ───────────────────────────────────────────────── */

interface ToolErrorBlockProps {
  children: string
  label?: string
}

/**
 * Bloco de erro — sem header pesado, apenas label inline + texto vermelho.
 */
export function ToolErrorBlock({ children, label = 'Erro' }: Readonly<ToolErrorBlockProps>) {
  return (
    <div>
      <span className="text-destructive/80 font-semibold text-xs">{label}: </span>
      <pre className="mt-0.5 text-destructive/60 overflow-x-auto max-h-28 font-mono text-xs whitespace-pre-wrap leading-relaxed">
        {children}
      </pre>
    </div>
  )
}

/* ── ToolArgsBlock ────────────────────────────────────────────────── */

interface ToolArgsBlockProps {
  args: Record<string, unknown>
}

/**
 * JSON de argumentos — inline, sem container pesado.
 */
export function ToolArgsBlock({ args }: Readonly<ToolArgsBlockProps>) {
  const json = JSON.stringify(args, null, 2)

  return (
    <div>
      <span className="text-muted-foreground/50 font-medium text-xs">Argumentos:</span>
      <pre className="mt-0.5 text-muted-foreground/60 overflow-x-auto max-h-20 font-mono text-xs leading-relaxed">
        {json}
      </pre>
    </div>
  )
}
