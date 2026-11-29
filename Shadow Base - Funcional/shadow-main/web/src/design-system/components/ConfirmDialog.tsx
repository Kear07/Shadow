'use client'

import { cn } from '@/lib/utils'
import { useRef, useState, useEffect, useCallback } from 'react'
import { useEscapeKey } from '@/hooks/useEscapeKey'

interface ConfirmDialogProps {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: 'default' | 'destructive'
}

/**
 * Replaces window.confirm() with a styled dialog.
 * Matches existing Dialog animation patterns.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  variant = 'default',
}: Readonly<ConfirmDialogProps>) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(false)
  const [closing, setClosing] = useState(false)

  useEscapeKey(onClose, open)

  useEffect(() => {
    if (!open) return;
    setMounted(true)
    setClosing(false)
  }, [open])

  useEffect(() => {
    if (open || !mounted) return;
    setClosing(true)
  }, [open, mounted])

  const handleAnimationEnd = useCallback(() => {
    if (closing) {
      setMounted(false)
      setClosing(false)
    }
  }, [closing])

  if (!mounted) return null

  return (
    <div
      ref={overlayRef}
      role="presentation"
      className={cn(
        'fixed inset-0 z-50 flex items-center justify-center bg-black/50',
        closing ? 'dialog-overlay-exit' : 'dialog-overlay-enter',
      )}
      onClick={(e) => (e.target as unknown) === overlayRef.current && onClose()}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}
      onAnimationEnd={handleAnimationEnd}
    >
      <div
        className={cn(
          'bg-card rounded-lg ds-modal w-full max-w-sm p-4',
          closing ? 'dialog-content-exit' : 'dialog-content-enter',
        )}
      >
        <h2 className="text-sm font-medium text-foreground">{title}</h2>
        {description && (
          <p className="mt-1.5 text-xs text-muted-foreground">{description}</p>
        )}
        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className={cn(
              'h-8 px-3 rounded-md text-xs font-medium',
              'border border-border text-foreground',
              'hover:bg-muted transition-colors duration-fast',
              'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
            )}
          >
            {cancelLabel}
          </button>
          <button
            onClick={() => {
              onConfirm()
              onClose()
            }}
            className={cn(
              'h-8 px-3 rounded-md text-xs font-medium',
              'transition-colors duration-fast',
              'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
              variant === 'destructive'
                ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90'
                : 'bg-primary text-primary-foreground hover:bg-primary/90',
            )}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
