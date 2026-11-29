'use client';

import { IconButton } from './IconButton'
import { cn } from '@/lib/utils';
import { useRef, useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useEscapeKey } from '@/hooks/useEscapeKey';
import { X } from 'lucide-react';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  fullBody?: boolean;
  /** Render via createPortal to document.body (escapes stacking contexts) */
  portal?: boolean;
  children: React.ReactNode;
  className?: string;
}

const sizeStyles: Record<string, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-3xl',
};

export function Dialog({ open, onClose, title, size = 'md', fullBody, portal, children, className }: DialogProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  // Controla se o dialog está montado (persiste durante animação de saída)
  const [mounted, setMounted] = useState(false);
  // Controla se estamos na fase de saída (exit animation)
  const [closing, setClosing] = useState(false);

  useEscapeKey(onClose, open);

  useEffect(() => {
    if (!open) return;
    setMounted(true);
    setClosing(false);
  }, [open]);

  useEffect(() => {
    if (open || !mounted) return;
    // Iniciar animação de saída
    setClosing(true);
  }, [open, mounted]);

  const handleAnimationEnd = useCallback(() => {
    if (closing) {
      setMounted(false);
      setClosing(false);
    }
  }, [closing]);

  if (!mounted) return null;

  const content = (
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
        role="dialog"
        aria-modal="true"
        className={cn(
          'bg-card rounded-lg ds-modal w-full',
          sizeStyles[size],
          closing ? 'dialog-content-exit' : 'dialog-content-enter',
          className,
        )}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <h2 className="text-sm font-medium text-foreground">{title}</h2>
          <IconButton variant="ghost" size="sm" onClick={onClose} aria-label="Fechar">
            <X className="h-4 w-4" />
          </IconButton>
        </div>
        <div className={cn(fullBody ? 'flex-1 min-h-0 flex flex-col' : 'p-4')}>{children}</div>
      </div>
    </div>
  );

  return portal ? createPortal(content, document.body) : content;
}
