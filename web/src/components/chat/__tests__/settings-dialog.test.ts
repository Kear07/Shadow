import { describe, it, expect } from "vitest";
import {
  isValidSettingsTab,
  FIXED_TAB_IDS,
  CATEGORIES,
} from "@/components/chat/SettingsDialog";

// ─── CATEGORIES / FIXED_TAB_IDS ──────────────────────────────────

describe("SettingsDialog — CATEGORIES", () => {
  it("deve ter 4 categorias", () => {
    expect(CATEGORIES).toHaveLength(4);
  });

  it("categorias devem ter ids únicos", () => {
    const ids = CATEGORIES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("todas as tabs devem ter id e label", () => {
    for (const cat of CATEGORIES) {
      for (const tab of cat.tabs) {
        expect(tab.id).toBeTruthy();
        expect(tab.label).toBeTruthy();
        expect(tab.Icon).toBeDefined();
      }
    }
  });

  it("FIXED_TAB_IDS deve incluir todas as tabs das categorias", () => {
    const allTabIds = CATEGORIES.flatMap((c) => c.tabs.map((t) => t.id));
    for (const id of allTabIds) {
      expect(FIXED_TAB_IDS.has(id)).toBe(true);
    }
  });
});

// ─── isValidSettingsTab ──────────────────────────────────────────

describe("isValidSettingsTab", () => {
  it("retorna true para tabs fixas conhecidas", () => {
    expect(isValidSettingsTab("general")).toBe(true);
    expect(isValidSettingsTab("models-providers")).toBe(true);
    expect(isValidSettingsTab("personality")).toBe(true);
    expect(isValidSettingsTab("memory")).toBe(true);
    expect(isValidSettingsTab("skills")).toBe(true);
    expect(isValidSettingsTab("plugins")).toBe(true);
    expect(isValidSettingsTab("mcp")).toBe(true);
    expect(isValidSettingsTab("requirements")).toBe(true);
    expect(isValidSettingsTab("advanced")).toBe(true);
  });

  it("retorna false para tab inválida sem provider tabs", () => {
    expect(isValidSettingsTab("non-existent-tab")).toBe(false);
    expect(isValidSettingsTab("")).toBe(false);
    expect(isValidSettingsTab("copilot-settings")).toBe(false);
  });

  it("retorna true para tab de provider dinâmica quando listada", () => {
    const providerTabs = ["copilot-auth", "anthropic-config"];
    expect(isValidSettingsTab("copilot-auth", providerTabs)).toBe(true);
    expect(isValidSettingsTab("anthropic-config", providerTabs)).toBe(true);
  });

  it("retorna false para tab desconhecida mesmo com provider tabs", () => {
    const providerTabs = ["copilot-auth"];
    expect(isValidSettingsTab("unknown-tab", providerTabs)).toBe(false);
  });

  it("retorna true para tab fixa mesmo quando provider tabs existem", () => {
    const providerTabs = ["copilot-auth"];
    expect(isValidSettingsTab("general", providerTabs)).toBe(true);
    expect(isValidSettingsTab("advanced", providerTabs)).toBe(true);
  });
});

// ─── useEffect fallback (source check) ──────────────────────────

import { readFileSync } from "fs";
import { resolve } from "path";

const dialogSrc = readFileSync(
  resolve(__dirname, "..", "SettingsDialog.tsx"),
  "utf-8",
);

describe("SettingsDialog — fallback de activeTab inválida", () => {
  it("deve ter useEffect que reseta pra 'general' quando tab é inválida", () => {
    // Verifica que o useEffect de fallback existe no código
    expect(dialogSrc).toContain('setActiveTab("general")');
    expect(dialogSrc).toContain("FIXED_TAB_IDS.has(activeTab)");
    expect(dialogSrc).toContain("providerTabs.some");
  });

  it("useEffect deve depender de activeTab e providerTabs", () => {
    // Regex pra capturar o array de deps do useEffect de fallback
    expect(dialogSrc).toMatch(/useEffect\([\s\S]*?\[activeTab,\s*providerTabs\]/);
  });

  it("deve importar useEffect", () => {
    expect(dialogSrc).toMatch(/import\s*\{[^}]*useEffect[^}]*\}/);
  });
});
