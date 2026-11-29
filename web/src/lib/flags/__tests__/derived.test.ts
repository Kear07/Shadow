import { describe, it, expect, vi, beforeEach } from "vitest";
import { resolveDefault } from "../keys.generated";

// Mock flagsStore BEFORE importing derived.ts
const mockFlags: Record<string, { value: string; variant: string }> = {};

vi.mock("@/store/flagsStore", () => ({
  useFlagsStore: {
    getState: () => ({
      flags: mockFlags,
      stringValue: (key: string) => {
        const fv = mockFlags[key];
        if (!fv || (fv.variant === "FALLBACK" && fv.value === "")) {
          return resolveDefault(key as Parameters<typeof resolveDefault>[0]);
        }
        return fv.value;
      },
    }),
  },
  subscribeToFlag: vi.fn(() => vi.fn()),
  subscribeToBoolFlag: vi.fn(() => vi.fn()),
}));

import {
  resolveConnectorsCatalog,
  resolveBannedPlugins,
  _resetCatalogCache,
  _resetBannedCache,
} from "../derived";
import { FLAGS } from "../keys.generated";

// ─── Tests ──────────────────────────────────────────────────────────────────

beforeEach(() => {
  // Clear all mock flags
  for (const key of Object.keys(mockFlags)) delete mockFlags[key];
  _resetCatalogCache();
  _resetBannedCache();
});

describe("resolveConnectorsCatalog", () => {
  it("deve retornar fallback quando flag está vazia", () => {
    const catalog = resolveConnectorsCatalog();
    expect(catalog.length).toBeGreaterThan(0);
    // Fallback has at least atlassian + playwright
    expect(catalog.some((c) => c.id === "atlassian")).toBe(true);
  });

  it("deve parsear JSON válido da flag", () => {
    mockFlags[FLAGS.CONNECTORS_CATALOG.key] = {
      value: '[{"id":"test","name":"Test","description":"D","mcpServerKey":"test-mcp","category":"tool","authType":"none"}]',
      variant: "REMOTE",
    };
    _resetCatalogCache();

    const catalog = resolveConnectorsCatalog();
    expect(catalog).toHaveLength(1);
    expect(catalog[0].id).toBe("test");
    expect(catalog[0].name).toBe("Test");
  });

  it("deve retornar fallback para JSON inválido", () => {
    mockFlags[FLAGS.CONNECTORS_CATALOG.key] = {
      value: "NOT JSON",
      variant: "REMOTE",
    };
    _resetCatalogCache();

    const catalog = resolveConnectorsCatalog();
    // Falls back to hardcoded
    expect(catalog.some((c) => c.id === "atlassian")).toBe(true);
  });

  it("deve cachear resultado (memoização)", () => {
    mockFlags[FLAGS.CONNECTORS_CATALOG.key] = {
      value: '[{"id":"cached","name":"Cached","description":"D","mcpServerKey":"c","category":"tool","authType":"none"}]',
      variant: "REMOTE",
    };
    _resetCatalogCache();

    const first = resolveConnectorsCatalog();
    const second = resolveConnectorsCatalog();
    // Same reference = cached
    expect(first).toBe(second);
  });

  it("deve invalidar cache quando valor muda", () => {
    mockFlags[FLAGS.CONNECTORS_CATALOG.key] = {
      value: '[{"id":"v1","name":"V1","description":"D","mcpServerKey":"v1","category":"tool","authType":"none"}]',
      variant: "REMOTE",
    };
    _resetCatalogCache();

    const first = resolveConnectorsCatalog();
    expect(first[0].id).toBe("v1");

    mockFlags[FLAGS.CONNECTORS_CATALOG.key] = {
      value: '[{"id":"v2","name":"V2","description":"D","mcpServerKey":"v2","category":"tool","authType":"none"}]',
      variant: "REMOTE",
    };

    const second = resolveConnectorsCatalog();
    expect(second[0].id).toBe("v2");
    expect(first).not.toBe(second);
  });

  it("deve retornar fallback para array de entries todas inválidas", () => {
    mockFlags[FLAGS.CONNECTORS_CATALOG.key] = {
      value: '[{"garbage": true}]',
      variant: "REMOTE",
    };
    _resetCatalogCache();

    const catalog = resolveConnectorsCatalog();
    expect(catalog.some((c) => c.id === "atlassian")).toBe(true);
  });
});

describe("resolveBannedPlugins", () => {
  it("deve retornar Set vazio quando flag está vazia", () => {
    const banned = resolveBannedPlugins();
    expect(banned.size).toBe(0);
  });

  it("deve retornar Set vazio para '[]'", () => {
    mockFlags[FLAGS.BANNED_PLUGINS.key] = { value: "[]", variant: "REMOTE" };
    _resetBannedCache();

    const banned = resolveBannedPlugins();
    expect(banned.size).toBe(0);
  });

  it("deve parsear JSON válido em Set", () => {
    mockFlags[FLAGS.BANNED_PLUGINS.key] = {
      value: '["plugin-a","plugin-b"]',
      variant: "REMOTE",
    };
    _resetBannedCache();

    const banned = resolveBannedPlugins();
    expect(banned.size).toBe(2);
    expect(banned.has("plugin-a")).toBe(true);
    expect(banned.has("plugin-b")).toBe(true);
  });

  it("deve retornar Set vazio para JSON inválido (fail-open)", () => {
    mockFlags[FLAGS.BANNED_PLUGINS.key] = {
      value: "NOT JSON",
      variant: "REMOTE",
    };
    _resetBannedCache();

    const banned = resolveBannedPlugins();
    expect(banned.size).toBe(0);
  });

  it("deve retornar Set vazio quando JSON não é array", () => {
    mockFlags[FLAGS.BANNED_PLUGINS.key] = {
      value: '{"not": "array"}',
      variant: "REMOTE",
    };
    _resetBannedCache();

    const banned = resolveBannedPlugins();
    expect(banned.size).toBe(0);
  });

  it("deve filtrar não-strings do array", () => {
    mockFlags[FLAGS.BANNED_PLUGINS.key] = {
      value: '["valid", 123, null, "also-valid"]',
      variant: "REMOTE",
    };
    _resetBannedCache();

    const banned = resolveBannedPlugins();
    expect(banned.size).toBe(2);
    expect(banned.has("valid")).toBe(true);
    expect(banned.has("also-valid")).toBe(true);
  });

  it("deve cachear resultado (memoização)", () => {
    mockFlags[FLAGS.BANNED_PLUGINS.key] = {
      value: '["a"]',
      variant: "REMOTE",
    };
    _resetBannedCache();

    const first = resolveBannedPlugins();
    const second = resolveBannedPlugins();
    expect(first).toBe(second);
  });

  it("deve invalidar cache quando valor muda", () => {
    mockFlags[FLAGS.BANNED_PLUGINS.key] = {
      value: '["a"]',
      variant: "REMOTE",
    };
    _resetBannedCache();

    const first = resolveBannedPlugins();
    expect(first.has("a")).toBe(true);

    mockFlags[FLAGS.BANNED_PLUGINS.key] = {
      value: '["b"]',
      variant: "REMOTE",
    };

    const second = resolveBannedPlugins();
    expect(second.has("b")).toBe(true);
    expect(first).not.toBe(second);
  });
});
