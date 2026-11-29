'use client';

import { IconButton } from './IconButton'
import { useState, useCallback, useEffect, useRef } from 'react';
import { useToastStore } from '@/store/toastStore';
import { cn } from '@/lib/utils';
import { X } from 'lucide-react';

const typeStyles: Record<string, string> = {
  success: 'border-success/30 bg-success/10 text-success',
  error: 'border-destructive/30 bg-destructive/10 text-destructive',
  info: 'border-info/30 bg-info/10 text-info',
  warning: 'border-warning/30 bg-warning/10 text-warning',
};

export function ToastContainer() {
  const { toasts, removeToast } = useToastStore();
  // IDs de toasts na fase de saída (animando out antes de remover)
  const [exitingIds, setExitingIds] = useState<Set<string>>(new Set());
  // Ref para evitar múltiplas chamadas de dismiss no mesmo toast
  const dismissingRef = useRef<Set<string>>(new Set());

  // Animar saída e depois remover do store
  const handleDismiss = useCallback((id: string) => {
    if (dismissingRef.current.has(id)) return;
    dismissingRef.current.add(id);
    setExitingIds((prev) => new Set(prev).add(id));
    // Esperar a animação terminar (200ms) e remover
    setTimeout(() => {
      removeToast(id);
      setExitingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      dismissingRef.current.delete(id);
    }, 200);
  }, [removeToast]);

  // Limpar exiting IDs quando toasts mudam (toast já removido pelo auto-dismiss)
  useEffect(() => {
    const toastIds = new Set(toasts.map((t) => t.id));
    setExitingIds((prev) => {
      const next = new Set<string>();
      for (const id of prev) {
        if (toastIds.has(id)) next.add(id);
      }
      return next.size !== prev.size ? next : prev;
    });
  }, [toasts]);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-30 flex flex-col gap-2">
      {toasts.map((toast) => {
        const isExiting = exitingIds.has(toast.id);
        return (
          <div
            key={toast.id}
            className={cn(
              'flex items-center gap-2 rounded-md border px-3 py-2 text-sm shadow-lg',
              typeStyles[toast.type],
              isExiting ? 'animate-toast-out' : 'animate-toast-in',
            )}
          >
            <span className="flex-1">{toast.message}</span>
            <IconButton variant="ghost" size="sm" onClick={() => handleDismiss(toast.id)} aria-label="Fechar" className="opacity-60 hover:opacity-100">
              <X className="h-3.5 w-3.5" />
            </IconButton>
          </div>
        );
      })}
    </div>
  );
}
