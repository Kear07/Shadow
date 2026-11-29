"use client";

import { useCallback, useMemo, useState } from "react";
import { FileText } from "lucide-react";
import { SearchInput, SidebarGroupHeader, PlanRow, SidebarFooter, EmptyState, ResizeHandle, Spinner } from "@/design-system";
import type { PlanMeta } from "@shadow/shared";
import { PLAN_STATUS_CONFIG } from "./constants";
import { filterPlans, groupPlansByStatus, sortGroupEntries } from "./plans-utils";
import { formatPlanDate } from "./utils";

/**
 * Conteúdo da tab "Planos" na sidebar.
 * Lista agrupada por status com busca, highlight de novos, e seleção.
 */
export function PlansTabContent({
  plans,
  activePlan,
  plansLoading,
  newPlanId,
  searchQuery,
  onSearchChange,
  onOpenPlan,
  listHeightVh,
  handleHeightMouseDown,
}: Readonly<{
  plans: PlanMeta[];
  activePlan: { id: string } | null;
  plansLoading: boolean;
  newPlanId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenPlan: (id: string) => void;
  listHeightVh: number;
  handleHeightMouseDown: (e: React.MouseEvent) => void;
}>) {
  // Busca, agrupamento e ordenação
  const filtered = filterPlans(plans, searchQuery);
  const grouped = useMemo(() => groupPlansByStatus(filtered), [filtered]);
  const sortedGroups = useMemo(() => sortGroupEntries(grouped), [grouped]);

  // Collapsed groups (done e archived colapsam por default)
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    new Set(["done", "archived"]),
  );
  const toggleGroup = useCallback((group: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  }, []);

  return (
    <>
      {/* Barra de busca — planos */}
      <div className="px-2 pt-2 pb-1 shrink-0">
        <SearchInput
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          onClear={() => onSearchChange("")}
          placeholder="Buscar planos..."
          compact
          ghost
        />
      </div>

      {/* Lista de planos */}
      <div
        className="overflow-y-auto overscroll-contain shrink-0 sidebar-scroll"
        style={{ maxHeight: `${listHeightVh * 100}vh` }}
      >
        {(() => {
          if (plansLoading && plans.length === 0) {
            return (
              <div className="flex items-center justify-center py-6">
                <Spinner size={16} />
              </div>
            );
          }
          if (filtered.length === 0) {
            return (
              <EmptyState
                icon={FileText}
                title={searchQuery.trim() ? "Nenhum plano encontrado." : "Nenhum plano ainda."}
                className="py-6"
              />
            );
          }
          return (
          <div className="px-2 py-1 space-y-1">
            {sortedGroups.map(([status, statusPlans]) => {
              const config = PLAN_STATUS_CONFIG[status] || PLAN_STATUS_CONFIG.draft;
              const isCollapsed = collapsedGroups.has(status);
              return (
                <div key={status}>
                  {/* Group header — DS component */}
                  <SidebarGroupHeader
                    label={config.label}
                    count={statusPlans.length}
                    collapsed={isCollapsed}
                    onClick={() => toggleGroup(status)}
                    className="px-1 py-1"
                  />

                  {/* Planos do grupo */}
                  {!isCollapsed && (
                    <div className="space-y-0.5">
                      {statusPlans.map((plan) => (
                        <PlanRow
                          key={plan.id}
                          statusDot={config.dot}
                          title={plan.title}
                          tags={plan.tags}
                          date={formatPlanDate(plan.updatedAt)}
                          selected={activePlan?.id === plan.id}
                          isNew={newPlanId === plan.id}
                          onClick={() => onOpenPlan(plan.id)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
        })()}
      </div>

      {/* Resize handle vertical */}
      <div
        role="presentation"
        onMouseDown={handleHeightMouseDown}
        className="h-1.5 shrink-0 cursor-row-resize flex items-center justify-center group/resize hover:bg-primary/10 active:bg-primary/20 transition-colors"
      >
        <div className="w-8 h-px bg-border group-hover/resize:bg-primary/40 transition-colors rounded-full" />
      </div>

      {/* Footer — planos */}
      <SidebarFooter>
        {plans.length} {plans.length !== 1 ? "planos" : "plano"}
        {(() => {
          const activeCount = plans.filter((p) => p.status === "active").length;
          return activeCount > 0 ? (
            <span className="ml-1.5 text-success">
              · {activeCount} ativo{activeCount !== 1 ? "s" : ""}
            </span>
          ) : null;
        })()}
      </SidebarFooter>
    </>
  );
}
