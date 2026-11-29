"use client";

/**
 * QueuedMessageBubble — Exibe mensagens enfileiradas aguardando envio.
 *
 * Visual: estilo de mensagem do usuário com opacity reduzida,
 * badge "Na fila" e opção de remover da fila.
 */

import { memo, useCallback } from "react";
import { cn } from "@/lib/utils";
import { X, Clock } from "lucide-react";
import { IconButton } from "@/design-system";
import type { QueuedMessage } from "@/store/chatStore";

interface QueuedMessageBubbleProps {
  message: QueuedMessage;
  position: number; // 1-based position in queue
  onRemove: (messageId: string) => void;
}

export const QueuedMessageBubble = memo(function QueuedMessageBubble({
  message,
  position,
  onRemove,
}: QueuedMessageBubbleProps) {
  const handleRemove = useCallback(() => {
    onRemove(message.id);
  }, [message.id, onRemove]);

  // Truncar conteúdo longo para preview
  const preview = message.content.length > 200
    ? message.content.slice(0, 200).trim() + "…"
    : message.content;

  return (
    <div className="flex justify-end animate-message-enter-user">
      <div className="relative group max-w-[85%]">
        {/* Badge "Na fila" */}
        <div className="flex items-center gap-1.5 mb-1 justify-end">
          <Clock className="h-3 w-3 text-muted-foreground/60" />
          <span className="text-xs text-muted-foreground/60 font-medium">
            Na fila #{position}
          </span>
        </div>

        {/* Bolha da mensagem — estilo user com opacity reduzida */}
        <div
          className={cn(
            "rounded-xl rounded-br-md px-4 py-2.5",
            "bubble-user opacity-50",
            "transition-opacity duration-150 group-hover:opacity-70",
          )}
        >
          {/* Conteúdo */}
          <p className="text-sm whitespace-pre-wrap break-words">{preview}</p>

          {/* Attachments indicator */}
          {message.attachments && message.attachments.length > 0 && (
            <div className="flex items-center gap-1 mt-1.5 text-xs text-muted-foreground/50">
              <span>📎 {message.attachments.length} arquivo{message.attachments.length > 1 ? "s" : ""}</span>
            </div>
          )}
        </div>

        {/* Botão remover — aparece no hover e ao receber foco via teclado */}
        <IconButton
          onClick={handleRemove}
          variant="destructive"
          size="xs"
          className={cn(
            "absolute -top-1 -left-1 rounded-full",
            "bg-destructive/80 text-destructive-foreground",
            "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
            "focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-destructive",
            "hover:bg-destructive",
          )}
          title="Remover da fila"
          aria-label="Remover mensagem da fila"
        >
          <X className="h-3 w-3" />
        </IconButton>
      </div>
    </div>
  );
});
