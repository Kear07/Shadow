"use client";

import { useEffect, useCallback } from "react";
import { cn } from "@/lib/utils";
import { usePlansStore } from "@/store/plansStore";
import { MarkdownLazy } from "@/components/MarkdownLazy";
import { ArrowLeft, Trash2, Calendar, Tag } from "lucide-react";
import type { Plan } from "@shadow/shared";
import { Button, IconButton } from "@/design-system";

// ─── Status styles ───────────────────────────────────────────────────
const STATUS_STYLES: Record<string, { dot: string; bg: string; text: string; label: string }> = {
  active:   { dot: "bg-success",  bg: "bg-success/20",  text: "text-success",  label: "Ativo" },
  draft:    { dot: "bg-warning", bg: "bg-warning/20", text: "text-warning", label: "Rascunho" },
  done:     { dot: "bg-info",   bg: "bg-info/20",   text: "text-info",   label: "Concluído" },
  archived: { dot: "bg-muted-foreground/50",   bg: "bg-muted/30",   text: "text-muted-foreground",   label: "Arquivado" },
};

function formatDate(dateStr: string): string {
  try {
    return new Date(dateStr).toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return dateStr;
  }
}

/**
 * PlanOverlay — renderiza um plano aberto por cima da área do chat.
 * Mesma cor de fundo do chat (opaco, não modal escuro).
 * Fecha com: botão "Voltar ao chat", Esc, ou click em sessão na sidebar.
 */
export function PlanOverlay({ plan, onClose }: Readonly<{ plan: Plan; onClose: () => void }>) {
  const deletePlan = usePlansStore((s) => s.deletePlan);

  // Esc fecha o overlay
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const handleDelete = useCallback(async () => {
    if (!confirm("Deletar este plano?")) return;
    await deletePlan(plan.id);
  }, [deletePlan, plan.id]);

  const style = STATUS_STYLES[plan.status] || STATUS_STYLES.draft;

  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-background">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-4 pt-3 pb-2.5 border-b border-border shrink-0">
        <div className="flex items-start gap-2.5 flex-1 min-w-0">
          {/* Botão Voltar — ação principal, sempre visível */}
          <Button
            onClick={onClose}
            variant="ghost"
            size="sm"
            className={cn(
              "flex items-center gap-1.5 px-2.5 py-1 rounded-lg shrink-0 h-auto",
              "text-xs font-medium text-muted-foreground",
              "hover:bg-muted hover:text-foreground",
            )}
            title="Voltar ao chat (Esc)"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Voltar</span>
          </Button>

          {/* Title + meta */}
          <div className="flex-1 min-w-0 pt-0.5">
            <div className="flex items-center gap-2 mb-1">
              <h2 className="text-sm font-semibold text-foreground truncate">
                {plan.title}
              </h2>
              <span className={cn("text-xs font-medium px-1.5 py-0.5 rounded-md shrink-0", style.bg, style.text)}>
                {style.label}
              </span>
            </div>

            {/* Meta: tags + dates */}
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              {plan.tags.length > 0 && (
                <span className="flex items-center gap-1">
                  <Tag className="h-2.5 w-2.5" />
                  {plan.tags.slice(0, 4).join(", ")}
                </span>
              )}
              <span className="flex items-center gap-1">
                <Calendar className="h-2.5 w-2.5" />
                {formatDate(plan.updatedAt)}
              </span>
            </div>
          </div>
        </div>

        {/* Delete action */}
        <div className="flex items-center shrink-0">
          <IconButton
            onClick={handleDelete}
            variant="destructive"
            size="md"
            className="p-1.5 rounded-md"
            title="Deletar plano"
            aria-label="Deletar plano"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </IconButton>
        </div>
      </div>

      {/* Content — markdown scroll */}
      <div className="flex-1 overflow-auto px-6 py-5">
        <div className="max-w-3xl mx-auto">
          <MarkdownLazy content={plan.content} />
        </div>
      </div>
    </div>
  );
}
