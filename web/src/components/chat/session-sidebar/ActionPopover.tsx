"use client";

import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { Pencil, Minimize2, Trash2 } from "lucide-react";
import { Button, IconButton } from "@/design-system";
import { useToastStore } from "@/store/toastStore";
import type { ActionPopoverProps } from "./types";

/**
 * Portal-based action popover (rename, compact, delete) that appears on session hover.
 */
export function ActionPopover({
  popoverSessionId,
  popoverPos,
  popoverRef,
  popoverCloseTimer,
  popoverTimer,
  confirmDeleteId,
  compactingSessionId,
  sessions,
  onCancelPopover,
  onCancelPopoverNow,
  onStartRename,
  onCompactSession,
  onSetCompactingSessionId,
  onRequestDelete,
  onConfirmDelete,
}: ActionPopoverProps) {
  return createPortal(
    <div
      ref={popoverRef}
      role="toolbar"
      className={cn(
        "fixed z-30",
        "flex items-center gap-1 px-1.5 py-1 rounded-lg",
        "bg-popover border border-border shadow-lg shadow-black/20",
        "animate-in fade-in slide-in-from-left-1 duration-150",
      )}
      style={{
        top: popoverPos.top,
        left: popoverPos.left,
        transform: "translateY(-50%)",
      }}
      onMouseEnter={() => {
        if (popoverCloseTimer.current) {
          clearTimeout(popoverCloseTimer.current);
          popoverCloseTimer.current = null;
        }
        if (popoverTimer.current) {
          clearTimeout(popoverTimer.current);
          popoverTimer.current = null;
        }
      }}
      onMouseLeave={onCancelPopover}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
    >
      {/* Botão renomear */}
      <IconButton
        variant="ghost"
        size="sm"
        onClick={(e) => {
          e.stopPropagation();
          const session = sessions.find((s) => s.id === popoverSessionId);
          if (session) {
            onStartRename(popoverSessionId, session.title);
          }
          onCancelPopoverNow();
        }}
        className="hover:bg-muted text-muted-foreground hover:text-foreground"
        aria-label="Renomear sessão"
      >
        <Pencil className="h-3.5 w-3.5" />
      </IconButton>

      {/* Botão compactar */}
      <IconButton
        variant="ghost"
        size="sm"
        onClick={async (e) => {
          e.stopPropagation();
          onSetCompactingSessionId(popoverSessionId);
          try {
            const success = await onCompactSession(popoverSessionId);
            useToastStore.getState().addToast({
              message: success ? "Sessão compactada!" : "Falha ao compactar sessão",
              type: success ? "success" : "error",
              duration: 3000,
            });
          } catch {
            useToastStore.getState().addToast({
              message: "Erro ao compactar sessão",
              type: "error",
              duration: 3000,
            });
          } finally {
            onSetCompactingSessionId(null);
          }
        }}
        disabled={compactingSessionId === popoverSessionId}
        className="hover:bg-muted text-muted-foreground hover:text-primary"
        title="Compactar sessão"
      >
        <Minimize2
          className={cn(
            "h-3.5 w-3.5",
            compactingSessionId === popoverSessionId && "animate-pulse",
          )}
        />
      </IconButton>

      {/* Botão deletar (com confirmação) */}
      {confirmDeleteId === popoverSessionId ? (
        <Button
          variant="destructive"
          onClick={(e) => {
            e.stopPropagation();
            onConfirmDelete(popoverSessionId);
            onCancelPopoverNow();
          }}
          className="px-2 py-1 rounded-md text-xs font-medium bg-destructive/15 text-destructive hover:bg-destructive/25 transition-colors animate-in fade-in duration-150"
        >
          Confirmar?
        </Button>
      ) : (
        <IconButton
          variant="destructive"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            onRequestDelete(popoverSessionId);
          }}
          className="hover:bg-muted text-muted-foreground hover:text-destructive"
          title="Deletar sessão"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </IconButton>
      )}
    </div>,
    document.body,
  );
}
