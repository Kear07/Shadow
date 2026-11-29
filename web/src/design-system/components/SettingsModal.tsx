'use client'

import { cn } from '@/lib/utils'
import { X } from 'lucide-react'
import { useRef, useState, useEffect, useCallback, type ReactNode } from 'react'
import { useEscapeKey } from '@/hooks/useEscapeKey'

interface SettingsModalProps {
  open: boolean
  onClose: () => void
  title: string
  /** Modal width — default 'md' */
  size?: 'sm' | 'md' | 'lg'
  /** Content body */
  children: ReactNode
  /** Footer actions (Cancel/Save buttons) */
  footer?: ReactNode
}

const sizeStyles = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
} as const

/**
 * Modal padronizado para settings — header com title+X, content, footer.
 * Usa animações de entrada/saída consistentes com Dialog.
 *
 * @example
 * <SettingsModal open={show} onClose={close} title="Criar skill"
 *   footer={<><Button variant="ghost" onClick={close}>Cancelar</Button><Button onClick={save}>Salvar</Button></>}
 * >
 *   <FormField label="Nome"><Input value={name} onChange={...} /></FormField>
 * </SettingsModal>
 */
export function SettingsModal({
  open,
  onClose,
  title,
  size = 'md',
  children,
  footer,
}: Readonly<SettingsModalProps>) {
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
          'relative bg-background rounded-lg ds-modal w-full mx-4',
          sizeStyles[size],
          closing ? 'dialog-content-exit' : 'dialog-content-enter',
        )}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <h3 className="text-xs font-semibold text-foreground">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors duration-fast"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="px-4 py-4 space-y-3">{children}</div>

        {/* Footer */}
        {footer && (
          <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-border">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
