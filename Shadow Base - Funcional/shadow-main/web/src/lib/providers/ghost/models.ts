/**
 * Wolf ModelRegistry — modelos disponíveis nos providers.
 *
 * Implementa ModelRegistry de @shadow/shared.
 *
 * Modelos são buscados dinamicamente do ghost-server via GET /config/providers.
 * Um fallback estático garante que o UI funciona mesmo quando o backend
 * está inacessível (primeiro boot, rede offline).
 */

import type { ModelInfo, ModelRegistry } from '@shadow/shared';

const GHOST_URL = process.env.NEXT_PUBLIC_GHOST_URL || 'http://127.0.0.1:4080';

// ─── Types for GET /config/providers response ──────────────────────────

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

// ─── Provider priority for default model selection ─────────────────────
// Anthropic first (direct API), then others
const PROVIDER_PRIORITY = ['github-copilot', 'anthropic', 'openai'];

// ─── Preferred default model patterns (searched by regex in model ID) ──
// Ordered by preference: newest version first, then broader fallbacks.
const PREFERRED_DEFAULT_PATTERNS = [
  /opus[_-]?4[._-]?6/i,  // opus 4.6 first (newest)
  /opus/i,                // any opus variant
  /sonnet[_-]?4[._-]?6/i, // sonnet 4.6
  /sonnet/i,              // any sonnet variant
];

// ─── Helpers ───────────────────────────────────────────────────────────

/** Extracts providerID from a composite model ID ("provider/model" → "provider"). */
function providerOf(modelId: string): string {
  const slash = modelId.indexOf('/');
  return slash >= 0 ? modelId.slice(0, slash) : modelId;
}

/** Detects thinking support from variants map (has low/medium/high keys). */
function hasThinkingVariants(variants: Record<string, unknown> | undefined): boolean {
  if (!variants) return false;
  return 'low' in variants || 'medium' in variants || 'high' in variants;
}

/** Strip provider suffix like " (Copilot)" from display names. */
function cleanDisplayName(name: string): string {
  return name.replace(/ \((?:Copilot|Direct)\)$/, '');
}

/** Format a human-readable description from model metadata (context window, output limit). */
function formatModelDescription(model: ProviderModelResponse): string {
  const parts: string[] = [];
  if (model.limit) {
    if (model.limit.context) {
      const ctx = model.limit.context >= 1_000_000
        ? `${(model.limit.context / 1_000_000).toFixed(0)}M`
        : `${(model.limit.context / 1000).toFixed(0)}K`;
      parts.push(`${ctx} context`);
    }
    if (model.limit.output) {
      parts.push(`${(model.limit.output / 1000).toFixed(0)}K output`);
    }
  }
  return parts.length > 0 ? parts.join(' · ') : model.name;
}

/**
 * Converts a GET /config/providers response to ModelInfo[].
 * Model IDs use the format "providerID/modelID" (e.g. "anthropic/claude-sonnet-4-5").
 * 
 * Default model selection priority:
 * 1. Anthropic opus (if available)
 * 2. Any opus from prioritized providers
 * 3. First thinking-capable model from prioritized providers
 * 4. First model overall
 */
export function convertProvidersToModels(data: ProvidersResponse): ModelInfo[] {
  const models: ModelInfo[] = [];

  // Sort providers by priority (anthropic first)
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
        displayName: cleanDisplayName(model.name),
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
 * 1. Preferred pattern (opus) from prioritized providers
 * 2. Secondary pattern (sonnet) from prioritized providers
 * 3. First thinking-capable model
 * 4. First model
 *
 * Patterns use regex to handle version variations (opus-4, opus-4.5, opus-4.6, etc).
 */
export function findDefaultModel(models: ModelInfo[]): ModelInfo | undefined {
  if (models.length === 0) return undefined;

  // Try each preferred pattern in order, across prioritized providers
  for (const pattern of PREFERRED_DEFAULT_PATTERNS) {
    // First try prioritized providers in order
    for (const providerId of PROVIDER_PRIORITY) {
      const match = models.find(
        (m) => providerOf(m.id) === providerId && pattern.test(m.id)
      );
      if (match) return match;
    }
    // Then try any provider
    const anyMatch = models.find((m) => pattern.test(m.id));
    if (anyMatch) return anyMatch;
  }

  // Fallback: first thinking-capable model (already sorted by provider priority)
  const thinkingModel = models.find((m) => m.supportsThinking);
  if (thinkingModel) return thinkingModel;

  // Last resort: first model overall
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
      return `- \`${m.id}\`: ${m.displayName}${thinking}`;
    }).join('\n');
  }

  // ─── Private fetch methods ─────────────────────────────────────────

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
