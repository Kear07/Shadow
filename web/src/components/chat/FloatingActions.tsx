"use client";

import { memo } from "react";
import { cn } from "@/lib/utils";
import { Copy, Check, Reply, Split, RefreshCw, Trash2, X } from "lucide-react";
import { IconButton } from "@/design-system";

interface FloatingActionsProps {
  /** Whether delete confirmation is active (forces visibility without hover). */
  confirmingDelete: boolean;
  /** Copy handler */
  onCopy: () => void;
  /** Whether the text was copied. */
  copied: boolean;
  /** Reply handler — if undefined, button is hidden. */
  onReply?: () => void;
  /** Regenerate handler — if undefined, button is hidden (assistant only). */
  onRegenerate?: () => void;
  /** Fork handler — if undefined, button is hidden (assistant only). */
  onFork?: () => void;
  /** Delete handler — if undefined, button is hidden. */
  onDelete?: () => void;
  /** Confirm delete handler */
  onConfirmDelete: () => void;
  /** Cancel delete handler */
  onCancelDelete: () => void;
}

/**
 * Floating message bubble actions — hover overlay with copy, reply, regenerate, fork, delete.
 */
export const FloatingActions = memo(function FloatingActions({
  confirmingDelete,
  onCopy,
  copied,
  onReply,
  onRegenerate,
  onFork,
  onDelete,
  onConfirmDelete,
  onCancelDelete,
}: FloatingActionsProps) {
  return (
    <div className={cn(
      "floating-actions absolute bottom-1.5 right-1.5 transition-opacity duration-150",
      "flex items-center gap-1 rounded-xl px-2 py-1 bg-popover/95 ds-elevated z-10",
      confirmingDelete ? "opacity-100" : "opacity-0 group-hover/bubble:opacity-100",
    )}>
      <IconButton
        data-testid="msg-copy-btn"
        onClick={onCopy}
        size="sm"
        className="p-1.5 rounded-lg"
        title={copied ? "Copiado!" : "Copiar mensagem"}
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-success" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
      </IconButton>
      {onReply && (
        <IconButton
          data-testid="msg-reply-btn"
          onClick={onReply}
          size="sm"
          className="p-1.5 rounded-lg"
          title="Responder"
        >
          <Reply className="h-3.5 w-3.5" />
        </IconButton>
      )}
      {onRegenerate && (
        <IconButton
          data-testid="msg-regenerate-btn"
          onClick={onRegenerate}
          size="sm"
          className="p-1.5 rounded-lg"
          title="Regenerar resposta"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </IconButton>
      )}
      {onFork && (
          <IconButton
              data-testid="msg-fork-btn"
              onClick={onFork}
              size="sm"
              className="p-1.5 rounded-lg"
              title="Derivar conversa a partir daqui"
          >
              <Split className="h-3.5 w-3.5" />
          </IconButton>
      )}
      {onDelete && !confirmingDelete && (
        <IconButton
          data-testid="msg-delete-btn"
          onClick={onDelete}
          variant="destructive"
          size="sm"
          className="p-1.5 rounded-lg"
          title="Deletar mensagem"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </IconButton>
      )}
      {confirmingDelete && (
        <>
          <span className="text-xs text-muted-foreground px-1">Deletar?</span>
          <IconButton
            onClick={onConfirmDelete}
            size="sm"
            className="p-1.5 rounded-lg text-destructive hover:bg-destructive/20"
            title="Confirmar"
          >
            <Check className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton
            onClick={onCancelDelete}
            size="sm"
            className="p-1.5 rounded-lg"
            title="Cancelar"
          >
            <X className="h-3.5 w-3.5" />
          </IconButton>
        </>
      )}
    </div>
  );
});

FloatingActions.displayName = "FloatingActions";
