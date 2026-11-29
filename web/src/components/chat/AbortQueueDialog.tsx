"use client";

/**
 * AbortQueueDialog — Dialog exibido ao clicar em "Parar" quando há fila de mensagens.
 *
 * Oferece 2 opções:
 * - "Pular esta" — cancela execução atual, continua com a próxima da fila
 * - "Cancelar tudo" — cancela execução + limpa fila inteira
 */

import { memo, useCallback, useEffect, useRef } from "react";
import { Button } from "@/design-system";
import { cn } from "@/lib/utils";
import { SkipForward, XCircle } from "lucide-react";

interface AbortQueueDialogProps {
  open: boolean;
  queueCount: number;
  onSkipCurrent: () => void;
  onAbortAll: () => void;
  onClose: () => void;
}

export const AbortQueueDialog = memo(function AbortQueueDialog({
  open,
  queueCount,
  onSkipCurrent,
  onAbortAll,
  onClose,
}: AbortQueueDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);

  // Fechar ao clicar fora
  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (dialogRef.current && !dialogRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };

    // Delay para não capturar o clique que abriu o dialog
    const timer = setTimeout(() => {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleEscape);
    }, 50);

    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open, onClose]);

  const handleSkip = useCallback(() => {
    onSkipCurrent();
    onClose();
  }, [onSkipCurrent, onClose]);

  const handleAbortAll = useCallback(() => {
    onAbortAll();
    onClose();
  }, [onAbortAll, onClose]);

  if (!open) return null;

  return (
    <div className="absolute bottom-full mb-1 right-3 z-50" ref={dialogRef}>
      <div
        aria-label={`${queueCount} mensagens na fila — opções de cancelamento`}
        className={cn(
          "bg-popover rounded-lg ds-modal",
          "p-1.5 w-56",
          "animate-in fade-in slide-in-from-bottom-2 duration-150",
        )}
      >
        {/* Header */}
        <div className="px-2.5 py-1.5 border-b border-border/50 mb-1">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-widest">
            {queueCount} na fila
          </p>
        </div>

        {/* Opção: Pular esta */}
        <Button
          type="button"
          variant="ghost"
          onClick={handleSkip}
          className={cn(
            "flex items-center gap-2.5 w-full px-2.5 py-2 h-auto rounded-lg justify-start",
            "text-sm text-foreground",
            "text-left",
          )}
        >
          <SkipForward className="h-4 w-4 text-primary shrink-0" />
          <div className="min-w-0">
            <p className="font-medium text-xs">Pular esta</p>
            <p className="text-xs text-muted-foreground leading-tight">
              Cancela a atual, continua a fila
            </p>
          </div>
        </Button>

        {/* Opção: Cancelar tudo */}
        <Button
          type="button"
          variant="ghost"
          onClick={handleAbortAll}
          className={cn(
            "flex items-center gap-2.5 w-full px-2.5 py-2 h-auto rounded-lg justify-start",
            "text-sm text-foreground hover:bg-destructive/10",
            "text-left",
          )}
        >
          <XCircle className="h-4 w-4 text-destructive shrink-0" />
          <div className="min-w-0">
            <p className="font-medium text-xs">Cancelar tudo</p>
            <p className="text-xs text-muted-foreground leading-tight">
              Para tudo e limpa a fila
            </p>
          </div>
        </Button>
      </div>
    </div>
  );
});
