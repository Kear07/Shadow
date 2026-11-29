"use client";

import { cn } from "@/lib/utils";
import { X, Reply, Bot, User } from "lucide-react";
import { IconButton } from "@/design-system";

interface ReplyPreviewProps {
  /** Conteúdo da mensagem sendo respondida (truncado) */
  content: string;
  /** Role da mensagem original */
  role: "user" | "assistant";
  /** Callback para cancelar o reply */
  onCancel: () => void;
}

/**
 * Preview da mensagem sendo respondida, exibido como bolha elegante
 * acima da área de input. Estilo Liquid Glass com borda lateral colorida.
 */
export function ReplyPreview({ content, role, onCancel }: Readonly<ReplyPreviewProps>) {
  const truncated = content.length > 120 ? content.slice(0, 120) + "..." : content;
  const isUser = role === "user";

  return (
    <div className="animate-fade-in" data-testid="reply-preview">
      <div
        className={cn(
          "bubble rounded-xl px-3.5 py-2.5 flex items-start gap-2.5",
          "border-l-2",
          isUser ? "border-l-primary" : "border-l-muted-foreground",
        )}
      >
        {/* Avatar mini */}
        <div
          className={cn(
            "h-5 w-5 rounded-full flex items-center justify-center shrink-0 mt-0.5",
            isUser ? "bg-primary/15" : "bg-muted",
          )}
        >
          {isUser ? (
            <User className="h-2.5 w-2.5 text-primary/80" />
          ) : (
            <Bot className="h-2.5 w-2.5 text-muted-foreground" />
          )}
        </div>

        {/* Conteúdo */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 mb-0.5">
            <Reply className="h-2.5 w-2.5 text-muted-foreground/60" />
            <span
              className={cn(
                "text-xs font-semibold",
                isUser ? "text-primary/80" : "text-muted-foreground",
              )}
            >
              {isUser ? "Você" : "Shadow"}
            </span>
          </div>
          <p className="text-xs text-muted-foreground/80 leading-snug line-clamp-2">
            {truncated}
          </p>
        </div>

        {/* Botão fechar */}
        <IconButton
          onClick={onCancel}
          variant="ghost"
          size="sm"
          className="p-1 rounded-lg hover:bg-muted/50 text-muted-foreground/50 hover:text-foreground shrink-0"
          data-testid="reply-cancel-btn"
          title="Cancelar resposta"
          aria-label="Cancelar resposta"
        >
          <X className="h-3 w-3" />
        </IconButton>
      </div>
    </div>
  );
}
