"use client";

import { useMemo, useCallback } from "react";
import { cn } from "@/lib/utils";
import { Button, ToolResultToggle, ToolErrorBlock } from "@/design-system";
import { MarkdownLazy as MarkdownRenderer } from "@/components/MarkdownLazy";
import type { ToolStep } from "@shadow/shared";
import { GenericStepContent } from "./GenericStepContent";
import { safeParseJSON } from "./helpers";
import { usePlansStore } from "@/store/plansStore";
import { useChatStore } from "@/store/chatStore";
import {
  ClipboardList,
  BookOpen,
  Tag,
  Calendar,
  Clock,
  ExternalLink,
  CircleDot,
} from "lucide-react";

// ─── Status visual do plano ──────────────────────────────────────────
const PLAN_STATUS_STYLES: Record<string, { bg: string; text: string; label: string }> = {
  draft:    { bg: "bg-muted/30", text: "text-muted-foreground", label: "Rascunho" },
  active:   { bg: "bg-info/10", text: "text-info", label: "Ativo" },
  done:     { bg: "bg-success/10", text: "text-success", label: "Concluído" },
  archived: { bg: "bg-warning/10", text: "text-warning", label: "Arquivado" },
};

/**
 * Renderiza resultado de `plans` tool como card visual.
 * Mostra título, status, tags, datas, e ação (create/update/get/list/delete).
 */
export function PlanStepContent({ step }: Readonly<{ step: ToolStep }>) {
  const args = step.args;
  const action = (args?.action as string) || "unknown";

  // Navigation: open plan in sidebar overlay
  const openPlan = usePlansStore((s) => s.openPlan);
  const setSidebarTab = useChatStore((s) => s.setSidebarTab);
  const sidebarOpen = useChatStore((s) => s.sidebarOpen);
  const toggleSidebar = useChatStore((s) => s.toggleSidebar);

  const handleOpenPlan = useCallback((planId: string) => {
    setSidebarTab("plans");
    if (!sidebarOpen) toggleSidebar();
    void openPlan(planId);
  }, [openPlan, setSidebarTab, sidebarOpen, toggleSidebar]);

  // Parseia o resultado como JSON — backend agora retorna JSON puro pra todas as ações
  const parsed = useMemo(() => safeParseJSON(step.result), [step.result]);

  // Para "list" action, o result é um JSON array de PlanMeta
  const planList = useMemo(() => {
    if (action !== "list" || !Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>[];
  }, [action, parsed]);

  // Para ações de plano único (create/update/get/delete): objeto JSON direto
  const plan = !planList && parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? parsed as Record<string, unknown>
    : null;

  // Extrair metadados do plano
  const planData = plan ? {
    id: (plan.id as string) || "",
    title: (plan.title as string) || (args?.title as string) || "",
    status: (plan.status as string) || (args?.status as string) || "",
    tags: (plan.tags as string[]) || (args?.tags as string[]) || [],
    createdAt: (plan.createdAt as string) || "",
    updatedAt: (plan.updatedAt as string) || "",
    format: (plan.format as string) || "",
    content: (plan.content as string) || (args?.content as string) || "",
  } : null;

  const actionLabel: Record<string, string> = {
    create: "Plano criado",
    update: "Plano atualizado",
    get: "Plano carregado",
    list: "Planos listados",
    delete: "Plano removido",
  };

  const statusStyle = planData?.status ? PLAN_STATUS_STYLES[planData.status] || PLAN_STATUS_STYLES.draft : null;

  // Formatar data BR
  const formatDate = (iso: string) => {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleDateString("pt-BR", {
        day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
      });
    } catch { return iso; }
  };

  // Tool still executing — show loading state with known args
  const isExecuting = step.status === "running" && !step.result && !step.error;

  if (isExecuting) {
    const pendingTitle = (args?.title as string) || "";
    const pendingStatus = (args?.status as string) || "";
    const pendingSt = pendingStatus ? PLAN_STATUS_STYLES[pendingStatus] || PLAN_STATUS_STYLES.draft : null;

    return (
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <CircleDot className="h-3 w-3 text-primary/60 shrink-0" />
          <span className="text-xs font-medium text-foreground/80">
            {actionLabel[action] || `plans.${action}`}
            <span className="text-muted-foreground/50">...</span>
          </span>
        </div>

        {/* Preview card with known args while executing */}
        {(pendingTitle || action !== "list") && (
          <div className="rounded border border-foreground/8 bg-background/50 overflow-hidden animate-pulse">
            <div className="px-2 py-1.5 flex items-start gap-2">
              <BookOpen className="h-3 w-3 text-primary/30 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {pendingTitle ? (
                    <span className="text-xs font-semibold text-foreground/60 leading-snug">
                      {pendingTitle}
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground/40 italic">
                      Processando...
                    </span>
                  )}
                  {pendingSt && (
                    <span className={cn(
                      "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold leading-none opacity-60",
                      pendingSt.bg, pendingSt.text,
                    )}>
                      {pendingSt.label}
                    </span>
                  )}
                </div>
                {typeof args?.id === "string" && args.id && (
                  <code className="text-xs text-muted-foreground/30 font-mono mt-0.5 block truncate">
                    {args.id}
                  </code>
                )}
              </div>
            </div>
          </div>
        )}

        {/* List action: show a placeholder */}
        {action === "list" && !pendingTitle && (
          <div className="space-y-1">
            {[1, 2, 3].map((i) => (
              <div
                key={`plan-skeleton-${i}`}
                className="flex items-center gap-2 px-2 py-1.5 rounded border border-foreground/6 bg-background/30 animate-pulse"
              >
                <div className="h-3 w-3 rounded bg-muted-foreground/10 shrink-0" />
                <div className="h-3 flex-1 rounded bg-muted-foreground/10" />
                <div className="h-3 w-12 rounded bg-muted-foreground/10 shrink-0" />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Se não conseguiu parsear, fallback pro genérico
  if (!parsed && !step.result) {
    return <GenericStepContent step={step} />;
  }

  return (
    <div className="space-y-1.5">
      {/* Header: ação + ícone */}
      <div className="flex items-center gap-2">
        <ClipboardList className="h-3 w-3 text-primary/60 shrink-0" />
        <span className="text-xs font-medium text-foreground/80">
          {actionLabel[action] || `plans.${action}`}
        </span>
      </div>

      {/* Card do plano (para create/update/get/delete) */}
      {planData && planData.title && (
        <div className="rounded border border-foreground/8 bg-background/50 overflow-hidden">
          {/* Título + status */}
          <div className="px-2 py-1.5 flex items-start gap-2">
            <BookOpen className="h-3 w-3 text-primary/50 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-foreground leading-snug">
                  {planData.title}
                </span>
                {statusStyle && (
                  <span className={cn(
                    "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold leading-none",
                    statusStyle.bg, statusStyle.text,
                  )}>
                    {statusStyle.label}
                  </span>
                )}
              </div>

              {/* ID discreto */}
              {planData.id && (
                <code className="text-xs text-muted-foreground/40 font-mono mt-0.5 block truncate">
                  {planData.id}
                </code>
              )}
            </div>
          </div>

          {/* Tags */}
          {planData.tags && planData.tags.length > 0 && (
            <div className="px-3 pb-1.5 flex items-center gap-1 flex-wrap">
              <Tag className="h-2.5 w-2.5 text-muted-foreground/40 shrink-0" />
              {planData.tags.map((tag) => (
                <span key={tag} className="text-xs text-muted-foreground/60 bg-muted/50 rounded px-1.5 py-0.5 font-mono">
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* Datas */}
          {(planData.createdAt || planData.updatedAt) && (
            <div className="px-3 pb-2 flex items-center gap-3 text-xs text-muted-foreground/40">
              {planData.createdAt && (
                <span className="flex items-center gap-1">
                  <Calendar className="h-2.5 w-2.5" />
                  {formatDate(planData.createdAt)}
                </span>
              )}
              {planData.updatedAt && planData.updatedAt !== planData.createdAt && (
                <span className="flex items-center gap-1">
                  <Clock className="h-2.5 w-2.5" />
                  atualizado {formatDate(planData.updatedAt)}
                </span>
              )}
            </div>
          )}

          {/* Link to open plan in sidebar */}
          {planData.id && action !== "delete" && (
            <div className="px-3 pb-2">
              <Button
                variant="ghost"
                onClick={() => handleOpenPlan(planData.id)}
                className={cn(
                  "inline-flex items-center gap-1 text-xs font-medium h-auto p-0",
                  "text-primary/70 hover:text-primary",
                )}
              >
                <ExternalLink className="h-2.5 w-2.5" />
                Ver no painel
              </Button>
            </div>
          )}

          {/* Conteúdo do plano (colapsável) */}
          {planData.content && (
            <div className="border-t border-foreground/6">
              <ToolResultToggle label="Conteúdo">
                <div className="px-3 pb-2 text-xs">
                  <MarkdownRenderer content={planData.content.slice(0, 5000)} className="text-xs" />
                </div>
              </ToolResultToggle>
            </div>
          )}
        </div>
      )}

      {/* Lista de planos (para action=list) */}
      {planList && planList.length > 0 && (
        <div className="space-y-1">
          {planList.map((p, i) => {
            const st = PLAN_STATUS_STYLES[(p.status as string)] || PLAN_STATUS_STYLES.draft;
            const pId = p.id as string;
            return (
              <Button
                key={pId || i}
                variant="ghost"
                onClick={() => pId && handleOpenPlan(pId)}
                disabled={!pId}
                className={cn(
                  "flex items-center gap-2 px-2 py-1.5 rounded border border-foreground/6 bg-background/30 w-full text-left h-auto",
                  pId && "hover:bg-muted/30 hover:border-foreground/15 cursor-pointer",
                )}
              >
                <BookOpen className="h-3 w-3 text-primary/40 shrink-0" />
                <span className="text-xs font-medium text-foreground/80 truncate flex-1">
                  {(p.title as string) || pId || "Sem título"}
                </span>
                <span className={cn(
                  "inline-flex items-center rounded-full px-1.5 py-0.5 text-xs font-semibold leading-none shrink-0",
                  st.bg, st.text,
                )}>
                  {st.label}
                </span>
                {pId && <ExternalLink className="h-2.5 w-2.5 text-muted-foreground/30 shrink-0" />}
              </Button>
            );
          })}
        </div>
      )}

      {/* Lista vazia */}
      {planList && planList.length === 0 && (
        <div className="text-xs text-muted-foreground/60 italic px-1">
          Nenhum plano encontrado.
        </div>
      )}

      {/* Fallback: resultado cru se não conseguiu parsear como plano */}
      {!planData && !planList && step.result && (
        <pre className="border-l-2 border-border pl-2.5 text-muted-foreground overflow-x-auto max-h-48 font-mono text-xs whitespace-pre-wrap">
          {step.result.length > 2000 ? step.result.slice(0, 2000) + "\n... (truncado)" : step.result}
        </pre>
      )}

      {/* Erro */}
      {step.error && (
        <ToolErrorBlock>{step.error}</ToolErrorBlock>
      )}
    </div>
  );
}
