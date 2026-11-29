/**
 * Ghost McpBridge — sincronização de servidores MCP com ghost config
 * e consulta de status runtime via ghost-server.
 *
 * Fonte de verdade para STATUS: ghost-server (GET /mcp/health, GET /mcp/tools).
 * Fonte de verdade para CONFIG: ghost-server Config API (GET/PATCH /config).
 *
 * Escrita de config: PATCH /config → ghost-server persiste + hot reload (Reconcile MCP).
 * Restart: NÃO necessário — ghost-server aplica mudanças automaticamente via hot reload.
 */

import type { McpBridge, MCPServerConfig, MCPServerStatus, MCPServerHealth, MCPServerTools } from '@shadow/shared';

/** Formato de servidor MCP no ghost config */
interface WolfMCPEntry {
  type: string;
  url?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  headers?: Record<string, string>;
  enabled?: boolean;
}

export class WolfMcpBridge implements McpBridge {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  /**
   * Consulta status runtime dos servidores MCP no ghost-server.
   * Retorna mapa: chave do servidor → { status, tools, error? }
   */
  async getStatus(): Promise<Record<string, MCPServerStatus>> {
    try {
      const res = await fetch(`${this.baseUrl}/mcp`, {
        headers: { 'Accept': 'application/json' },
      });

      if (!res.ok) {
        console.error(`[WolfMcpBridge] GET /mcp falhou: ${res.status}`);
        return {};
      }

      return await res.json() as Record<string, MCPServerStatus>;
    } catch (err) {
      console.error('[WolfMcpBridge] Erro ao consultar status MCP:', err);
      return {};
    }
  }

  /**
   * Consulta health enriquecido de todos os servidores MCP no ghost-server.
   * Retorna array com nome, versão, status, toolCount e enabled.
   */
  async getHealth(): Promise<MCPServerHealth[]> {
    try {
      const res = await fetch(`${this.baseUrl}/mcp/health`, {
        headers: { 'Accept': 'application/json' },
      });

      if (!res.ok) {
        console.error(`[WolfMcpBridge] GET /mcp/health falhou: ${res.status}`);
        return [];
      }

      return await res.json() as MCPServerHealth[];
    } catch (err) {
      console.error('[WolfMcpBridge] Erro ao consultar health MCP:', err);
      return [];
    }
  }

  /**
   * Lista tools de todos os servidores conectados (ou filtrado por serverKey).
   * Retorna array com tools agrupadas por servidor, incluindo name, description e inputSchema.
   */
  async getTools(serverKey?: string): Promise<MCPServerTools[]> {
    try {
      const url = serverKey
        ? `${this.baseUrl}/mcp/tools?server=${encodeURIComponent(serverKey)}`
        : `${this.baseUrl}/mcp/tools`;

      const res = await fetch(url, {
        headers: { 'Accept': 'application/json' },
      });

      if (!res.ok) {
        console.error(`[WolfMcpBridge] GET /mcp/tools falhou: ${res.status}`);
        return [];
      }

      return await res.json() as MCPServerTools[];
    } catch (err) {
      console.error('[WolfMcpBridge] Erro ao listar tools MCP:', err);
      return [];
    }
  }

  /**
   * Sincroniza a lista completa de servidores MCP via PATCH /config.
   * O ghost-server persiste em disco e executa Reconcile() (hot reload MCP).
   */
  async syncServers(servers: MCPServerConfig[]): Promise<void> {
    const mcpConfig = this.buildMcpConfig(servers);

    await this.markRemovedServers(mcpConfig);

    // PATCH /config com a seção mcp
    const res = await fetch(`${this.baseUrl}/config`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/merge-patch+json' },
      body: JSON.stringify({ mcp: mcpConfig }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Falha ao sincronizar MCP: ${text}`);
    }
  }

  /** Build MCP config entries from server list. */
  private buildMcpConfig(servers: MCPServerConfig[]): Record<string, WolfMCPEntry | null> {
    const mcpConfig: Record<string, WolfMCPEntry | null> = {};
    for (const server of servers) {
      mcpConfig[server.id] = this.convertServer(server);
    }
    return mcpConfig;
  }

  /** Convert a single MCPServerConfig to a WolfMCPEntry. */
  private convertServer(server: MCPServerConfig): WolfMCPEntry {
    if (server.type === 'remote') {
      return {
        type: 'remote',
        url: server.url,
        enabled: server.enabled,
        ...(server.env ? { env: server.env } : {}),
        ...(server.headers ? { headers: server.headers } : {}),
      };
    }
    const parts = (server.command ?? '').trim().split(/\s+/);
    const cmd = parts[0] ?? '';
    const cmdArgs = parts.slice(1);
    const args = server.args?.length ? server.args : cmdArgs;
    return {
      type: 'stdio',
      command: cmd,
      args: args.length > 0 ? args : undefined,
      enabled: server.enabled,
      ...(server.env ? { env: server.env } : {}),
    };
  }

  /** Detect removed servers and mark them null in the config. */
  private async markRemovedServers(mcpConfig: Record<string, WolfMCPEntry | null>): Promise<void> {
    try {
      const getRes = await fetch(`${this.baseUrl}/config`, {
        headers: { 'Accept': 'application/json' },
      });
      if (!getRes.ok) return;
      const currentConfig = await getRes.json() as { mcp?: Record<string, unknown> };
      const currentKeys = Object.keys(currentConfig.mcp ?? {});
      const newKeys = new Set(Object.keys(mcpConfig));

      for (const existingKey of currentKeys) {
        if (!newKeys.has(existingKey)) {
          mcpConfig[existingKey] = null;
        }
      }
    } catch {
      console.warn('[WolfMcpBridge] Não foi possível ler config atual para detectar remoções');
    }
  }

  /**
   * Importa servidores MCP da config atual no ghost-server.
   * Usa GET /config e extrai a seção mcp.
   */
  async importServers(): Promise<MCPServerConfig[]> {
    const res = await fetch(`${this.baseUrl}/config`, {
      headers: { 'Accept': 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Falha ao importar MCP: ${res.status} ${res.statusText}`);
    }

    const config = await res.json() as { mcp?: Record<string, WolfMCPEntry> };
    const mcpSection = config.mcp ?? {};

    return Object.entries(mcpSection).map(([key, entry]) => ({
      id: key,
      name: key,
      type: (entry.type === 'stdio' ? 'stdio' : 'remote') as MCPServerConfig['type'],
      url: entry.url,
      command: entry.command
        ? [entry.command, ...(entry.args ?? [])].join(' ')
        : undefined,
      args: entry.args,
      env: entry.env,
      headers: entry.headers,
      enabled: entry.enabled !== false,
    }));
  }

  /**
   * Restart do backend — no-op.
   * O ghost-server aplica mudanças MCP automaticamente via hot reload
   * (Reconcile) após PATCH /config. Não precisa de restart manual.
   */
  async restart(): Promise<void> {
    // No-op: ghost-server hot-reloads automaticamente após PATCH /config
  }

  /**
   * Conecta (ou reconecta) um servidor MCP específico via POST /mcp/{key}/connect.
   * Dispara connect no ghost-server — se já conectado, desconecta primeiro.
   */
  async connectServer(key: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/mcp/${encodeURIComponent(key)}/connect`, {
      method: 'POST',
      headers: { 'Accept': 'application/json' },
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Falha ao conectar servidor ${key}: ${text}`);
    }
  }

  /**
   * Desconecta um servidor MCP específico via POST /mcp/{key}/disconnect.
   */
  async disconnectServer(key: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/mcp/${encodeURIComponent(key)}/disconnect`, {
      method: 'POST',
      headers: { 'Accept': 'application/json' },
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Falha ao desconectar servidor ${key}: ${text}`);
    }
  }

  /**
   * Reconecta todos os servidores MCP via POST /mcp/reconnect.
   */
  async reconnectAll(): Promise<void> {
    const res = await fetch(`${this.baseUrl}/mcp/reconnect`, {
      method: 'POST',
      headers: { 'Accept': 'application/json' },
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Falha ao reconectar servidores: ${text}`);
    }
  }
}
