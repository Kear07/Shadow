import { describe, it, expect } from "vitest";

import {
  parseCatalogJson,
  catalogEntryToDefinition,
  CONNECTOR_ICONS,
  DEFAULT_CONNECTOR_ICON,
  FALLBACK_CONNECTORS,
  type CatalogEntry,
} from "../connectors";

// ─── parseCatalogJson ─────────────────────────────────────────────

describe("parseCatalogJson", () => {
  it("deve fazer parse de JSON válido com entradas válidas", () => {
    const json = JSON.stringify([
      {
        id: "atlassian",
        name: "Atlassian",
        description: "Jira + Confluence",
        mcpServerKey: "atlassian",
        category: "service",
        authType: "oauth2",
      },
    ]);
    const result = parseCatalogJson(json);
    expect(result).toHaveLength(1);
    expect(result![0].id).toBe("atlassian");
    expect(result![0].tier).toBe("official");
    expect(result![0].auth.type).toBe("oauth2");
  });

  it("deve fazer parse de array vazio", () => {
    const result = parseCatalogJson("[]");
    expect(result).toEqual([]);
  });

  it("deve retornar null para JSON inválido", () => {
    expect(parseCatalogJson("not-json")).toBeNull();
    expect(parseCatalogJson("{{{")).toBeNull();
    expect(parseCatalogJson("")).toBeNull();
  });

  it("deve retornar null quando JSON não é array", () => {
    expect(parseCatalogJson(JSON.stringify({ id: "test" }))).toBeNull();
    expect(parseCatalogJson(JSON.stringify("string"))).toBeNull();
    expect(parseCatalogJson(JSON.stringify(42))).toBeNull();
  });

  it("deve filtrar entries com campos obrigatórios faltando", () => {
    const json = JSON.stringify([
      { id: "valid", name: "V", description: "D", mcpServerKey: "v", category: "service", authType: "none" },
      { id: "missing-name", description: "D", mcpServerKey: "x", category: "service", authType: "none" },
      { name: "missing-id", description: "D", mcpServerKey: "x", category: "service", authType: "none" },
    ]);
    const result = parseCatalogJson(json);
    expect(result).toHaveLength(1);
    expect(result![0].id).toBe("valid");
  });

  it("deve retornar null quando TODAS as entries são inválidas", () => {
    const json = JSON.stringify([
      { id: "", name: "A", description: "D", mcpServerKey: "a", category: "service", authType: "none" },
      { name: "B" },
    ]);
    expect(parseCatalogJson(json)).toBeNull();
  });

  it("deve rejeitar entries com id vazio", () => {
    const json = JSON.stringify([
      { id: "", name: "X", description: "D", mcpServerKey: "x", category: "service", authType: "none" },
    ]);
    expect(parseCatalogJson(json)).toBeNull();
  });

  it("deve rejeitar entries com mcpServerKey vazio", () => {
    const json = JSON.stringify([
      { id: "x", name: "X", description: "D", mcpServerKey: "", category: "service", authType: "none" },
    ]);
    expect(parseCatalogJson(json)).toBeNull();
  });

  it("deve rejeitar entries com tipos errados", () => {
    const json = JSON.stringify([
      { id: 123, name: "X", description: "D", mcpServerKey: "x", category: "service", authType: "none" },
      { id: "x", name: null, description: "D", mcpServerKey: "x", category: "service", authType: "none" },
    ]);
    expect(parseCatalogJson(json)).toBeNull();
  });

  it("deve rejeitar entries com category inválida", () => {
    const json = JSON.stringify([
      { id: "x", name: "X", description: "D", mcpServerKey: "x", category: "invalid", authType: "none" },
    ]);
    expect(parseCatalogJson(json)).toBeNull();
  });

  it("deve rejeitar entries com authType inválido", () => {
    const json = JSON.stringify([
      { id: "x", name: "X", description: "D", mcpServerKey: "x", category: "service", authType: "invalid" },
    ]);
    expect(parseCatalogJson(json)).toBeNull();
  });

  it("deve aceitar authType pat", () => {
    const json = JSON.stringify([
      { id: "x", name: "X", description: "D", mcpServerKey: "x", category: "service", authType: "pat" },
    ]);
    const result = parseCatalogJson(json);
    expect(result).toHaveLength(1);
    expect(result![0].auth.type).toBe("pat");
  });

  it("deve aceitar entries válidas mesmo com entries inválidas no meio", () => {
    const json = JSON.stringify([
      { id: "ok", name: "OK", description: "D", mcpServerKey: "ok", category: "service", authType: "none" },
      null,
      42,
      { broken: true },
      { id: "ok2", name: "OK2", description: "D2", mcpServerKey: "ok2", category: "tool", authType: "oauth2" },
    ]);
    const result = parseCatalogJson(json);
    expect(result).toHaveLength(2);
    expect(result![0].id).toBe("ok");
    expect(result![1].id).toBe("ok2");
  });

  it("deve fazer parse de múltiplas entradas", () => {
    const json = JSON.stringify([
      { id: "a", name: "A", description: "Desc A", mcpServerKey: "a", category: "service", authType: "oauth2" },
      { id: "b", name: "B", description: "Desc B", mcpServerKey: "b", category: "tool", authType: "none" },
    ]);
    const result = parseCatalogJson(json);
    expect(result).toHaveLength(2);
    expect(result![0].category).toBe("service");
    expect(result![1].category).toBe("tool");
  });

  it("deve resolver ícones conhecidos via mapa", () => {
    const json = JSON.stringify([
      { id: "atlassian", name: "A", description: "D", mcpServerKey: "a", category: "service", authType: "oauth2" },
    ]);
    const result = parseCatalogJson(json);
    expect(result![0].iconSvg).toContain("2684FF"); // Atlassian blue color
  });

  it("deve usar ícone genérico para IDs desconhecidos", () => {
    const json = JSON.stringify([
      { id: "unknown-service", name: "X", description: "D", mcpServerKey: "x", category: "service", authType: "none" },
    ]);
    const result = parseCatalogJson(json);
    expect(result![0].iconSvg).toBe(DEFAULT_CONNECTOR_ICON);
    expect(result![0].iconSvg).toContain("rect"); // Blocks icon
  });
  it("deve fazer parse de entry com mcpConfig remote", () => {
    const json = JSON.stringify([
      {
        id: "svc",
        name: "Svc",
        description: "D",
        mcpServerKey: "svc",
        category: "service",
        authType: "oauth2",
        mcpConfig: { type: "remote", url: "https://mcp.example.com/sse" },
      },
    ]);
    const result = parseCatalogJson(json);
    expect(result).toHaveLength(1);
    expect(result![0].mcpConfig).toEqual({ type: "remote", url: "https://mcp.example.com/sse" });
  });

  it("deve fazer parse de entry com mcpConfig stdio", () => {
    const json = JSON.stringify([
      {
        id: "tool",
        name: "Tool",
        description: "D",
        mcpServerKey: "tool",
        category: "tool",
        authType: "none",
        mcpConfig: { type: "stdio", command: "npx", args: ["@pkg/mcp"] },
      },
    ]);
    const result = parseCatalogJson(json);
    expect(result).toHaveLength(1);
    expect(result![0].mcpConfig).toEqual({ type: "stdio", command: "npx", args: ["@pkg/mcp"] });
  });

  it("deve rejeitar entry com mcpConfig inválido (remote sem url)", () => {
    const json = JSON.stringify([
      {
        id: "bad",
        name: "Bad",
        description: "D",
        mcpServerKey: "bad",
        category: "service",
        authType: "none",
        mcpConfig: { type: "remote" },
      },
    ]);
    expect(parseCatalogJson(json)).toBeNull();
  });

  it("deve rejeitar entry com mcpConfig inválido (stdio sem command)", () => {
    const json = JSON.stringify([
      {
        id: "bad",
        name: "Bad",
        description: "D",
        mcpServerKey: "bad",
        category: "tool",
        authType: "none",
        mcpConfig: { type: "stdio" },
      },
    ]);
    expect(parseCatalogJson(json)).toBeNull();
  });

  it("deve aceitar entry SEM mcpConfig (campo opcional)", () => {
    const json = JSON.stringify([
      { id: "bare", name: "Bare", description: "D", mcpServerKey: "bare", category: "service", authType: "none" },
    ]);
    const result = parseCatalogJson(json);
    expect(result).toHaveLength(1);
    expect(result![0].mcpConfig).toBeUndefined();
  });
});

// ─── catalogEntryToDefinition ─────────────────────────────────────

describe("catalogEntryToDefinition", () => {
  const baseEntry: CatalogEntry = {
    id: "test",
    name: "Test Service",
    description: "A test service",
    mcpServerKey: "test-mcp",
    category: "service",
    authType: "oauth2",
  };

  it("deve converter entry básica corretamente", () => {
    const def = catalogEntryToDefinition(baseEntry);
    expect(def.id).toBe("test");
    expect(def.name).toBe("Test Service");
    expect(def.description).toBe("A test service");
    expect(def.mcpServerKey).toBe("test-mcp");
    expect(def.category).toBe("service");
    expect(def.tier).toBe("official");
    expect(def.auth.type).toBe("oauth2");
  });

  it("deve resolver ícone do Atlassian", () => {
    const def = catalogEntryToDefinition({ ...baseEntry, id: "atlassian" });
    expect(def.iconSvg).toBe(CONNECTOR_ICONS["atlassian"]);
    expect(def.iconSvg).toContain("2684FF");
  });

  it("deve resolver ícone do Playwright", () => {
    const def = catalogEntryToDefinition({ ...baseEntry, id: "playwright" });
    expect(def.iconSvg).toBe(CONNECTOR_ICONS["playwright"]);
    expect(def.iconSvg).toContain("currentColor");
  });

  it("deve usar ícone genérico para ID desconhecido", () => {
    const def = catalogEntryToDefinition({ ...baseEntry, id: "new-thing" });
    expect(def.iconSvg).toBe(DEFAULT_CONNECTOR_ICON);
  });

  it("deve converter category tool", () => {
    const def = catalogEntryToDefinition({ ...baseEntry, category: "tool", authType: "none" });
    expect(def.category).toBe("tool");
    expect(def.auth.type).toBe("none");
  });

  it("deve converter authType pat", () => {
    const def = catalogEntryToDefinition({ ...baseEntry, authType: "pat" });
    expect(def.auth.type).toBe("pat");
  });

  it("deve repassar mcpConfig quando presente", () => {
    const entry: CatalogEntry = {
      ...baseEntry,
      mcpConfig: { type: "remote", url: "https://mcp.test.com/sse" },
    };
    const def = catalogEntryToDefinition(entry);
    expect(def.mcpConfig).toEqual({ type: "remote", url: "https://mcp.test.com/sse" });
  });

  it("deve ter mcpConfig undefined quando entry não o tem", () => {
    const def = catalogEntryToDefinition(baseEntry);
    expect(def.mcpConfig).toBeUndefined();
  });
});

// ─── Exports ──────────────────────────────────────────────────────

describe("exports", () => {
  it("CONNECTOR_ICONS deve ter atlassian e playwright", () => {
    expect(CONNECTOR_ICONS).toHaveProperty("atlassian");
    expect(CONNECTOR_ICONS).toHaveProperty("playwright");
    expect(CONNECTOR_ICONS["atlassian"]).toContain("<svg");
    expect(CONNECTOR_ICONS["playwright"]).toContain("<svg");
  });

  it("CONNECTOR_ICONS deve ter ícones dos conectores Google", () => {
    expect(CONNECTOR_ICONS).toHaveProperty("gmail");
    expect(CONNECTOR_ICONS).toHaveProperty("google-drive");
    expect(CONNECTOR_ICONS).toHaveProperty("google-calendar");
    expect(CONNECTOR_ICONS["gmail"]).toContain("<svg");
    expect(CONNECTOR_ICONS["google-drive"]).toContain("<svg");
    expect(CONNECTOR_ICONS["google-calendar"]).toContain("<svg");
  });

  it("DEFAULT_CONNECTOR_ICON deve ser SVG válido", () => {
    expect(DEFAULT_CONNECTOR_ICON).toContain("<svg");
    expect(DEFAULT_CONNECTOR_ICON).toContain("</svg>");
  });

  it("FALLBACK_CONNECTORS deve ter Atlassian e Playwright", () => {
    expect(FALLBACK_CONNECTORS).toHaveLength(2);
    expect(FALLBACK_CONNECTORS[0].id).toBe("atlassian");
    expect(FALLBACK_CONNECTORS[1].id).toBe("playwright");
  });

  it("FALLBACK_CONNECTORS deve incluir mcpConfig pra provisionamento", () => {
    const atlassian = FALLBACK_CONNECTORS.find((c) => c.id === "atlassian");
    expect(atlassian?.mcpConfig).toEqual({ type: "remote", url: "https://mcp.atlassian.com/v1/mcp" });

    const playwright = FALLBACK_CONNECTORS.find((c) => c.id === "playwright");
    expect(playwright?.mcpConfig).toEqual({ type: "stdio", command: "npx", args: ["--yes", "@playwright/mcp@0.0.68"] });
  });
});
