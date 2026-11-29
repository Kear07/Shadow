import { describe, it, expect, vi, beforeEach } from "vitest";

// ── STANDARD_TIERS_JSON (simula JSON entregue pelo Houston) ──

const STANDARD_TIERS_JSON = JSON.stringify([
  { id: "advanced", label: "Avançado", icon: "brain", description: "Thinking, tarefas complexas", tags: ["thinking"], models: ["claude-opus-4.6", "claude-opus-4", "claude-sonnet-4-5", "gpt-5.2", "gpt-5.3", "gpt-5.4", "gpt-o3", "gpt-o3-mini", "gemini-3.1-pro"] },
  { id: "daily", label: "Dia a Dia", icon: "gauge", description: "Equilíbrio velocidade/qualidade", tags: [], models: ["claude-sonnet-4.6", "gpt-4.1", "gpt-4o", "gpt-5.1-codex", "gpt-5", "gemini-3-flash", "grok-code-fast-1", "kimi-k2-5", "qwen3-32b"] },
  { id: "basic", label: "Básico", icon: "rabbit", description: "Ultra-rápido, tarefas simples", tags: ["fast"], models: ["claude-haiku-4.5", "gpt-4.1-nano", "gpt-4.1-mini", "gpt-5-nano", "gpt-5-mini"] },
]);

// ── Mock flagsStore (must be before imports that use it) ──

vi.mock("@/store/flagsStore", () => ({
  useFlagsStore: {
    getState: () => ({
      stringValue: () => STANDARD_TIERS_JSON,
    }),
  },
}));

import {
  resolveTierConfigs,
  resolveModelForTier,
  resolveTierFallback,
  detectTierForModel,
  isTierAvailable,
  _resetTierConfigCache,
} from "@/lib/model-tiers";
import type { AvailableModel } from "@/lib/constants";

/**
 * ModelTierSelector tests focus on the tier selection logic,
 * which is entirely delegated to the model-tiers.ts module.
 *
 * Model grouping/filtering logic is tested in model-selector.test.ts
 * (reuses the same helpers exported from ModelSelector).
 *
 * React component render tests are not done here — the project
 * tests pure logic (helpers, transformations) without component rendering.
 */

// ─── Reset cache entre testes ─────────────────────────────────────────────────

beforeEach(() => {
  _resetTierConfigCache();
});

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const FULL_MODEL_LIST: AvailableModel[] = [
  { id: "github-copilot/claude-opus-4.6", label: "Claude Opus 4.6", description: "Thinking", thinking: true },
  { id: "github-copilot/claude-sonnet-4.6", label: "Claude Sonnet 4.6", description: "Equilíbrio" },
  { id: "github-copilot/claude-haiku-4.5", label: "Claude Haiku 4.5", description: "Rápido" },
  { id: "github-copilot/gpt-4.1", label: "GPT-4.1", description: "Versátil" },
  { id: "github-copilot/gpt-4.1-nano", label: "GPT-4.1 Nano", description: "Ultra-rápido" },
  { id: "github-copilot/gpt-5.2", label: "GPT-5.2", description: "Next-gen", thinking: true },
];

// ─── Lógica do trigger label (reproduz useMemo do componente) ─────────────────

/**
 * Reproduces the triggerLabel decision logic from ModelTierSelector.
 * The real component returns ReactNode (icon + text); here we test the
 * decision logic only, using `icon.displayName` as a stand-in string.
 */
function computeTriggerLabel(
  selectedTier: string,
  currentModel: AvailableModel | undefined,
): string {
  // ── triggerTier (mirrors component useMemo: detect by model first) ──
  let triggerTier: ReturnType<typeof resolveTierConfigs>[number] | undefined;
  if (currentModel) {
    const detected = detectTierForModel(currentModel.id);
    if (detected) triggerTier = resolveTierConfigs().find((t) => t.id === detected);
  }
  if (!triggerTier && selectedTier !== "manual") {
    triggerTier = resolveTierConfigs().find((t) => t.id === selectedTier);
  }

  // ── triggerLabel (mirrors component useMemo) ──
  if (triggerTier) {
    const modelName = currentModel?.label;
    const iconName = triggerTier.icon.displayName ?? "Icon";
    return modelName
      ? `[${iconName}] ${modelName}`
      : `[${iconName}] ${triggerTier.label}`;
  }
  return currentModel?.label ?? "...";
}

describe("lógica do trigger label", () => {
  it("tier selecionado com modelo disponível retorna ícone + nome do modelo", () => {
    const model = FULL_MODEL_LIST.find((m) => m.id === "github-copilot/claude-sonnet-4.6")!;
    expect(computeTriggerLabel("daily", model)).toBe("[Gauge] Claude Sonnet 4.6");
  });

  it("tier selecionado sem modelo retorna ícone + label do tier como fallback", () => {
    expect(computeTriggerLabel("advanced", undefined)).toBe("[Brain] Avançado");
  });

  it("tier 'manual' com modelo pertencente a um tier retorna ícone + nome do modelo", () => {
    const model = FULL_MODEL_LIST.find((m) => m.id === "github-copilot/claude-sonnet-4.6")!;
    expect(computeTriggerLabel("manual", model)).toBe("[Gauge] Claude Sonnet 4.6");
  });

  it("tier 'manual' com modelo sem tier retorna apenas nome do modelo", () => {
    const unknownModel: AvailableModel = { id: "custom/unknown", label: "Custom Model", description: "" };
    expect(computeTriggerLabel("manual", unknownModel)).toBe("Custom Model");
  });

  it("sem modelo nenhum retorna '...'", () => {
    expect(computeTriggerLabel("manual", undefined)).toBe("...");
  });

  it("tier 'basic' com modelo disponível retorna ícone + nome do modelo", () => {
    const model = FULL_MODEL_LIST.find((m) => m.id === "github-copilot/claude-haiku-4.5")!;
    expect(computeTriggerLabel("basic", model)).toBe("[Rabbit] Claude Haiku 4.5");
  });
});

// ─── Integração: seleção de tier e fallback ──────────────────────────────────

describe("integração de seleção de tier com modelo efetivo", () => {
  it("selecionar tier 'advanced' deve resolver para o melhor modelo disponível", () => {
    const result = resolveTierFallback("advanced", FULL_MODEL_LIST);
    expect(result?.actualTierId).toBe("advanced");
    // Opus é o primeiro model na lista do advanced
    expect(result?.model.id).toBe("github-copilot/claude-opus-4.6");
  });

  it("selecionar tier 'daily' deve resolver para Sonnet 4.6", () => {
    const result = resolveTierFallback("daily", FULL_MODEL_LIST);
    expect(result?.actualTierId).toBe("daily");
    expect(result?.model.id).toBe("github-copilot/claude-sonnet-4.6");
  });

  it("selecionar tier 'basic' deve resolver para Claude Haiku 4.5", () => {
    const result = resolveTierFallback("basic", FULL_MODEL_LIST);
    expect(result?.actualTierId).toBe("basic");
    expect(result?.model.id).toBe("github-copilot/claude-haiku-4.5");
  });

  it("quando tier preferido indisponível, deve usar fallback", () => {
    const noAdvanced: AvailableModel[] = [
      { id: "github-copilot/claude-sonnet-4.6", label: "Sonnet", description: "" },
    ];
    const result = resolveTierFallback("advanced", noAdvanced);
    expect(result?.actualTierId).toBe("daily");
  });
});

// ─── Lógica do footer tier label (reproduz useMemo do componente) ─────────────

/**
 * Reproduces the effectiveTierLabel useMemo logic from ModelTierSelector.
 */
function computeEffectiveTierLabel(modelId: string): string | null {
  const detected = detectTierForModel(modelId);
  if (detected) {
    const cfg = resolveTierConfigs().find((t) => t.id === detected);
    return cfg ? cfg.label : null;
  }
  return null;
}

describe("lógica do footer (modelo ativo + tier label)", () => {
  it("deve retornar label do tier para modelo pertencente a um tier", () => {
    expect(computeEffectiveTierLabel("github-copilot/claude-opus-4.6")).toBe("Avançado");
  });

  it("deve retornar null para modelo sem tier", () => {
    expect(computeEffectiveTierLabel("custom/unknown-model")).toBeNull();
  });

  it("deve retornar null para string vazia", () => {
    expect(computeEffectiveTierLabel("")).toBeNull();
  });
});

// ─── Integração: disabled state dos tiers ────────────────────────────────────

describe("estado disabled dos tier rows", () => {
  it("todos os tiers disponíveis com lista completa", () => {
    for (const tier of resolveTierConfigs()) {
      expect(isTierAvailable(tier.id, FULL_MODEL_LIST)).toBe(true);
    }
  });

  it("tier sem modelos disponíveis deve estar disabled", () => {
    const basicOnly: AvailableModel[] = [
      { id: "github-copilot/claude-haiku-4.5", label: "Haiku", description: "" },
    ];
    expect(isTierAvailable("advanced", basicOnly)).toBe(false);
    expect(isTierAvailable("daily", basicOnly)).toBe(false);
    expect(isTierAvailable("basic", basicOnly)).toBe(true);
  });
});

// ─── Integração: nome do modelo ao lado do tier label ────────────────────────

describe("nome do modelo resolvido ao lado de cada tier", () => {
  it("cada tier exibe o label do modelo resolvido", () => {
    for (const tier of resolveTierConfigs()) {
      const resolved = resolveModelForTier(tier.id, FULL_MODEL_LIST);
      expect(resolved).toBeDefined();
      expect(resolved!.label).toBeTruthy();
    }
  });

  it("advanced mostra label do modelo Opus", () => {
    const resolved = resolveModelForTier("advanced", FULL_MODEL_LIST);
    expect(resolved?.label).toBe("Claude Opus 4.6");
  });

  it("daily mostra label do modelo Sonnet", () => {
    const resolved = resolveModelForTier("daily", FULL_MODEL_LIST);
    expect(resolved?.label).toBe("Claude Sonnet 4.6");
  });

  it("basic mostra label do modelo Haiku", () => {
    const resolved = resolveModelForTier("basic", FULL_MODEL_LIST);
    expect(resolved?.label).toBe("Claude Haiku 4.5");
  });

  it("tier indisponível não resolve modelo (sem label pra exibir)", () => {
    const empty: AvailableModel[] = [];
    for (const tier of resolveTierConfigs()) {
      expect(resolveModelForTier(tier.id, empty)).toBeUndefined();
    }
  });
});

describe("match exato após remoção do prefixo de provider", () => {
  it("advanced match com github-copilot/claude-opus-4.6", () => {
    expect(resolveModelForTier("advanced", [
      { id: "github-copilot/claude-opus-4.6", label: "Opus", description: "" },
    ])?.id).toBe("github-copilot/claude-opus-4.6");
  });

  it("advanced match com anthropic/claude-sonnet-4-5 (via model ID claude-sonnet-4-5)", () => {
    expect(resolveModelForTier("advanced", [
      { id: "anthropic/claude-sonnet-4-5", label: "Sonnet 4.5", description: "" },
    ])?.id).toBe("anthropic/claude-sonnet-4-5");
  });

  it("daily match com github-copilot/gpt-4.1", () => {
    expect(resolveModelForTier("daily", [
      { id: "github-copilot/gpt-4.1", label: "GPT-4.1", description: "" },
    ])?.id).toBe("github-copilot/gpt-4.1");
  });

  it("daily NÃO match com gpt-4.1-nano (pertence ao basic)", () => {
    expect(resolveModelForTier("daily", [
      { id: "github-copilot/gpt-4.1-nano", label: "Nano", description: "" },
    ])).toBeUndefined();
  });

  it("basic match com gpt-4.1-mini via qualquer provider", () => {
    expect(resolveModelForTier("basic", [
      { id: "openai/gpt-4.1-mini", label: "Mini", description: "" },
    ])?.id).toBe("openai/gpt-4.1-mini");
  });

  it("advanced match com gpt-5.2", () => {
    expect(resolveModelForTier("advanced", [
      { id: "github-copilot/gpt-5.2", label: "GPT-5.2", description: "" },
    ])?.id).toBe("github-copilot/gpt-5.2");
  });
});

// ─── Priorização LLMaaS (anthropic sobre github-copilot) ────────────────────

// ─── Lógica de derivação do modelo da sessão (reproduz useMemo do componente) ─

/**
 * Reproduces the sessionModel useMemo logic from ModelTierSelector.
 */
function computeSessionModel(
  activeSessionId: string | null,
  sessionsMap: ReadonlyMap<string, { providerID?: string; modelID?: string }>,
): string | null {
  if (!activeSessionId) return null;
  const session = sessionsMap.get(activeSessionId);
  if (session?.providerID && session?.modelID) {
    return `${session.providerID}/${session.modelID}`;
  }
  return null;
}

describe("lógica de derivação do modelo da sessão", () => {
  it("deve retornar 'providerID/modelID' quando sessão tem ambos", () => {
    const sessions = new Map([["s1", { providerID: "github-copilot", modelID: "claude-opus-4.6" }]]);
    expect(computeSessionModel("s1", sessions)).toBe("github-copilot/claude-opus-4.6");
  });

  it("deve retornar null quando sessão não tem providerID", () => {
    const sessions = new Map([["s1", { modelID: "claude-opus-4.6" }]]);
    expect(computeSessionModel("s1", sessions)).toBeNull();
  });

  it("deve retornar null quando sessão não tem modelID", () => {
    const sessions = new Map([["s1", { providerID: "github-copilot" }]]);
    expect(computeSessionModel("s1", sessions)).toBeNull();
  });

  it("deve retornar null quando activeSessionId é null", () => {
    const sessions = new Map([["s1", { providerID: "github-copilot", modelID: "claude-opus-4.6" }]]);
    expect(computeSessionModel(null, sessions)).toBeNull();
  });

  it("deve retornar null quando sessão não existe no mapa", () => {
    const sessions = new Map<string, { providerID?: string; modelID?: string }>();
    expect(computeSessionModel("s1", sessions)).toBeNull();
  });
});

// ─── Lógica do effectiveModel (sessionModel ?? defaultModel) ─────────────────

/**
 * Reproduces the effectiveModel derivation from ModelTierSelector:
 *   const effectiveModel = sessionModel ?? defaultModel;
 *
 * Where sessionModel comes from computeSessionModel (already tested above).
 */
function computeEffectiveModel(
  sessionModel: string | null,
  defaultModel: string,
): string {
  return sessionModel ?? defaultModel;
}

describe("lógica do effectiveModel (sessionModel ?? defaultModel)", () => {
  it("quando sessão tem modelo, retorna o modelo da sessão", () => {
    expect(
      computeEffectiveModel("github-copilot/claude-opus-4.6", "github-copilot/claude-haiku-4.5"),
    ).toBe("github-copilot/claude-opus-4.6");
  });

  it("quando sessão não tem modelo, retorna o modelo padrão", () => {
    expect(
      computeEffectiveModel(null, "github-copilot/claude-sonnet-4.6"),
    ).toBe("github-copilot/claude-sonnet-4.6");
  });

  it("modelo da sessão tem prioridade mesmo quando é string vazia", () => {
    // string vazia é truthy para ?? (não é null/undefined)
    expect(computeEffectiveModel("", "github-copilot/claude-opus-4.6")).toBe("");
  });
});

// ─── Lógica de toggleSection (Set manipulation) ──────────────────────────────

/**
 * Reproduces the toggleSection callback logic from ModelTierSelector:
 *   setCollapsed((prev) => {
 *     const next = new Set(prev);
 *     if (next.has(providerId)) next.delete(providerId);
 *     else next.add(providerId);
 *     return next;
 *   });
 */
function applyToggleSection(
  prev: Set<string>,
  providerId: string,
): Set<string> {
  const next = new Set(prev);
  if (next.has(providerId)) next.delete(providerId);
  else next.add(providerId);
  return next;
}

describe("lógica de toggleSection (colapso de seções)", () => {
  it("adiciona providerId ao set quando não existe", () => {
    const prev = new Set<string>();
    const next = applyToggleSection(prev, "github-copilot");
    expect(next.has("github-copilot")).toBe(true);
  });

  it("remove providerId do set quando já existe", () => {
    const prev = new Set<string>(["github-copilot"]);
    const next = applyToggleSection(prev, "github-copilot");
    expect(next.has("github-copilot")).toBe(false);
  });

  it("não altera o set original (imutabilidade)", () => {
    const prev = new Set<string>(["anthropic"]);
    const next = applyToggleSection(prev, "github-copilot");
    expect(prev.size).toBe(1);
    expect(next.size).toBe(2);
    expect(next).not.toBe(prev);
  });

  it("múltiplos toggles alternam corretamente", () => {
    let state = new Set<string>();
    state = applyToggleSection(state, "anthropic");
    expect(state.has("anthropic")).toBe(true);

    state = applyToggleSection(state, "anthropic");
    expect(state.has("anthropic")).toBe(false);

    state = applyToggleSection(state, "anthropic");
    expect(state.has("anthropic")).toBe(true);
  });

  it("toggle de um provider não afeta outros", () => {
    const prev = new Set<string>(["anthropic", "openai"]);
    const next = applyToggleSection(prev, "openai");
    expect(next.has("anthropic")).toBe(true);
    expect(next.has("openai")).toBe(false);
  });
});

// ─── Edge cases: computeTriggerLabel ─────────────────────────────────────────

describe("computeTriggerLabel — edge cases adicionais", () => {
  it("tier inválido (não presente em resolveTierConfigs()) com modelo detectável retorna ícone + nome do modelo", () => {
    const model = FULL_MODEL_LIST.find((m) => m.id === "github-copilot/claude-opus-4.6")!;
    // "nonexistent" não é "manual" e não está em resolveTierConfigs() → cai no bloco currentModel
    expect(computeTriggerLabel("nonexistent", model)).toBe("[Brain] Claude Opus 4.6");
  });

  it("tier inválido com modelo sem tier retorna apenas o nome do modelo", () => {
    const model: AvailableModel = { id: "custom/foo", label: "Foo Model", description: "" };
    expect(computeTriggerLabel("nonexistent", model)).toBe("Foo Model");
  });

  it("tier 'manual' sem modelo retorna '...'", () => {
    expect(computeTriggerLabel("manual", undefined)).toBe("...");
  });

  it("tier 'daily' com modelo advanced mostra ícone do advanced (detecção por modelo tem prioridade)", () => {
    // tier selecionado é daily, mas modelo é opus (advanced) — detecção pelo modelo tem prioridade
    const opusModel = FULL_MODEL_LIST.find((m) => m.id === "github-copilot/claude-opus-4.6")!;
    expect(computeTriggerLabel("daily", opusModel)).toBe("[Brain] Claude Opus 4.6");
  });

  it("tier 'advanced' com modelo de label vazio retorna ícone + label do tier", () => {
    const emptyLabel: AvailableModel = { id: "github-copilot/claude-opus-4.6", label: "", description: "" };
    // label é string vazia, que é falsy → cai no fallback: ícone + tier.label
    expect(computeTriggerLabel("advanced", emptyLabel)).toBe("[Brain] Avançado");
  });
});

// ─── Sync do selectedTier quando modelo muda externamente ────────────────────

/**
 * Reproduces the useEffect sync logic added to ModelTierSelector:
 *   if model belongs to a tier → selectedTier = detected tier
 *   if model belongs to no tier → selectedTier = 'manual'
 *   if no model → no-op
 */
function computeSyncedTier(
  effectiveModel: string | null,
  currentSelectedTier: string,
): string {
  if (!effectiveModel) return currentSelectedTier;
  const detected = detectTierForModel(effectiveModel);
  if (detected) return detected;
  return "manual";
}

describe("sync do selectedTier quando modelo muda externamente", () => {
  it("modelo do tier advanced → selectedTier atualiza para 'advanced'", () => {
    expect(computeSyncedTier("github-copilot/claude-opus-4.6", "daily")).toBe("advanced");
  });

  it("modelo do tier daily → selectedTier atualiza para 'daily'", () => {
    expect(computeSyncedTier("github-copilot/claude-sonnet-4.6", "basic")).toBe("daily");
  });

  it("modelo do tier basic → selectedTier atualiza para 'basic'", () => {
    expect(computeSyncedTier("github-copilot/claude-haiku-4.5", "advanced")).toBe("basic");
  });

  it("modelo fora de qualquer tier → selectedTier vira 'manual'", () => {
    expect(computeSyncedTier("custom/unknown-model", "daily")).toBe("manual");
  });

  it("modelo já no tier correto → não muda (idempotente)", () => {
    expect(computeSyncedTier("github-copilot/claude-opus-4.6", "advanced")).toBe("advanced");
  });

  it("effectiveModel null → mantém selectedTier atual (no-op)", () => {
    expect(computeSyncedTier(null, "daily")).toBe("daily");
  });

  it("modelo de provider diferente mas mesmo model ID → detecta tier correto", () => {
    expect(computeSyncedTier("anthropic/claude-sonnet-4.6", "basic")).toBe("daily");
  });

  it("selectedTier era 'manual', modelo passa a pertencer a um tier → atualiza", () => {
    expect(computeSyncedTier("github-copilot/gpt-4.1", "manual")).toBe("daily");
  });
});
