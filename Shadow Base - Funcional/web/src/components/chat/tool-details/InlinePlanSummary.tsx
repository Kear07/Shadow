"use client";

import { useMemo, useCallback } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/design-system";
import type { ToolStep } from "@shadow/shared";
import { normalizeToolName } from "../utils";
import { PLAN_TOOL_NAMES } from "./constants";
import { safeParseJSON } from "./helpers";
import { usePlansStore } from "@/store/plansStore";
import { useChatStore } from "@/store/chatStore";
import {
  ClipboardList,
  ExternalLink,
  CircleDot,
} from "lucide-react";

// ─── Status badge styles ────────────────────────────────────────────
const STATUS_STYLES: Record<string, { bg: string; text: string; label: string }> = {
  draft:    { bg: "bg-muted/30", text: "text-muted-foreground", label: "Rascunho" },
  active:   { bg: "bg-info/10", text: "text-info", label: "Ativo" },
  done:     { bg: "bg-success/10", text: "text-success", label: "Concluído" },
  archived: { bg: "bg-warning/10", text: "text-warning", label: "Arquivado" },
};

const ACTION_LABELS: Record<string, string> = {
  create: "criou",
  update: "atualizou",
  get: "abriu",
  delete: "removeu",
};

interface PlanInfo {
  id: string;
  title: string;
  status: string;
  action: string;
  isExecuting: boolean;
}

/** Extract plan items from a "list" action result (array of PlanMeta). */
function extractPlanListItems(
  items: unknown[],
  seen: Set<string>,
  result: PlanInfo[],
  action: string,
): void {
  for (const p of items) {
    const item = p as Record<string, unknown>;
    const id = (item.id as string) || "";
    const title = (item.title as string) || "";
    const status = (item.status as string) || "";
    if (id && !seen.has(id)) {
      seen.add(id);
      result.push({ id, title: title || id, status, action, isExecuting: false });
    }
  }
}

/** Extract a single plan's info from parsed result or args. */
function extractSinglePlanInfo(
  parsed: unknown,
  args: Record<string, unknown> | undefined,
  seen: Set<string>,
  result: PlanInfo[],
  action: string,
  isExecuting: boolean,
): void {
  const obj = (parsed && typeof parsed === "object" && !Array.isArray(parsed))
    ? parsed as Record<string, unknown>
    : null;

  const id = (obj?.id as string) || (args?.id as string) || "";
  const title = (obj?.title as string) || (args?.title as string) || "";
  const status = (obj?.status as string) || (args?.status as string) || "";

  const key = id || title;
  if (key && !seen.has(key)) {
    seen.add(key);
    result.push({ id, title: title || id, status, action, isExecuting });
  }
}

/**
 * Verifica se uma lista de toolSteps contém alguma chamada de plans.
 */
export function hasPlanStep(toolSteps: ToolStep[] | undefined): boolean {
  if (!toolSteps || toolSteps.length === 0) return false;
  return toolSteps.some((s) => PLAN_TOOL_NAMES.has(normalizeToolName(s.toolName)));
}

/**
 * Resumo inline de planos — chips compactos mostrando planos afetados pela mensagem.
 *
 * Renderizado FORA do collapse de tools (mesmo padrão do InlineTodoSummary)
 * para que o usuário sempre veja quais planos foram tocados.
 *
 * Cada chip é clicável → abre o plano no overlay da sidebar.
 * Exibe spinner quando a tool ainda está executando.
 */
export function InlinePlanSummary({
  toolSteps,
}: Readonly<{
  toolSteps: ToolStep[];
}>) {
  const openPlan = usePlansStore((s) => s.openPlan);
  const setSidebarTab = useChatStore((s) => s.setSidebarTab);
  const sidebarOpen = useChatStore((s) => s.sidebarOpen);
  const toggleSidebar = useChatStore((s) => s.toggleSidebar);

  const handleOpenPlan = useCallback((planId: string) => {
    setSidebarTab("plans");
    if (!sidebarOpen) toggleSidebar();
    void openPlan(planId);
  }, [openPlan, setSidebarTab, sidebarOpen, toggleSidebar]);

  // Extrai referências únicas de planos a partir dos tool steps (deduplicadas por id)
  const plans = useMemo(() => {
    const seen = new Set<string>();
    const result: PlanInfo[] = [];

    for (const step of toolSteps) {
      if (!PLAN_TOOL_NAMES.has(normalizeToolName(step.toolName))) continue;

      const args = step.args;
      const action = (args?.action as string) || "unknown";
      const isExecuting = step.status === "running" && !step.result && !step.error;
      const parsed = safeParseJSON(step.result);

      // Ação "list" retorna array JSON de PlanMeta
      if (action === "list" && Array.isArray(parsed)) {
        extractPlanListItems(parsed, seen, result, action);
        continue;
      }

      // Ações de plano único (create/update/get/delete)
      extractSinglePlanInfo(parsed, args, seen, result, action, isExecuting);
    }

    return result;
  }, [toolSteps]);

  if (plans.length === 0) return null;

  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {plans.map((plan) => {
        const st = plan.status ? STATUS_STYLES[plan.status] || STATUS_STYLES.draft : null;
        const actionLabel = ACTION_LABELS[plan.action];

        return (
          <Button
            key={plan.id || plan.title}
            variant="ghost"
            onClick={() => plan.id && plan.action !== "delete" && handleOpenPlan(plan.id)}
            disabled={!plan.id || plan.isExecuting || plan.action === "delete"}
            className={cn(
              "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium h-auto",
              "border duration-150 select-none",
              plan.isExecuting
                ? "bg-muted/30 border-foreground/10 text-muted-foreground"
                : plan.action === "delete"
                  ? "bg-destructive/8 border-destructive/20 text-muted-foreground"
                  : "bg-primary/8 border-primary/25 text-primary/90 hover:bg-primary/15 hover:shadow-sm active:scale-[0.98] cursor-pointer",
            )}
          >
            {plan.isExecuting ? (
              <CircleDot className="h-3 w-3 shrink-0" />
            ) : (
              <ClipboardList className="h-3 w-3 shrink-0" />
            )}

            {/* Action verb + plan title */}
            <span className="truncate max-w-[200px]">
              {actionLabel && (
                <span className="text-muted-foreground/70 font-normal">{actionLabel} </span>
              )}
              {plan.title}
            </span>

            {/* Status badge */}
            {st && !plan.isExecuting && (
              <span className={cn(
                "inline-flex items-center rounded-full px-1.5 py-0.5 text-xs font-semibold leading-none shrink-0",
                st.bg, st.text,
              )}>
                {st.label}
              </span>
            )}

            {plan.id && !plan.isExecuting && plan.action !== "delete" && (
              <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-40" />
            )}
          </Button>
        );
      })}
    </div>
  );
}
