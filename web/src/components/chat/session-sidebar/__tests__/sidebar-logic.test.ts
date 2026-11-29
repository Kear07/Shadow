import { describe, it, expect } from "vitest";
import {
  shouldShowBadge,
  type SidebarTab,
} from "../sidebar-logic";

// ─── shouldShowBadge ─────────────────────────────────────────────

describe("shouldShowBadge", () => {
  it("mostra badge na tab plans quando tem planos e tab ativa não é plans", () => {
    expect(shouldShowBadge("plans", 3, "agents")).toBe(true);
    expect(shouldShowBadge("plans", 1, "sessions")).toBe(true);
  });

  it("não mostra badge na tab plans quando tab ativa é plans", () => {
    expect(shouldShowBadge("plans", 3, "plans")).toBe(false);
  });

  it("não mostra badge na tab plans quando não tem planos", () => {
    expect(shouldShowBadge("plans", 0, "agents")).toBe(false);
  });

  it("nunca mostra badge em tabs que não são plans nem notifications", () => {
    expect(shouldShowBadge("agents", 5, "sessions")).toBe(false);
    expect(shouldShowBadge("sessions", 5, "agents")).toBe(false);
  });

  // ─── notifications badge ──────────────────────────────────────
  it("mostra badge na tab notifications quando tem unread e tab ativa não é notifications", () => {
    expect(shouldShowBadge("notifications", 0, "agents", 3)).toBe(true);
    expect(shouldShowBadge("notifications", 0, "sessions", 1)).toBe(true);
  });

  it("não mostra badge na tab notifications quando tab ativa é notifications", () => {
    expect(shouldShowBadge("notifications", 0, "notifications", 5)).toBe(false);
  });

  it("não mostra badge na tab notifications quando não tem unread", () => {
    expect(shouldShowBadge("notifications", 0, "agents", 0)).toBe(false);
    expect(shouldShowBadge("notifications", 0, "agents")).toBe(false);
  });

  it("SidebarTab type é consumido (type-check)", () => {
    const tab: SidebarTab = "agents";
    expect(shouldShowBadge(tab, 0, "agents")).toBe(false);
  });
});
