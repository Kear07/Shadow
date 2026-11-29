import { describe, it, expect } from "vitest";
import type { PlanMeta } from "@shadow/shared";
import { filterPlans, groupPlansByStatus, sortGroupEntries } from "../plans-utils";

// ─── Helpers ─────────────────────────────────────────────────────

function makePlan(overrides: Partial<PlanMeta> = {}): PlanMeta {
  return {
    id: "plan-1",
    title: "Plano de teste",
    status: "active",
    tags: [],
    createdAt: "2025-01-01T00:00:00Z",
    updatedAt: "2025-01-02T00:00:00Z",
    ...overrides,
  } as PlanMeta;
}

// ─── filterPlans ─────────────────────────────────────────────────

describe("filterPlans", () => {
  const plans: PlanMeta[] = [
    makePlan({ id: "1", title: "Redesign Sidebar", tags: ["ui", "frontend"] }),
    makePlan({ id: "2", title: "API Migration", tags: ["backend", "go"] }),
    makePlan({ id: "3", title: "Fix Bug #42", tags: ["fix", "frontend"] }),
  ];

  it("retorna todos quando query está vazia", () => {
    expect(filterPlans(plans, "")).toHaveLength(3);
    expect(filterPlans(plans, "   ")).toHaveLength(3);
  });

  it("filtra por título (case-insensitive)", () => {
    expect(filterPlans(plans, "sidebar")).toHaveLength(1);
    expect(filterPlans(plans, "SIDEBAR")).toHaveLength(1);
    expect(filterPlans(plans, "Redesign")).toHaveLength(1);
  });

  it("filtra por tag (case-insensitive)", () => {
    expect(filterPlans(plans, "frontend")).toHaveLength(2);
    expect(filterPlans(plans, "GO")).toHaveLength(1);
  });

  it("retorna vazio quando nada combina", () => {
    expect(filterPlans(plans, "inexistente")).toHaveLength(0);
  });

  it("combina parcial no título", () => {
    expect(filterPlans(plans, "migra")).toHaveLength(1);
  });

  it("combina parcial na tag", () => {
    expect(filterPlans(plans, "front")).toHaveLength(2);
  });

  it("ignora whitespace ao redor da query", () => {
    expect(filterPlans(plans, "  sidebar  ")).toHaveLength(1);
  });
});

// ─── groupPlansByStatus ──────────────────────────────────────────

describe("groupPlansByStatus", () => {
  it("agrupa planos por status", () => {
    const plans = [
      makePlan({ id: "1", status: "active" }),
      makePlan({ id: "2", status: "draft" }),
      makePlan({ id: "3", status: "active" }),
    ];
    const groups = groupPlansByStatus(plans);
    expect(groups.active).toHaveLength(2);
    expect(groups.draft).toHaveLength(1);
  });

  it("planos sem status vão pro grupo draft", () => {
    const plans = [
      makePlan({ id: "1", status: undefined as unknown as PlanMeta["status"] }),
      makePlan({ id: "2", status: "" as unknown as PlanMeta["status"] }),
    ];
    const groups = groupPlansByStatus(plans);
    expect(groups.draft).toHaveLength(2);
  });

  it("ordena por updatedAt decrescente dentro de cada grupo", () => {
    const plans = [
      makePlan({ id: "old", status: "active", updatedAt: "2025-01-01T00:00:00Z" }),
      makePlan({ id: "new", status: "active", updatedAt: "2025-06-01T00:00:00Z" }),
      makePlan({ id: "mid", status: "active", updatedAt: "2025-03-01T00:00:00Z" }),
    ];
    const groups = groupPlansByStatus(plans);
    expect(groups.active.map((p) => p.id)).toEqual(["new", "mid", "old"]);
  });

  it("retorna objeto vazio para lista vazia", () => {
    expect(groupPlansByStatus([])).toEqual({});
  });

  it("cria grupo para cada status único", () => {
    const plans = [
      makePlan({ id: "1", status: "active" }),
      makePlan({ id: "2", status: "done" }),
      makePlan({ id: "3", status: "archived" }),
    ];
    const groups = groupPlansByStatus(plans);
    expect(Object.keys(groups)).toEqual(expect.arrayContaining(["active", "done", "archived"]));
  });
});

// ─── sortGroupEntries ────────────────────────────────────────────

describe("sortGroupEntries", () => {
  it("ordena por PLAN_STATUS_CONFIG.order: active < draft < done < archived", () => {
    const grouped = {
      archived: [makePlan({ status: "archived" })],
      active: [makePlan({ status: "active" })],
      done: [makePlan({ status: "done" })],
      draft: [makePlan({ status: "draft" })],
    };
    const sorted = sortGroupEntries(grouped);
    expect(sorted.map(([key]) => key)).toEqual(["active", "draft", "done", "archived"]);
  });

  it("status desconhecido vai pro final (order 99)", () => {
    const grouped = {
      unknown_status: [makePlan({ status: "unknown_status" as unknown as PlanMeta["status"] })],
      active: [makePlan({ status: "active" })],
    };
    const sorted = sortGroupEntries(grouped);
    expect(sorted.map(([key]) => key)).toEqual(["active", "unknown_status"]);
  });

  it("retorna array vazio para grouped vazio", () => {
    expect(sortGroupEntries({})).toEqual([]);
  });

  it("grupo único retorna um item", () => {
    const grouped = { draft: [makePlan({ status: "draft" })] };
    const sorted = sortGroupEntries(grouped);
    expect(sorted).toHaveLength(1);
    expect(sorted[0][0]).toBe("draft");
  });
});
