import { describe, it, expect, beforeEach } from "vitest";
import {
  providerOf,
  getProviderMeta,
  groupByProvider,
  filterGroups,
  type ProviderGroup,
} from "@/components/chat/ModelSelector";
import type { AvailableModel } from "@/lib/constants";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const MODELS: AvailableModel[] = [
  { id: "anthropic/claude-sonnet-4-5", label: "Claude Sonnet 4.5", description: "200K context, 16K output", thinking: true },
  { id: "anthropic/claude-haiku-4-5", label: "Claude Haiku 4.5", description: "200K context, 8K output" },
  { id: "openai/gpt-4o", label: "GPT-4o", description: "128K context, 4K output" },
  { id: "openai/gpt-4o-mini", label: "GPT-4o Mini", description: "128K context, 16K output" },
  { id: "google/gemini-2.0-flash", label: "Gemini 2.0 Flash", description: "1M context, 8K output" },
];

// ─── providerOf ───────────────────────────────────────────────────────────────

describe("providerOf", () => {
  it("deve extrair o provider de um ID composto", () => {
    expect(providerOf("anthropic/claude-sonnet-4-5")).toBe("anthropic");
    expect(providerOf("anthropic/claude-haiku-3-5")).toBe("anthropic");
    expect(providerOf("openai/gpt-4o")).toBe("openai");
  });

  it("deve retornar 'unknown' quando não há separador", () => {
    expect(providerOf("claude-sonnet-4")).toBe("unknown");
    expect(providerOf("")).toBe("unknown");
  });

  it("deve lidar com múltiplas barras pegando apenas a primeira parte", () => {
    expect(providerOf("provider/model/variant")).toBe("provider");
  });
});

// ─── getProviderMeta ──────────────────────────────────────────────────────────

describe("getProviderMeta", () => {
  it("deve retornar metadata para providers conhecidos", () => {
    expect(getProviderMeta("google").label).toBeDefined(); // google provider exists
    expect(getProviderMeta("anthropic").label).toBe("Anthropic");
    expect(getProviderMeta("openai").label).toBe("OpenAI");
  });

  it("deve retornar fallback para provider desconhecido", () => {
    const meta = getProviderMeta("unknown-provider");
    expect(meta.label).toBe("unknown-provider");
    expect(meta.order).toBe(99);
  });
});

// ─── groupByProvider ──────────────────────────────────────────────────────────

describe("groupByProvider", () => {
  it("deve agrupar modelos por provider", () => {
    const groups = groupByProvider(MODELS);
    expect(groups).toHaveLength(3);
    expect(groups[0].id).toBe("anthropic");
    expect(groups[0].models).toHaveLength(2);
    expect(groups[1].id).toBe("openai");
    expect(groups[1].models).toHaveLength(2);
    expect(groups[2].id).toBe("google");
    expect(groups[2].models).toHaveLength(1);
  });

  it("deve ordenar grupos por order do PROVIDER_META", () => {
    const groups = groupByProvider(MODELS);
    expect(groups.map((g) => g.id)).toEqual(["anthropic", "openai", "google"]);
  });

  it("deve retornar array vazio para lista vazia de modelos", () => {
    expect(groupByProvider([])).toEqual([]);
  });

  it("deve colocar providers desconhecidos no final (order 99)", () => {
    const models: AvailableModel[] = [
      { id: "custom/my-model", label: "Custom", description: "Custom model" },
      { id: "github-copilot/gpt-4o", label: "GPT-4o", description: "128K context" },
    ];
    const groups = groupByProvider(models);
    expect(groups[0].id).toBe("github-copilot");
    expect(groups[1].id).toBe("custom");
    expect(groups[1].order).toBe(99);
  });
});

// ─── filterGroups ─────────────────────────────────────────────────────────────

describe("filterGroups", () => {
  let groups: ProviderGroup[];

  beforeEach(() => {
    groups = groupByProvider(MODELS);
  });

  it("deve retornar todos os grupos quando query é vazia", () => {
    expect(filterGroups(groups, "")).toEqual(groups);
    expect(filterGroups(groups, "   ")).toEqual(groups);
  });

  it("deve filtrar por label do modelo (case-insensitive)", () => {
    const result = filterGroups(groups, "haiku");
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].id).toBe("anthropic");
    expect(result[0].models).toHaveLength(1);
    expect(result[0].models[0].id).toBe("anthropic/claude-haiku-4-5");
  });

  it("deve filtrar por description do modelo", () => {
    const result = filterGroups(groups, "16K output");
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].id).toBe("anthropic");
  });

  it("deve filtrar por nome do provider (retorna todo o grupo)", () => {
    const result = filterGroups(groups, "anthropic");
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].id).toBe("anthropic");
    // Todos os modelos do grupo devem estar presentes
    expect(result[0].models).toHaveLength(2);
  });

  it("deve retornar múltiplos grupos quando match cruza providers", () => {
    const result = filterGroups(groups, "claude");
    expect(result.length).toBeGreaterThan(0); // anthropic has claude models
    expect(result[0].models.every((m) => m.label.toLowerCase().includes("claude"))).toBe(true);
  });

  it("deve retornar array vazio quando nenhum modelo match", () => {
    const result = filterGroups(groups, "nonexistent-model-xyz");
    expect(result).toHaveLength(0);
  });

  it("deve ser case-insensitive", () => {
    const lower = filterGroups(groups, "gpt");
    const upper = filterGroups(groups, "GPT");
    const mixed = filterGroups(groups, "GpT");
    expect(lower).toEqual(upper);
    expect(upper).toEqual(mixed);
  });

  it("deve fazer trim de whitespace na query", () => {
    const result = filterGroups(groups, "  haiku  ");
    expect(result).toHaveLength(1);
    expect(result[0].models[0].label).toBe("Claude Haiku 4.5");
  });

  it("deve filtrar modelos dentro de um grupo parcialmente", () => {
    // "sonnet" match claude-sonnet-4 (copilot) e claude-sonnet-4-5 (anthropic) mas não haiku
    const result = filterGroups(groups, "sonnet");
    const anthropicGroup = result.find((g) => g.id === "anthropic");
    expect(anthropicGroup).toBeDefined();
    expect(anthropicGroup!.models).toHaveLength(1);
    expect(anthropicGroup!.models[0].label).toBe("Claude Sonnet 4.5");
  });

  it("deve preservar a ordem dos grupos após filtro", () => {
    const result = filterGroups(groups, "gpt"); // only openai has gpt models
    // GPT-4o está no copilot (order 0) e GPT-4o Mini no openai (order 2)
    expect(result.map((g) => g.id)).toEqual(["openai"]);
  });
});
