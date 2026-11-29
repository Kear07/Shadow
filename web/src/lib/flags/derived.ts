/**
 * Derived flag selectors — memoized parsers for JSON flag values.
 *
 * These selectors centralize the JSON.parse + memoization that was previously
 * scattered across connectorsStore, model-tiers.ts, and pluginStore.
 *
 * Each selector reads from useFlagsStore.getState() and caches by raw JSON string.
 * Safe to call from any context (store init, component render, event handler).
 */

import { useFlagsStore } from "@/store/flagsStore";
import { FLAGS } from "./keys.generated";
import type { ConnectorDefinition } from "@/types/connectors";
import {
  FALLBACK_CONNECTORS,
  parseCatalogJson,
} from "@/data/connectors";

// ─── Connectors Catalog ──────────────────────────────────────────────────────

let _cachedCatalogJson: string | null = null;
let _cachedCatalog: ConnectorDefinition[] = FALLBACK_CONNECTORS;

/**
 * Resolves the official connectors catalog from the Houston flag.
 * Memoized by JSON string — only runs JSON.parse when the value changes.
 * Falls back to hardcoded catalog if JSON is invalid or empty.
 */
export function resolveConnectorsCatalog(): ConnectorDefinition[] {
  const json = useFlagsStore
    .getState()
    .stringValue(FLAGS.CONNECTORS_CATALOG.key);
  if (json === _cachedCatalogJson) return _cachedCatalog;
  _cachedCatalogJson = json;
  _cachedCatalog = json
    ? (parseCatalogJson(json) ?? FALLBACK_CONNECTORS)
    : FALLBACK_CONNECTORS;
  return _cachedCatalog;
}

/** Resets the catalog cache (for testing). */
export function _resetCatalogCache(): void {
  _cachedCatalogJson = null;
  _cachedCatalog = FALLBACK_CONNECTORS;
}

// ─── Banned Plugins ──────────────────────────────────────────────────────────

let _cachedBannedJson: string | null = null;
let _cachedBannedSet: Set<string> = new Set();

/**
 * Resolves the banned plugins list from the Houston flag.
 * Memoized by JSON string — only parses when the value changes.
 * Returns empty Set on parse error (fail-open: no plugins banned).
 */
export function resolveBannedPlugins(): Set<string> {
  const json = useFlagsStore
    .getState()
    .stringValue(FLAGS.BANNED_PLUGINS.key);
  if (json === _cachedBannedJson) return _cachedBannedSet;
  _cachedBannedJson = json;
  if (!json || json === "[]") {
    _cachedBannedSet = new Set();
    return _cachedBannedSet;
  }
  try {
    const ids: unknown = JSON.parse(json);
    if (Array.isArray(ids)) {
      _cachedBannedSet = new Set(ids.filter((id): id is string => typeof id === "string"));
    } else {
      _cachedBannedSet = new Set();
    }
  } catch {
    _cachedBannedSet = new Set();
  }
  return _cachedBannedSet;
}

/** Resets the banned plugins cache (for testing). */
export function _resetBannedCache(): void {
  _cachedBannedJson = null;
  _cachedBannedSet = new Set();
}
