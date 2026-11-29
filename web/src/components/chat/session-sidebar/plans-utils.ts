/**
 * Lógica pura de filtragem, agrupamento e ordenação de planos.
 *
 * Extraída do PlansTabContent para viabilizar testes unitários.
 */
import type { PlanMeta } from "@shadow/shared";
import { PLAN_STATUS_CONFIG } from "./constants";

/**
 * Filtra planos por título ou tags (case-insensitive).
 * Query vazia retorna todos os planos.
 */
export function filterPlans(plans: PlanMeta[], query: string): PlanMeta[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return plans;
  return plans.filter(
    (p) =>
      p.title.toLowerCase().includes(trimmed) ||
      p.tags.some((t) => t.toLowerCase().includes(trimmed)),
  );
}

/**
 * Agrupa planos por status. Plans sem status → "draft".
 * Dentro de cada grupo, ordena por updatedAt decrescente.
 */
export function groupPlansByStatus(plans: PlanMeta[]): Record<string, PlanMeta[]> {
  const groups: Record<string, PlanMeta[]> = {};
  for (const plan of plans) {
    const key = plan.status || "draft";
    if (!groups[key]) groups[key] = [];
    groups[key].push(plan);
  }
  for (const key of Object.keys(groups)) {
    groups[key].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  }
  return groups;
}

/**
 * Ordena as entradas de grupo por order do PLAN_STATUS_CONFIG.
 * Status desconhecidos vão pro final (order 99).
 */
export function sortGroupEntries(
  grouped: Record<string, PlanMeta[]>,
): [string, PlanMeta[]][] {
  return Object.entries(grouped).sort(([a], [b]) => {
    const orderA = PLAN_STATUS_CONFIG[a]?.order ?? 99;
    const orderB = PLAN_STATUS_CONFIG[b]?.order ?? 99;
    return orderA - orderB;
  });
}
