/**
 * Ghost ModelRegistry — modelos disponíveis nos providers (Ollama + OpenRouter Free).
 *
 * Implementa ModelRegistry de @shadow/shared.
 *
 * Modelos são buscados dinamicamente do ghost-server via GET /config/providers.
 * Um fallback estático garante que o UI funciona mesmo quando o backend
 * está inacessível (primeiro boot, rede offline).
 */

import type { ModelInfo, ModelRegistry } from '@shadow/shared';
import { GHOST_URL } from '@/lib/ghost-url';

// — Types for GET /config/providers response —————————————————————————————————

interface ProviderModelResponse {
  name: string;
  status: string;
  variants: Record<string, unknown>;
  limit?: {
    context: number;
    output: number;
    prompt?: number;
  };
}

interface ProviderEntry {
  id: string;
  models: Record<string, ProviderModelResponse>;
}

interface ProvidersResponse {
  providers: ProviderEntry[];
}

// — Provider priority for default model selection —————————————————————————————
// Ollama first (local, no key), then OpenRouter Free
const PROVIDER_PRIORITY = ['ollama', 'openrouter_free'];

// — Helpers —————————————————————————————————————————————————————————————————

/** Extracts providerID from a composite model ID ("provider/model" ? "provider"). */
function providerOf(modelId: string): string {
  const slash = modelId.indexOf('/');
  return slash >= 0 ? modelId.slice(0, slash) : modelId;
}

/** Detects thinking support from variants map (has low/medium/high keys). */
function hasThinkingVariants(variants: Record<string, unknown> | undefined): boolean {
  if (!variants) return false;
  return 'low' in variants || 'medium' in variants || 'high' in variants;
}

/** Format a human-readable description from model metadata (context window, output limit). */
function formatModelDescription(model: ProviderModelResponse): string {
  const parts: string[] = [];
  if (model.limit) {
    if (model.limit.context) {
      const ctx = model.limit.context >= 1_000_000
        ? '1M'
        : '1K';
      parts.push(`${ctx} context`);
    }
    if (model.limit.output) {
      parts.push(`${model.limit.output}K output`);
    }
  }
  return parts.length > 0 ? parts.join(' · ') : model.name;
}

/**
 * Converts a GET /config/providers response to ModelInfo[].
 * Model IDs use the format "providerID/modelID" (e.g. "ollama/llama3.2").
 * 
 * Default model selection priority:
 * 1. Opus models (any version)
 * 2. Sonnet models (prefer 4.6 > 4.5)
 * 3. Thinking models (supportsThinking = true)
 * 4. First model overall
 * 
 * Within same tier, provider priority applies (github-copilot > anthropic > openai)
 */
export function convertProvidersToModels(data: ProvidersResponse): ModelInfo[] {
  const models: ModelInfo[] = [];

  // Sort providers by priority (ollama first, then openrouter_free)
  const sortedProviders = [...data.providers].sort((a, b) => {
    const aIdx = PROVIDER_PRIORITY.indexOf(a.id);
    const bIdx = PROVIDER_PRIORITY.indexOf(b.id);
    // Unknown providers go to the end
    const aPrio = aIdx === -1 ? 999 : aIdx;
    const bPrio = bIdx === -1 ? 999 : bIdx;
    return aPrio - bPrio;
  });

  for (const provider of sortedProviders) {
    for (const [modelId, model] of Object.entries(provider.models)) {
      const supportsThinking = hasThinkingVariants(model.variants);
      const info: ModelInfo = {
        id: `${provider.id}/${modelId}`,
        displayName: model.name,
        description: formatModelDescription(model),
        supportsThinking,
      };
      models.push(info);
    }
  }

  // Find the best default model
  const defaultModel = findDefaultModel(models);
  if (defaultModel) {
    defaultModel.isDefault = true;
  }

  return models;
}

/**
 * Finds the best model to use as default based on priority:
 * 1. Opus models (any version)
 * 2. Sonnet models (prefer 4.6 > 4.5)
 * 3. Thinking models (supportsThinking = true)
 * 4. First model overall
 * 
 * Within same tier, provider priority applies (github-copilot > anthropic > openai)
 */
export function findDefaultModel(models: ModelInfo[]): ModelInfo | undefined {
  if (models.length === 0) return undefined;

  // Helper to check if model matches a pattern (case-insensitive)
  const matches = (modelId: string, patterns: string[]): boolean =>
    patterns.some((p) => modelId.toLowerCase().includes(p.toLowerCase()));

  // Provider priority for tie-breaking
  const providerPriority = (id: string): number => {
    const provider = providerOf(id);
    if (provider === 'github-copilot') return 0;
    if (provider === 'anthropic') return 1;
    if (provider === 'openai') return 2;
    return 999;
  };

  // Tier 1: Opus (any version)
  const opusModels = models.filter((m) => matches(m.id, ['opus']));
  if (opusModels.length > 0) {
    // Sort by version (4.6 > 4.5 > 4) then by provider priority
    opusModels.sort((a, b) => {
      const aVer = a.id.includes('4.6') ? 3 : a.id.includes('4.5') ? 2 : a.id.includes('4') ? 1 : 0;
      const bVer = b.id.includes('4.6') ? 3 : b.id.includes('4.5') ? 2 : b.id.includes('4') ? 1 : 0;
      if (bVer !== aVer) return bVer - aVer;
      return providerPriority(a.id) - providerPriority(b.id);
    });
    return opusModels[0];
  }

  // Tier 2: Sonnet (prefer 4.6 > 4.5)
  const sonnetModels = models.filter((m) => matches(m.id, ['sonnet']));
  if (sonnetModels.length > 0) {
    sonnetModels.sort((a, b) => {
      const aVer = a.id.includes('4.6') ? 2 : a.id.includes('4.5') ? 1 : 0;
      const bVer = b.id.includes('4.6') ? 2 : b.id.includes('4.5') ? 1 : 0;
      if (bVer !== aVer) return bVer - aVer;
      return providerPriority(a.id) - providerPriority(b.id);
    });
    return sonnetModels[0];
  }

  // Tier 3: Thinking models
  const thinkingModels = models.filter((m) => m.supportsThinking);
  if (thinkingModels.length > 0) {
    thinkingModels.sort((a, b) => providerPriority(a.id) - providerPriority(b.id));
    return thinkingModels[0];
  }

  // Tier 4: First model
  return models[0];
}

export class WolfModelRegistry implements ModelRegistry {
  /** Providers autenticados — quando vazio, mostra todos (fallback permissivo). */
  private authenticatedProviders = new Set<string>();

  /** Dynamic models fetched from backend. Empty = not yet loaded. */
  private dynamicModels: ModelInfo[] = [];

  /** Whether we've successfully fetched models at least once. */
  private hasFetched = false;

  /**
   * Atualiza a lista de providers autenticados.
   * Chamado pelo bridge após checar GET /provider/auth.
   */
  setAuthenticatedProviders(providerIds: string[]): void {
    this.authenticatedProviders = new Set(providerIds);
  }

  /**
   * Fetches models from ghost-server GET /config/providers and auth status
   * from GET /provider/auth in parallel. Single call to refresh everything.
   * Returns the IDs of authenticated providers.
   */
  async refreshAuth(): Promise<string[]> {
    // Fetch both in parallel
    const [authIds] = await Promise.all([
      this.fetchAuth(),
      this.fetchModels(),
    ]);
    return authIds;
  }

  /**
   * Fetch models only (no auth refresh). Called on initialize.
   */
  async refreshModels(): Promise<void> {
    await this.fetchModels();
  }

  /** All models — dynamic only, no static fallback. */
  private allModels(): ModelInfo[] {
    return this.dynamicModels;
  }

  getAll(): ModelInfo[] {
    const all = this.allModels();
    // Se não temos info de auth (ainda não fez refresh), mostra tudo (fallback permissivo)
    if (this.authenticatedProviders.size === 0) return all;
    return all.filter((m) => this.authenticatedProviders.has(providerOf(m.id)));
  }

  getDefault(): ModelInfo | undefined {
    const available = this.getAll();
    // Re-run default logic on filtered list (isDefault may point to a filtered-out model)
    return findDefaultModel(available) ?? available[0];
  }

  getById(id: string): ModelInfo | undefined {
    // Search ALL models (inclusive inativos) — usado para resolver
    // sessões que foram criadas quando o provider estava ativo.
    return this.allModels().find((m) => m.id === id);
  }

  getModelListForPrompt(): string {
    return this.getAll().map((m) => {
      const thinking = m.supportsThinking ? ' (suporta thinking)' : '';
      return `- ${m.displayName}${thinking}`;
    }).join('\n');
  }

  // — Private fetch methods —————————————————————————————————————————————————

  private async fetchAuth(): Promise<string[]> {
    try {
      const res = await fetch(`${GHOST_URL}/provider/auth`);
      if (!res.ok) return [];
      const data: Record<string, { authenticated?: boolean }> = await res.json();
      const ids = Object.entries(data)
        .filter(([, v]) => v.authenticated === true)
        .map(([k]) => k);
      this.setAuthenticatedProviders(ids);
      return ids;
    } catch {
      return [];
    }
  }

  private async fetchModels(): Promise<void> {
    try {
      const res = await fetch(`${GHOST_URL}/config/providers`);
      if (!res.ok) return;
      const data: ProvidersResponse = await res.json();
      const models = convertProvidersToModels(data);
      if (models.length > 0) {
        this.dynamicModels = models;
        this.hasFetched = true;
      }
    } catch {
      // Keep fallback models — no-op on failure.
    }
  }
}
