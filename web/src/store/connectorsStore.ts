import { create } from "zustand";

import { useMCPStore, type MCPServer } from "./mcpStore";
import { subscribeToFlag } from "./flagsStore";
import { FLAGS } from "../lib/flag-keys";
import { resolveConnectorsCatalog } from "../lib/flags/derived";
import {
  DEFAULT_CONNECTOR_ICON,
} from "../data/connectors";
import type {
  ConnectorDefinition,
  ConnectorMCPConfig,
  ConnectorStatus,
  ConnectorWithState,
} from "../types/connectors";

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Builds a Set of mcpServerKeys from a catalog.
 * Used for fast detection of custom connectors.
 */
function buildOfficialKeysSet(catalog: ConnectorDefinition[]): Set<string> {
  return new Set(catalog.map((c) => c.mcpServerKey));
}

/**
 * Derives connector status from the corresponding MCPServer.
 * If the server doesn't exist or is disabled → disconnected.
 */
function deriveStatus(mcpServer: MCPServer | undefined): ConnectorStatus {
  if (!mcpServer?.enabled) return "disconnected";
  return (mcpServer.status as ConnectorStatus) ?? "connecting";
}

/**
 * Combines static definitions (catalog) with runtime state (mcpStore)
 * to produce the ConnectorWithState list for official connectors.
 */
function deriveConnectorStates(
  definitions: ConnectorDefinition[],
  mcpServers: MCPServer[],
): ConnectorWithState[] {
  return definitions.map((def) => {
    const mcp = mcpServers.find((s) => s.key === def.mcpServerKey);
    return {
      ...def,
      status: deriveStatus(mcp),
      toolCount: mcp?.toolCount,
      errorMessage: mcp?.statusError,
      authUrl: mcp?.authUrl,
      serverType: mcp?.type,
      serverUrl: mcp?.url,
      serverCommand: mcp?.command,
      serverName: mcp?.serverName,
      serverVersion: mcp?.version,
    };
  });
}

/**
 * Derives custom connectors from MCP servers that are NOT in the official catalog.
 * Each server becomes a ConnectorWithState with category "custom".
 */
function deriveCustomConnectors(
  mcpServers: MCPServer[],
  officialKeys: Set<string>,
): ConnectorWithState[] {
  return mcpServers
    .filter((s) => !officialKeys.has(s.key) && !s.key.startsWith("plugin-"))
    .map((mcp) => ({
      id: `custom-${mcp.key}`,
      name: mcp.serverName || mcp.key,
      description: mcp.url || mcp.command || "Servidor MCP personalizado",
      iconSvg: DEFAULT_CONNECTOR_ICON,
      tier: "custom" as const,
      mcpServerKey: mcp.key,
      category: "custom" as const,
      auth: { type: "none" as const },
      status: deriveStatus(mcp),
      toolCount: mcp.toolCount,
      errorMessage: mcp.statusError,
      authUrl: mcp.authUrl,
      serverType: mcp.type,
      serverUrl: mcp.url,
      serverCommand: mcp.command,
      serverName: mcp.serverName,
      serverVersion: mcp.version,
      isCustom: true,
    }));
}

// ─── Store ────────────────────────────────────────────────────────────────────

interface ConnectorsState {
  /** Official connectors (Houston catalog) with runtime state derived from mcpStore */
  connectors: ConnectorWithState[];

  /** Custom connectors (user MCPs not present in the catalog) */
  customConnectors: ConnectorWithState[];

  /**
   * Activates a connector (official or custom).
   * Services: toggle + reconnect.
   * Tools/Custom: toggle to enable.
   */
  connect: (connectorId: string) => Promise<void>;

  /**
   * Deactivates a connector (official or custom).
   * Calls mcpStore.toggleServer() to disable.
   */
  disconnect: (connectorId: string) => Promise<void>;

  /**
   * Recalculates state from mcpStore + Houston flag.
   * Called by subscribe and as a fallback on component mount.
   * If mcpStore is empty, forces importFromConfig to populate.
   */
  _refresh: () => void;
}

export const useConnectorsStore = create<ConnectorsState>()((set, get) => {
  // ── Initial derivation ──────────────────────────────────────────
  const initialCatalog = resolveConnectorsCatalog();
  const initialOfficialKeys = buildOfficialKeysSet(initialCatalog);
  const initialServers = useMCPStore.getState().servers;
  const initialConnectors = deriveConnectorStates(
    initialCatalog,
    initialServers,
  );
  const initialCustom = deriveCustomConnectors(initialServers, initialOfficialKeys);

  // ── Subscribe to mcpStore to react to status changes ──────
  // Zustand vanilla subscribe — receives entire state, no selector.
  // We compare servers by reference to avoid unnecessary recalculations.
  let prevServers = initialServers;
  useMCPStore.subscribe((state) => {
    if (state.servers !== prevServers) {
      prevServers = state.servers;
      const catalog = resolveConnectorsCatalog();
      const officialKeys = buildOfficialKeysSet(catalog);
      set({
        connectors: deriveConnectorStates(catalog, state.servers),
        customConnectors: deriveCustomConnectors(state.servers, officialKeys),
      });
    }
  });

  // ── Subscribe to flagsStore to react to catalog changes ──
  // Reacts only when the CONNECTORS_CATALOG flag value changes.
  subscribeToFlag(FLAGS.CONNECTORS_CATALOG.key, () => {
    const catalog = resolveConnectorsCatalog();
    const officialKeys = buildOfficialKeysSet(catalog);
    const servers = useMCPStore.getState().servers;
    set({
      connectors: deriveConnectorStates(catalog, servers),
      customConnectors: deriveCustomConnectors(servers, officialKeys),
    });
    void syncCatalogUrls().catch((err) =>
      console.error("[connectorsStore] Failed to sync catalog URLs", err),
    );
  });

  /**
   * Finds a connector (official or custom) by ID and returns its mcpServerKey.
   */
  function findMcpServerKey(connectorId: string): string | undefined {
    const catalog = resolveConnectorsCatalog();
    const official = catalog.find((c) => c.id === connectorId);
    if (official) return official.mcpServerKey;

    const custom = get().customConnectors.find((c) => c.id === connectorId);
    return custom?.mcpServerKey;
  }

  /**
   * Finds an official connector definition by ID.
   * Used to access mcpConfig for auto-provisioning.
   */
  function findConnectorDef(connectorId: string): ConnectorDefinition | undefined {
    return resolveConnectorsCatalog().find((c) => c.id === connectorId);
  }

  /**
   * Provisions an MCP server on the backend from the catalog-embedded config.
   * Called when the user clicks "Conectar" and the server doesn't exist in mcpStore.
   */
  async function provisionFromCatalog(
    mcpKey: string,
    mcpConfig: ConnectorMCPConfig,
    mcpState: ReturnType<typeof useMCPStore.getState>,
  ): Promise<void> {
    if (mcpConfig.type === "remote" && mcpConfig.url) {
      await mcpState.addServer(mcpKey, mcpConfig.url, mcpConfig.env, mcpConfig.headers);
    } else if (mcpConfig.type === "stdio" && mcpConfig.command) {
      await mcpState.addStdioServer(mcpKey, mcpConfig.command, mcpConfig.args, mcpConfig.env);
    }
  }

  /**
   * Syncs server URLs from the catalog flag to the persisted mcpStore.
   * If a connector's URL changed (e.g. flag switched from PRD to QA),
   * removes the old server and re-adds it with the new URL.
   * The mcpStore subscribe handler will re-derive connector states after each change.
   *
   * Serialized: only one sync runs at a time; extra calls while in-flight
   * cause at most one additional run after the current one finishes.
   */
  let syncInFlight: Promise<void> | null = null;
  let syncQueued = false;

  async function syncCatalogUrls(): Promise<void> {
    if (syncInFlight) {
      syncQueued = true;
      return syncInFlight;
    }

    const runSync = async () => {
      const catalog = resolveConnectorsCatalog();
      for (const def of catalog) {
        if (!def.mcpConfig?.url) continue;
        const servers = useMCPStore.getState().servers;
        const existing = servers.find((s) => s.key === def.mcpServerKey);
        if (!existing || existing.url === def.mcpConfig.url) continue;

        const wasEnabled = existing.enabled;
        const mergedEnv = existing.env ?? def.mcpConfig.env;
        const mergedHeaders = existing.headers ?? def.mcpConfig.headers;
        await useMCPStore.getState().removeServer(def.mcpServerKey);
        await useMCPStore.getState().addServer(
          def.mcpServerKey,
          def.mcpConfig.url,
          mergedEnv,
          mergedHeaders,
        );
        if (!wasEnabled) {
          await useMCPStore.getState().toggleServer(def.mcpServerKey);
        }
      }
    };

    syncInFlight = runSync().finally(() => {
      const shouldRerun = syncQueued;
      syncQueued = false;
      syncInFlight = null;
      if (shouldRerun) {
        void syncCatalogUrls().catch((err) =>
          console.error("[connectorsStore] Failed to re-sync catalog URLs", err),
        );
      }
    });
    return syncInFlight;
  }

  async function ensureServerEnabled(
    server: { enabled: boolean; status?: string },
    mcpKey: string,
    mcpState: ReturnType<typeof useMCPStore.getState>,
  ): Promise<void> {
    if (!server.enabled) {
      await mcpState.toggleServer(mcpKey);
    } else if (server.status === "error" || server.status === "disconnected") {
      await mcpState.reconnectServer(mcpKey);
    }
  }

  async function provisionOrImportServer(
    connectorId: string,
    mcpKey: string,
    mcpState: ReturnType<typeof useMCPStore.getState>,
  ): Promise<void> {
    await mcpState.importFromConfig();
    const afterImport = useMCPStore.getState();
    const imported = afterImport.servers.find((s) => s.key === mcpKey);

    if (imported) {
      await ensureServerEnabled(imported, mcpKey, afterImport);
    } else {
      const def = findConnectorDef(connectorId);
      if (def?.mcpConfig) {
        await provisionFromCatalog(mcpKey, def.mcpConfig, afterImport);
      }
    }
  }

  return {
    connectors: initialConnectors,
    customConnectors: initialCustom,

    connect: async (connectorId: string) => {
      const mcpKey = findMcpServerKey(connectorId);
      if (!mcpKey) return;

      const mcpState = useMCPStore.getState();
      const existing = mcpState.servers.find((s) => s.key === mcpKey);

      if (existing) {
        await ensureServerEnabled(existing, mcpKey, mcpState);
      } else {
        await provisionOrImportServer(connectorId, mcpKey, mcpState);
      }

      // After the action, force importFromConfig to ensure mcpStore
      // reflects the real backend state (triggers subscribe → updates connectors)
      await useMCPStore.getState().importFromConfig();
    },

    disconnect: async (connectorId: string) => {
      const mcpKey = findMcpServerKey(connectorId);
      if (!mcpKey) return;

      const mcpState = useMCPStore.getState();
      const existing = mcpState.servers.find((s) => s.key === mcpKey);

      if (existing?.enabled) {
        await mcpState.toggleServer(mcpKey);
      }
    },

    _refresh: () => {
      const mcpState = useMCPStore.getState();
      const { servers } = mcpState;
      const catalog = resolveConnectorsCatalog();
      const officialKeys = buildOfficialKeysSet(catalog);

      set({
        connectors: deriveConnectorStates(catalog, servers),
        customConnectors: deriveCustomConnectors(servers, officialKeys),
      });

      // If mcpStore has no servers for any of our connectors,
      // importFromConfig probably hasn't run or the bridge failed.
      // Force import to populate mcpStore (triggers subscribe → updates).
      const hasConnectorServers = catalog.some((def) =>
        servers.some((s) => s.key === def.mcpServerKey),
      );
      if (hasConnectorServers) {
        void syncCatalogUrls().catch((err) =>
          console.error("[connectorsStore] Failed to sync catalog URLs", err),
        );
      } else {
        mcpState
          .importFromConfig()
          .then(() => {
            void syncCatalogUrls().catch((err) =>
              console.error("[connectorsStore] Failed to sync catalog URLs after import", err),
            );
          })
          .catch((err) =>
            console.error("[connectorsStore] Failed to import MCP config", err),
          );
      }
    },
  };
});
