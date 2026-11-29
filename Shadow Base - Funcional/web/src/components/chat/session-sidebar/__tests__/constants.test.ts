import { describe, it, expect, beforeEach } from "vitest";
import {
  ICON_STRIP_WIDTH,
  CONTENT_PANEL_MIN_WIDTH,
  SIDEBAR_MIN_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_DEFAULT_WIDTH,
  LIST_MIN_HEIGHT_VH,
  LIST_MAX_HEIGHT_VH,
  LIST_DEFAULT_HEIGHT_VH,
  SIDEBAR_WIDTH_KEY,
  LIST_HEIGHT_KEY,
  SUBAGENT_EXPIRE_MS,
  getSavedWidth,
  getSavedListHeight,
  PLAN_STATUS_CONFIG,
} from "../constants";

// localStorage é mockado globalmente no vitest.setup.ts

beforeEach(() => {
  localStorage.clear();
});

// ─── Constantes de layout ────────────────────────────────────────

describe("constantes de layout", () => {
  it("SIDEBAR_MIN_WIDTH deve ser ICON_STRIP_WIDTH + CONTENT_PANEL_MIN_WIDTH", () => {
    expect(SIDEBAR_MIN_WIDTH).toBe(ICON_STRIP_WIDTH + CONTENT_PANEL_MIN_WIDTH);
  });

  it("ICON_STRIP_WIDTH deve ser 48", () => {
    expect(ICON_STRIP_WIDTH).toBe(48);
  });

  it("CONTENT_PANEL_MIN_WIDTH deve ser 252", () => {
    expect(CONTENT_PANEL_MIN_WIDTH).toBe(252);
  });

  it("SIDEBAR_MAX_WIDTH deve ser maior que SIDEBAR_MIN_WIDTH", () => {
    expect(SIDEBAR_MAX_WIDTH).toBeGreaterThan(SIDEBAR_MIN_WIDTH);
  });

  it("SIDEBAR_DEFAULT_WIDTH deve estar entre MIN e MAX", () => {
    expect(SIDEBAR_DEFAULT_WIDTH).toBeGreaterThanOrEqual(SIDEBAR_MIN_WIDTH);
    expect(SIDEBAR_DEFAULT_WIDTH).toBeLessThanOrEqual(SIDEBAR_MAX_WIDTH);
  });

  it("LIST_DEFAULT_HEIGHT_VH deve estar entre MIN e MAX", () => {
    expect(LIST_DEFAULT_HEIGHT_VH).toBeGreaterThanOrEqual(LIST_MIN_HEIGHT_VH);
    expect(LIST_DEFAULT_HEIGHT_VH).toBeLessThanOrEqual(LIST_MAX_HEIGHT_VH);
  });

  it("SUBAGENT_EXPIRE_MS deve ser 5 minutos em ms", () => {
    expect(SUBAGENT_EXPIRE_MS).toBe(5 * 60 * 1000);
  });
});

// ─── getSavedWidth ───────────────────────────────────────────────

describe("getSavedWidth", () => {
  it("retorna default quando localStorage está vazio", () => {
    expect(getSavedWidth()).toBe(SIDEBAR_DEFAULT_WIDTH);
  });

  it("retorna valor salvo quando está dentro dos limites", () => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, "350");
    expect(getSavedWidth()).toBe(350);
  });

  it("retorna default quando valor salvo é NaN", () => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, "abc");
    expect(getSavedWidth()).toBe(SIDEBAR_DEFAULT_WIDTH);
  });

  it("retorna default quando valor salvo é menor que MIN", () => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, "100");
    expect(getSavedWidth()).toBe(SIDEBAR_DEFAULT_WIDTH);
  });

  it("retorna default quando valor salvo é maior que MAX", () => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, "9999");
    expect(getSavedWidth()).toBe(SIDEBAR_DEFAULT_WIDTH);
  });

  it("retorna valor exatamente no limite MIN", () => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(SIDEBAR_MIN_WIDTH));
    expect(getSavedWidth()).toBe(SIDEBAR_MIN_WIDTH);
  });

  it("retorna valor exatamente no limite MAX", () => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(SIDEBAR_MAX_WIDTH));
    expect(getSavedWidth()).toBe(SIDEBAR_MAX_WIDTH);
  });

  it("retorna default quando valor é string vazia", () => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, "");
    expect(getSavedWidth()).toBe(SIDEBAR_DEFAULT_WIDTH);
  });
});

// ─── getSavedListHeight ──────────────────────────────────────────

describe("getSavedListHeight", () => {
  it("retorna default quando localStorage está vazio", () => {
    expect(getSavedListHeight()).toBe(LIST_DEFAULT_HEIGHT_VH);
  });

  it("retorna valor salvo quando está dentro dos limites", () => {
    localStorage.setItem(LIST_HEIGHT_KEY, "0.5");
    expect(getSavedListHeight()).toBe(0.5);
  });

  it("retorna default quando valor salvo é NaN", () => {
    localStorage.setItem(LIST_HEIGHT_KEY, "invalid");
    expect(getSavedListHeight()).toBe(LIST_DEFAULT_HEIGHT_VH);
  });

  it("retorna default quando valor é menor que MIN", () => {
    localStorage.setItem(LIST_HEIGHT_KEY, "0.05");
    expect(getSavedListHeight()).toBe(LIST_DEFAULT_HEIGHT_VH);
  });

  it("retorna default quando valor é maior que MAX", () => {
    localStorage.setItem(LIST_HEIGHT_KEY, "1.5");
    expect(getSavedListHeight()).toBe(LIST_DEFAULT_HEIGHT_VH);
  });

  it("retorna valor exatamente no limite MIN", () => {
    localStorage.setItem(LIST_HEIGHT_KEY, String(LIST_MIN_HEIGHT_VH));
    expect(getSavedListHeight()).toBe(LIST_MIN_HEIGHT_VH);
  });

  it("retorna valor exatamente no limite MAX", () => {
    localStorage.setItem(LIST_HEIGHT_KEY, String(LIST_MAX_HEIGHT_VH));
    expect(getSavedListHeight()).toBe(LIST_MAX_HEIGHT_VH);
  });

  it("retorna default quando valor é string vazia", () => {
    localStorage.setItem(LIST_HEIGHT_KEY, "");
    expect(getSavedListHeight()).toBe(LIST_DEFAULT_HEIGHT_VH);
  });
});

// ─── PLAN_STATUS_CONFIG ──────────────────────────────────────────

describe("PLAN_STATUS_CONFIG", () => {
  it("deve ter os 4 status: active, draft, done, archived", () => {
    expect(Object.keys(PLAN_STATUS_CONFIG)).toEqual(
      expect.arrayContaining(["active", "draft", "done", "archived"]),
    );
  });

  it("active deve ter a menor order (aparece primeiro)", () => {
    expect(PLAN_STATUS_CONFIG.active.order).toBe(0);
  });

  it("orders devem ser crescentes: active < draft < done < archived", () => {
    const { active, draft, done, archived } = PLAN_STATUS_CONFIG;
    expect(active.order).toBeLessThan(draft.order);
    expect(draft.order).toBeLessThan(done.order);
    expect(done.order).toBeLessThan(archived.order);
  });

  it("cada status deve ter dot, bg, text, label e order definidos", () => {
    for (const [, config] of Object.entries(PLAN_STATUS_CONFIG)) {
      expect(config).toHaveProperty("dot");
      expect(config).toHaveProperty("bg");
      expect(config).toHaveProperty("text");
      expect(config).toHaveProperty("label");
      expect(typeof config.order).toBe("number");
    }
  });

  it("active.dot deve ser bg-success", () => {
    expect(PLAN_STATUS_CONFIG.active.dot).toBe("bg-success");
  });

  it("draft.dot deve ser bg-warning", () => {
    expect(PLAN_STATUS_CONFIG.draft.dot).toBe("bg-warning");
  });

  it("done.dot deve ser bg-info", () => {
    expect(PLAN_STATUS_CONFIG.done.dot).toBe("bg-info");
  });

  it("active.label deve ser 'Ativos'", () => {
    expect(PLAN_STATUS_CONFIG.active.label).toBe("Ativos");
  });

  it("draft.label deve ser 'Rascunhos'", () => {
    expect(PLAN_STATUS_CONFIG.draft.label).toBe("Rascunhos");
  });

  it("done.label deve ser 'Concluídos'", () => {
    expect(PLAN_STATUS_CONFIG.done.label).toBe("Concluídos");
  });

  it("archived.label deve ser 'Arquivados'", () => {
    expect(PLAN_STATUS_CONFIG.archived.label).toBe("Arquivados");
  });
});
