"use client";

/**
 * PendingCompressionDialog — Dialog exibido ao enviar mensagem enquanto imagens
 * ainda estão sendo comprimidas.
 *
 * Oferece 3 opções:
 * - "Aguardar" — fecha o dialog e deixa o usuário esperar a compressão terminar
 * - "Enviar sem as imagens" — remove as imagens pendentes e envia o restante
 * - "Cancelar" — fecha o dialog sem enviar
 */

import { memo, useCallback, useEffect, useRef } from "react";
import { Button } from "@/design-system";
import { cn } from "@/lib/utils";
import { Clock, ImageOff, X } from "lucide-react";

interface PendingCompressionDialogProps {
    open: boolean;
    pendingCount: number;
    onWait: () => void;
    onSendWithout: () => void;
    onClose: () => void;
}

export const PendingCompressionDialog = memo(function PendingCompressionDialog({
    open,
    pendingCount,
    onWait,
    onSendWithout,
    onClose,
}: PendingCompressionDialogProps) {
    const dialogRef = useRef<HTMLDivElement>(null);

    // Fechar ao clicar fora ou pressionar Escape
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

        // Delay to avoid capturing the click that opened the dialog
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

    const handleWait = useCallback(() => {
        onWait();
    }, [onWait]);

    const handleSendWithout = useCallback(() => {
        onSendWithout();
        onClose();
    }, [onSendWithout, onClose]);

    if (!open) return null;

    return (
        <div className="absolute bottom-full mb-1 right-3 z-50" ref={dialogRef}>
            <div
                aria-label={`${pendingCount} imagens sendo comprimidas — opções de envio`}
                className={cn(
                    "bg-popover rounded-lg ds-modal",
                    "p-1.5 w-64",
                    "animate-in fade-in slide-in-from-bottom-2 duration-150",
                )}
            >
                {/* Header */}
                <div className="px-2.5 py-1.5 border-b border-border/50 mb-1">
                    <p className="text-xs font-medium text-warning uppercase tracking-widest">
                        {pendingCount} {pendingCount === 1 ? "imagem comprimindo" : "imagens comprimindo"}
                    </p>
                </div>

                {/* Option: Wait */}
                <Button
                    type="button"
                    variant="ghost"
                    onClick={handleWait}
                    className={cn(
                        "flex items-center gap-2.5 w-full px-2.5 py-2 h-auto rounded-lg justify-start",
                        "text-sm text-foreground",
                        "text-left",
                    )}
                >
                    <Clock className="h-4 w-4 text-primary shrink-0" />
                    <div className="min-w-0">
                        <p className="font-medium text-xs">Aguardar</p>
                        <p className="text-xs text-muted-foreground leading-tight">
                            Esperar compressão terminar
                        </p>
                    </div>
                </Button>

                {/* Option: Send without images */}
                <Button
                    type="button"
                    variant="ghost"
                    onClick={handleSendWithout}
                    className={cn(
                        "flex items-center gap-2.5 w-full px-2.5 py-2 h-auto rounded-lg justify-start",
                        "text-sm text-foreground hover:bg-warning/10",
                        "text-left",
                    )}
                >
                    <ImageOff className="h-4 w-4 text-warning shrink-0" />
                    <div className="min-w-0">
                        <p className="font-medium text-xs">Enviar sem as imagens</p>
                        <p className="text-xs text-muted-foreground leading-tight">
                            Remove imagens pendentes e envia
                        </p>
                    </div>
                </Button>

                {/* Option: Cancel */}
                <Button
                    type="button"
                    variant="ghost"
                    onClick={onClose}
                    className={cn(
                        "flex items-center gap-2.5 w-full px-2.5 py-2 h-auto rounded-lg justify-start",
                        "text-sm text-foreground hover:bg-destructive/10",
                        "text-left",
                    )}
                >
                    <X className="h-4 w-4 text-destructive shrink-0" />
                    <div className="min-w-0">
                        <p className="font-medium text-xs">Cancelar</p>
                        <p className="text-xs text-muted-foreground leading-tight">
                            Fechar sem enviar
                        </p>
                    </div>
                </Button>
            </div>
        </div>
    );
});
