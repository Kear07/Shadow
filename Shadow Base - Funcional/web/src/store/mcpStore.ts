/**
 * MCP Store — Gerenciamento de servidores MCP.
 *
 * Fonte de verdade ÚNICA: ghost-server.
 *   - CONFIG: ghost-server Config API (GET/PATCH /config)
 *   - STATUS: ghost-server (GET /mcp/health — runtime status)
 *
 * Sem localStorage — o estado inteiro é transiente.
 * Ao abrir a aba MCP ou o McpSelector, `importFromConfig()` busca
 * a config atual do ghost-server via bridge.mcp.importServers().
 *
 * Fluxo:
 * 1. Usuário add/remove/toggle → PATCH /config no ghost-server
 * 2. ghost-server aplica hot reload (Reconcile MCP) — NÃO precisa de restart
 * 3. Refresh status → GET /mcp/health no ghost-server (connected/error/tools count)
 */

import { create } from 'zustand';
import { getActiveBridge } from './providerStore';

// ─── Tipos ────────────────────────────────────────────────────────

/** Payload do evento SSE `mcp.status` emitido pelo ghost-server. */
export interface MCPStatusEvent {
  key: string;
  status: string;
  error?: string;
  tools?: number;
  auth_url?: string;
}

/** Servidor MCP gerenciado pela store */
export interface MCPServer {
  /** Identificador único (usado como chave no config) */
  key: string;
  /** Tipo de conexão: remote (HTTP/SSE) ou stdio (subprocesso local) */
  type: 'remote' | 'stdio';
  /** URL do servidor MCP remoto (apenas para type 'remote') */
  url?: string;
  /** Comando para iniciar o servidor (apenas para type 'stdio') */
  command?: string;
  /** Argumentos do comando (apenas para type 'stdio') */
  args?: string[];
  /** Variáveis de ambiente (tokens, API keys, etc.) */
  env?: Record<string, string>;
  /** Custom HTTP headers para servidores remote (e.g. Authorization, API keys) */
  headers?: Record<string, string>;
  /** Se está ativo */
  enabled: boolean;
  /** Status de conexão (vem do ghost-server) */
  status?: 'connected' | 'disconnected' | 'error' | 'connecting' | 'auth_required';
  /** Contagem de tools registradas (vem do ghost-server) */
  toolCount?: number;
  /** Mensagem de erro (vem do ghost-server) */
  statusError?: string;
  /** Nome do servidor MCP (reportado na inicialização) */
  serverName?: string;
  /** Versão do servidor MCP (reportada na inicialização) */
  version?: string;
  /** OAuth authorization URL (when status == auth_required) */
  authUrl?: string;
}

interface MCPState {
  /** Servidores MCP (config + status mesclados) */
  servers: MCPServer[];
  /** Carregando sync ou refresh */
  loading: boolean;
  /** Servidor sendo toggleado (key) */
  toggling: string | null;
  /** Último erro de sync */
  syncError: string | null;

  // ─── Ações ────────────────────────────────────────────────────

  /** Adicionar um novo servidor MCP remoto */
  addServer: (key: string, url: string, env?: Record<string, string>, headers?: Record<string, string>) => Promise<void>;
  /** Adicionar um novo servidor MCP stdio (subprocesso local) */
  addStdioServer: (key: string, command: string, args?: string[], env?: Record<string, string>) => Promise<void>;
  /** Remover um servidor MCP */
  removeServer: (key: string) => Promise<void>;
  /** Ativar/desativar um servidor */
  toggleServer: (key: string) => Promise<void>;
  /** Atualizar variáveis de ambiente de um servidor */
  updateServerEnv: (key: string, env: Record<string, string>) => Promise<void>;
  /** Atualizar headers customizados de um servidor remote */
  updateServerHeaders: (key: string, headers: Record<string, string>) => Promise<void>;
  /** Reconectar um servidor MCP específico */
  reconnectServer: (key: string) => Promise<void>;
  /** Reconectar todos os servidores MCP */
  reconnectAll: () => Promise<void>;
  /** Buscar status runtime de todos os servidores no ghost-server */
  refreshStatus: () => Promise<void>;
  /** Buscar tools de um servidor MCP específico no ghost-server */
  getServerTools: (serverKey: string) => Promise<import('@shadow/shared').MCPToolInfo[]>;
  /** Carregar servidores do ghost-server (config + health) */
  importFromConfig: () => Promise<void>;
  /** Handle real-time status push from SSE (mcp.status event) */
  handleStatusEvent: (event: MCPStatusEvent) => void;
}

// ─── Helpers ──────────────────────────────────────────────────────

/**
 * Background poller: when any server is in auth_required state,
 * poll health every 3s until the user completes auth in the browser.
 * Once all servers leave auth_required, polling stops.
 */
let oauthPollTimer: ReturnType<typeof setInterval> | null = null;

function startOAuthPollingIfNeeded(
  servers: MCPServer[],
  set: (partial: Partial<MCPState> | ((state: MCPState) => Partial<MCPState>)) => void,
): void {
  const hasAuthRequired = servers.some((s) => s.status === 'auth_required');

  if (hasAuthRequired && !oauthPollTimer) {
    console.info('[MCP] Starting OAuth completion polling (every 3s)');
    oauthPollTimer = setInterval(() => {
      void (async () => {
        try {
          const healthList = await fetchWolfMcpHealth();
          set((s) => {
            const updated = applyHealthToServers(s.servers, healthList);
            // Check if any are still auth_required
            const stillWaiting = updated.some((srv) => srv.status === 'auth_required');
            if (!stillWaiting && oauthPollTimer) {
              console.info('[MCP] OAuth completed — stopping poll');
              clearInterval(oauthPollTimer);
              oauthPollTimer = null;
            }
            return { servers: updated };
          });
        } catch {
          // Ignore poll errors
        }
      })();
    }, 3000);
  }

  if (!hasAuthRequired && oauthPollTimer) {
    clearInterval(oauthPollTimer);
    oauthPollTimer = null;
  }
}

/**
 * Applies health data and handles OAuth polling.
 * Shared by syncAndRefresh, refreshStatus, and importFromConfig to avoid repetition.
 *
 * Nota: NÃO abre o browser automaticamente. Quando um server MCP precisa de
 * autenticação OAuth, o banner com botão "Autenticar" aparece na aba MCP
 * (MCPTab.tsx). O usuário decide quando autenticar.
 */
function applyHealthAndHandleOAuth(
  servers: MCPServer[],
  healthList: import('@shadow/shared').MCPServerHealth[],
  set: (partial: Partial<MCPState> | ((state: MCPState) => Partial<MCPState>)) => void,
): MCPServer[] {
  const updated = applyHealthToServers(servers, healthList);
  startOAuthPollingIfNeeded(updated, set);
  return updated;
}

/**
 * Converte a lista interna MCPServer (usa 'key') para MCPServerConfig (usa 'id')
 * exigida pela interface McpBridge.
 */
function toMCPServerConfigs(servers: MCPServer[]): import('@shadow/shared').MCPServerConfig[] {
  return servers.map((s) => ({
    id: s.key,
    name: s.key,
    type: s.type,
    url: s.url,
    command: s.command,
    args: s.args,
    env: s.env,
    headers: s.headers,
    enabled: s.enabled,
  }));
}

/**
 * Sincroniza a lista de servidores com o ghost-server via bridge.mcp.syncServers().
 * O ghost-server persiste + hot reload automaticamente (sem restart).
 */
async function syncToConfig(servers: MCPServer[]): Promise<{ ok: boolean; error?: string }> {
  try {
    const bridge = getActiveBridge();
    if (bridge?.capabilities.supportsMcp && bridge.mcp) {
      await bridge.mcp.syncServers(toMCPServerConfigs(servers));
      return { ok: true };
    }

    console.error('[MCP] Bridge não disponível para sync');
    return { ok: false, error: 'Bridge não disponível' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[MCP] Erro de rede ao sincronizar:', msg);
    return { ok: false, error: msg };
  }
}

/**
 * Busca health enriquecido dos servidores MCP no ghost-server.
 * Retorna array com status, serverName, version, toolCount, enabled.
 */
async function fetchWolfMcpHealth(): Promise<import('@shadow/shared').MCPServerHealth[]> {
  try {
    const bridge = getActiveBridge();
    if (bridge?.capabilities.supportsMcp && bridge.mcp) {
      return await bridge.mcp.getHealth();
    }
    return [];
  } catch (err) {
    console.error('[MCP] Erro ao buscar health do ghost-server:', err);
    return [];
  }
}

/**
 * Busca tools de todos os servidores MCP no ghost-server.
 * Opcionalmente filtrado por serverKey.
 */
async function fetchWolfMcpTools(serverKey?: string): Promise<import('@shadow/shared').MCPServerTools[]> {
  try {
    const bridge = getActiveBridge();
    if (bridge?.capabilities.supportsMcp && bridge.mcp) {
      return await bridge.mcp.getTools(serverKey);
    }
    return [];
  } catch (err) {
    console.error('[MCP] Erro ao buscar tools do ghost-server:', err);
    return [];
  }
}

/**
 * Aplica health data do ghost-server nos servidores da store.
 */
function applyHealthToServers(
  servers: MCPServer[],
  healthList: import('@shadow/shared').MCPServerHealth[],
): MCPServer[] {
  const healthMap = new Map(healthList.map((h) => [h.key, h]));
  return servers.map((srv) => {
    const h = healthMap.get(srv.key);
    if (!h) return { ...srv, status: 'disconnected' as const, toolCount: 0, statusError: undefined, serverName: undefined, version: undefined, authUrl: undefined };
    return {
      ...srv,
      status: h.status as MCPServer['status'],
      toolCount: h.toolCount,
      statusError: h.error,
      serverName: h.serverName,
      version: h.version,
      authUrl: h.authUrl,
    };
  });
}

/**
 * Aguarda health estabilizar com polling (retries com intervalo).
 * Retorna o último healthList obtido.
 */
async function pollHealth(
  retries = 4,
  intervalMs = 400,
): Promise<import('@shadow/shared').MCPServerHealth[]> {
  let healthList = await fetchWolfMcpHealth();
  for (let i = 0; i < retries; i++) {
    const allSettled = healthList.length > 0 && healthList.every(
      (h) => h.status === 'connected' || h.status === 'error' || h.status === 'disconnected' || h.status === 'auth_required',
    );
    if (allSettled) break;
    await new Promise((r) => setTimeout(r, intervalMs));
    healthList = await fetchWolfMcpHealth();
  }
  return healthList;
}

/**
 * Sincroniza config e atualiza status.
 * ghost-server faz hot reload automaticamente — não precisa de restart.
 * Padrão comum após add/remove/toggle/updateEnv.
 */
async function syncAndRefresh(
  set: (partial: Partial<MCPState> | ((state: MCPState) => Partial<MCPState>)) => void,
  newServers: MCPServer[],
  oldServers: MCPServer[],
): Promise<void> {
  set({ servers: newServers, syncError: null, loading: true });

  const result = await syncToConfig(newServers);
  if (!result.ok) {
    set({ servers: oldServers, syncError: result.error ?? 'Erro ao sincronizar', loading: false });
    return;
  }

  // Dispara reconnect explícito — sem depender do timing do Reconcile
  try {
    const bridge = getActiveBridge();
    if (bridge?.capabilities.supportsMcp && bridge.mcp) {
      await bridge.mcp.reconnectAll();
    }
  } catch {
    // Reconnect é best-effort — health poll abaixo vai pegar o status real
  }

  // Polling com retries em vez de delay fixo de 2s
  const healthList = await pollHealth();
  set((s) => ({
    servers: applyHealthAndHandleOAuth(s.servers, healthList, set),
    loading: false,
  }));
}

// ─── Store ────────────────────────────────────────────────────────

export const useMCPStore = create<MCPState>()(
  (set, get) => ({
    servers: [],
    loading: false,
    toggling: null,
    syncError: null,

    addServer: async (key: string, url: string, env?: Record<string, string>, headers?: Record<string, string>) => {
      const { servers } = get();

      if (!/^[a-zA-Z0-9_-]+$/.test(key)) {
        set({ syncError: "Nome do servidor só pode conter letras, números, - e _" });
        return;
      }

      if (servers.some((s) => s.key === key)) {
        set({ syncError: `Servidor "${key}" já existe` });
        return;
      }

      const newServer: MCPServer = {
        key,
        type: 'remote',
        url,
        enabled: true,
        status: 'disconnected',
      };
      if (env && Object.keys(env).length > 0) newServer.env = env;
      if (headers && Object.keys(headers).length > 0) newServer.headers = headers;

      await syncAndRefresh(set, [...servers, newServer], servers);
    },

    addStdioServer: async (key: string, command: string, args?: string[], env?: Record<string, string>) => {
      const { servers } = get();

      if (!/^[a-zA-Z0-9_-]+$/.test(key)) {
        set({ syncError: "Nome do servidor só pode conter letras, números, - e _" });
        return;
      }

      if (servers.some((s) => s.key === key)) {
        set({ syncError: `Servidor "${key}" já existe` });
        return;
      }

      const newServer: MCPServer = {
        key,
        type: 'stdio',
        command,
        enabled: true,
        status: 'disconnected',
      };
      if (args?.length) newServer.args = args;
      if (env && Object.keys(env).length > 0) newServer.env = env;

      await syncAndRefresh(set, [...servers, newServer], servers);
    },

    removeServer: async (key: string) => {
      const { servers } = get();
      const updated = servers.filter((s) => s.key !== key);
      if (updated.length === servers.length) return;

      await syncAndRefresh(set, updated, servers);
    },

    toggleServer: async (key: string) => {
      const { servers } = get();
      const server = servers.find((s) => s.key === key);
      if (!server) return;

      const nowEnabled = !server.enabled;
      const updated = servers.map((s) =>
        s.key === key ? { ...s, enabled: nowEnabled } : s,
      );

      // Optimistic update
      set({ servers: updated, toggling: key, syncError: null });

      const result = await syncToConfig(updated);
      if (!result.ok) {
        set({
          servers,
          toggling: null,
          syncError: result.error ?? 'Erro ao sincronizar',
        });
        return;
      }

      // Dispara connect/disconnect explícito em vez de esperar 2s pelo Reconcile
      try {
        const bridge = getActiveBridge();
        if (bridge?.capabilities.supportsMcp && bridge.mcp) {
          if (nowEnabled) {
            await bridge.mcp.connectServer(key);
          } else {
            await bridge.mcp.disconnectServer(key);
          }
        }
      } catch {
        // Best-effort — health poll abaixo pega o status real
      }

      set({ toggling: null });

      const healthList = await pollHealth();
      set((s) => ({
        servers: applyHealthToServers(s.servers, healthList),
      }));
    },

    updateServerEnv: async (key: string, env: Record<string, string>) => {
      const { servers } = get();
      const server = servers.find((s) => s.key === key);
      if (!server) return;

      const cleanEnv: Record<string, string> = {};
      for (const [k, v] of Object.entries(env)) {
        if (v.trim()) cleanEnv[k] = v;
      }

      const updated = servers.map((s) =>
        s.key === key
          ? { ...s, env: Object.keys(cleanEnv).length > 0 ? cleanEnv : undefined }
          : s,
      );

      await syncAndRefresh(set, updated, servers);
    },

    updateServerHeaders: async (key: string, headers: Record<string, string>) => {
      const { servers } = get();
      const server = servers.find((s) => s.key === key);
      if (!server) return;

      const cleanHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(headers)) {
        if (k.trim() && v.trim()) cleanHeaders[k] = v;
      }

      const updated = servers.map((s) =>
        s.key === key
          ? { ...s, headers: Object.keys(cleanHeaders).length > 0 ? cleanHeaders : undefined }
          : s,
      );

      await syncAndRefresh(set, updated, servers);
    },

    reconnectServer: async (key: string) => {
      set({ loading: true, syncError: null });
      try {
        const bridge = getActiveBridge();
        if (bridge?.capabilities.supportsMcp && bridge.mcp) {
          await bridge.mcp.connectServer(key);
        }
        const healthList = await fetchWolfMcpHealth();
        set((s) => ({
          servers: applyHealthToServers(s.servers, healthList),
          loading: false,
        }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ syncError: msg, loading: false });
      }
    },

    reconnectAll: async () => {
      set({ loading: true, syncError: null });
      try {
        const bridge = getActiveBridge();
        if (bridge?.capabilities.supportsMcp && bridge.mcp) {
          await bridge.mcp.reconnectAll();
        }
        const healthList = await fetchWolfMcpHealth();
        set((s) => ({
          servers: applyHealthToServers(s.servers, healthList),
          loading: false,
        }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set({ syncError: msg, loading: false });
      }
    },

    refreshStatus: async () => {
      set({ loading: true });
      try {
        const healthList = await fetchWolfMcpHealth();
        set((s) => ({
          servers: applyHealthAndHandleOAuth(s.servers, healthList, set),
          loading: false,
        }));
      } catch (err) {
        console.error('[MCP] Erro ao buscar status:', err);
        set({ loading: false });
      }
    },

    getServerTools: async (serverKey: string) => {
      try {
        const serverToolsList = await fetchWolfMcpTools(serverKey);
        if (serverToolsList.length > 0) {
          return serverToolsList[0].tools ?? [];
        }
        return [];
      } catch (err) {
        console.error('[MCP] Erro ao buscar tools do servidor:', serverKey, err);
        return [];
      }
    },

    importFromConfig: async () => {
      set({ loading: true });

      try {
        // Buscar config de servidores MCP do ghost-server (GET /config → seção mcp)
        const bridge = getActiveBridge();
        if (bridge?.capabilities.supportsMcp && bridge.mcp) {
          const imported = await bridge.mcp.importServers();

          const fetched: MCPServer[] = imported.map((srv) => {
            const base: MCPServer = {
              key: srv.id,
              type: srv.type as 'remote' | 'stdio',
              enabled: srv.enabled,
              status: 'disconnected' as const,
            };
            if (srv.type === 'remote' && srv.url) base.url = srv.url;
            if (srv.type === 'stdio') {
              // importServers() retorna command como string concatenada;
              // extrair o comando e args separadamente
              const parts = (srv.command ?? '').trim().split(/\s+/);
              base.command = parts[0] ?? '';
              if (parts.length > 1) base.args = parts.slice(1);
              // Se args veio direto do import, usar em vez de re-splittar
              if (srv.args?.length) base.args = srv.args;
            }
            if (srv.env && Object.keys(srv.env).length > 0) base.env = srv.env;
            if (srv.headers && Object.keys(srv.headers).length > 0) base.headers = srv.headers;
            return base;
          });

          if (fetched.length > 0) {
            set({ servers: fetched });
          }
        }
      } catch (err) {
        console.error('[MCP] Erro ao importar do config:', err);
      }

      // Sempre buscar health do ghost-server (fonte de verdade para runtime)
      try {
        const healthList = await fetchWolfMcpHealth();
        set((s) => ({
          servers: applyHealthAndHandleOAuth(s.servers, healthList, set),
          loading: false,
        }));
      } catch {
        set({ loading: false });
      }
    },

    // ── SSE-driven status update ─────────────────────────────────
    handleStatusEvent: (event) => {
      set((s) => {
        const updated = s.servers.map((srv) => {
          if (srv.key !== event.key) return srv;
          return {
            ...srv,
            status: event.status as MCPServer['status'],
            statusError: event.error,
            toolCount: event.tools ?? srv.toolCount,
            authUrl: event.auth_url,
          };
        });
        // Start/stop OAuth polling if needed
        startOAuthPollingIfNeeded(updated, set);
        return { servers: updated };
      });
    },
  }),
);
