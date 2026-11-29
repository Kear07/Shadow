/**
 * Model Tiers — declarative tier configuration for models.
 *
 * Each tier groups models by usage profile (advanced, daily, basic).
 * The tier selector replaces the flat dropdown when the MODEL_UI_TIERS flag is active.
 *
 * Each tier contains a `models` list with exact model IDs (without the provider prefix).
 * Matching strips the provider prefix from the full model ID (e.g.
 * `github-copilot/claude-opus-4.6` → `claude-opus-4.6`) and compares against the list.
 *
 * Tier definitions come exclusively from the Houston flag `shadow_model_tiers_config`
 * (via `resolveTierConfigs()`). When the flag is absent, empty, or invalid,
 * `resolveTierConfigs()` returns an empty array and the tier selector should not render.
 */

import type { AvailableModel } from '@/lib/constants';
import { FLAGS } from '@/lib/flag-keys';
import { useFlagsStore } from '@/store/flagsStore';
import { BotMessageSquare, Brain, Gauge, Rabbit, type LucideIcon } from 'lucide-react';

// ─── Types ──────────────────────────────────────────────────────────────────

export type TierId = 'advanced' | 'daily' | 'basic' | 'manual';

export interface TierConfig {
  readonly id: TierId;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly description: string;
  /** Tags displayed as badges on the tier row */
  readonly tags: readonly string[];
  /**
   * Exact model IDs (without provider prefix) matched against available models.
   * Order matters: first match in the available models list wins as the
   * "preferred" model for the tier.
   */
  readonly models: readonly string[];
}

// ─── Serializable entry (Houston JSON) ──────────────────────────────────────

/**
 * Lightweight shape of a tier entry as stored in the Houston flag JSON.
 * Non-serializable fields (LucideIcon) are represented as strings.
 */
export interface TierConfigEntry {
  id: string;
  label: string;
  /** Icon name — must be a key in TIER_ICON_MAP */
  icon: string;
  description: string;
  tags: string[];
  /** Exact model IDs (without provider prefix) */
  models: string[];
}

// ─── Icon name → LucideIcon map ─────────────────────────────────────────────

export const TIER_ICON_MAP: Record<string, LucideIcon> = {
  brain: Brain,
  gauge: Gauge,
  rabbit: Rabbit,
};

const DEFAULT_TIER_ICON: LucideIcon = BotMessageSquare;

// ─── Parser + Validator ─────────────────────────────────────────────────────

const VALID_TIER_IDS = new Set<string>(['advanced', 'daily', 'basic']);

/**
 * Validates at runtime whether an unknown object is a valid TierConfigEntry.
 * Protects against malformed JSON from Houston (missing fields, wrong types).
 */
export function isValidTierEntry(e: unknown): e is TierConfigEntry {
  if (typeof e !== 'object' || e === null) return false;
  const obj = e as Record<string, unknown>;
  return (
    typeof obj.id === 'string' && VALID_TIER_IDS.has(obj.id) &&
    typeof obj.label === 'string' && obj.label.length > 0 &&
    typeof obj.icon === 'string' && obj.icon.length > 0 &&
    typeof obj.description === 'string' &&
    Array.isArray(obj.tags) && obj.tags.every((t: unknown) => typeof t === 'string') &&
    Array.isArray(obj.models) && obj.models.length > 0 &&
    obj.models.every((m: unknown) => typeof m === 'string' && m.length > 0)
  );
}

/**
 * Converts a validated TierConfigEntry to a full TierConfig.
 * Resolves icon name → LucideIcon and copies model IDs directly.
 */
export function tierEntryToConfig(entry: TierConfigEntry): TierConfig {
  return {
    id: entry.id as TierId,
    label: entry.label,
    icon: TIER_ICON_MAP[entry.icon] ?? DEFAULT_TIER_ICON,
    description: entry.description,
    tags: entry.tags,
    models: entry.models,
  };
}

/**
 * Parses the Houston tier config JSON and converts to TierConfig[].
 * Filters out malformed entries without breaking the whole config.
 * Returns null if the JSON is invalid or ALL entries are malformed.
 */
export function parseTierConfigJson(json: string): TierConfig[] | null {
  try {
    const raw: unknown = JSON.parse(json);
    if (!Array.isArray(raw)) return null;
    const valid = raw.filter(isValidTierEntry);
    if (valid.length === 0 && raw.length > 0) return null;
    return valid.map(tierEntryToConfig);
  } catch {
    return null;
  }
}

// ─── Memoized resolver ──────────────────────────────────────────────────────

/**
 * Cache to avoid repeated JSON.parse when the flag hasn't changed.
 * Resets automatically when the flag value changes (string comparison).
 */
let _cachedTierJson: string | null = null;
let _cachedTierConfigs: readonly TierConfig[] = [];

/**
 * Resolves the tier configs from the Houston flag.
 * Memoized by JSON string reference — only runs JSON.parse when the value changes.
 * Returns empty array when flag is absent, empty, or invalid (tier selector should not render).
 */
export function resolveTierConfigs(): readonly TierConfig[] {
  const json = useFlagsStore
    .getState()
    .stringValue(FLAGS.MODEL_TIERS_CONFIG.key);
  if (json === _cachedTierJson) return _cachedTierConfigs;
  _cachedTierJson = json;
  _cachedTierConfigs = json
    ? (parseTierConfigJson(json) ?? [])
    : [];
  return _cachedTierConfigs;
}

/** Resets the tier config cache (for testing). */
export function _resetTierConfigCache(): void {
  _cachedTierJson = null;
  _cachedTierConfigs = [];
}

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Strips the provider prefix from a full model ID.
 * e.g. "github-copilot/claude-opus-4.6" → "claude-opus-4.6"
 * Returns the original string if no "/" is found.
 */
export function stripProvider(modelId: string): string {
  const slash = modelId.indexOf('/');
  return slash >= 0 ? modelId.slice(slash + 1) : modelId;
}

/** Returns the TierConfig for a given id, or undefined. */
export function getTierConfig(id: TierId): TierConfig | undefined {
  const configs = resolveTierConfigs();
  return configs.find((t) => t.id === id);
}

/**
 * Resolves the best available model for a tier.
 *
 * Iterates through the tier's model IDs in priority order, returning the first
 * model in `availableModels` whose ID (after stripping the provider prefix)
 * matches exactly. Returns `undefined` if no model matches (provider offline /
 * no models loaded).
 */
export function resolveModelForTier(
  tierId: TierId,
  availableModels: readonly AvailableModel[],
): AvailableModel | undefined {
  if (tierId === 'manual') return undefined;

  const tier = getTierConfig(tierId);
  if (!tier) return undefined;

  for (const modelName of tier.models) {
    const match = availableModels.find((m) => stripProvider(m.id) === modelName);
    if (match) return match;
  }

  return undefined;
}

/**
 * Fallback chain: advanced → daily → basic.
 *
 * When the preferred tier has no available models, walks the chain to find
 * the first tier that resolves. Returns `undefined` only if ALL tiers fail.
 */
const FALLBACK_ORDER: readonly TierId[] = ['advanced', 'daily', 'basic'];

export function resolveTierFallback(
  preferredTierId: TierId,
  availableModels: readonly AvailableModel[],
): { model: AvailableModel; actualTierId: TierId } | undefined {
  // Try preferred first
  const preferred = resolveModelForTier(preferredTierId, availableModels);
  if (preferred) return { model: preferred, actualTierId: preferredTierId };

  // Walk fallback chain (skip preferred since we already tried)
  for (const fallbackId of FALLBACK_ORDER) {
    if (fallbackId === preferredTierId) continue;
    const fallback = resolveModelForTier(fallbackId, availableModels);
    if (fallback) return { model: fallback, actualTierId: fallbackId };
  }

  return undefined;
}

/**
 * Detects which tier (if any) a given model ID belongs to.
 * Strips the provider prefix and checks for exact match in each tier's models list.
 * Returns the first matching tier, or `undefined` for manual/unmatched models.
 */
export function detectTierForModel(modelId: string): TierId | undefined {
  const configs = resolveTierConfigs();
  const stripped = stripProvider(modelId);
  for (const tier of configs) {
    if (tier.models.includes(stripped)) {
      return tier.id;
    }
  }
  return undefined;
}

/**
 * Checks whether a tier has at least one available model.
 */
export function isTierAvailable(
  tierId: TierId,
  availableModels: readonly AvailableModel[],
): boolean {
  return resolveModelForTier(tierId, availableModels) !== undefined;
}
