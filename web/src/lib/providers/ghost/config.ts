/**
 * Wolf ProviderConfigBridge — leitura e atualização do ghost config
 * via ghost-server Config API (GET/PATCH /config).
 *
 * O ghost-server persiste automaticamente (prod: ~/.ghost/, dev: ~/nitro-config/.ghost-dev/)
 * e aplica hot reload (provider, permissions, MCP, compaction prompt).
 * NÃO precisamos de API routes Next.js nem restart via Electron IPC.
 */

import type { ProviderConfigBridge } from '@shadow/shared';

export class WolfConfigBridge implements ProviderConfigBridge {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  async read(): Promise<Record<string, unknown>> {
    const res = await fetch(`${this.baseUrl}/config`, {
      headers: { 'Accept': 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Falha ao ler ghost config: ${res.status} ${res.statusText}`);
    }
    return await res.json() as Record<string, unknown>;
  }

  async update(patch: Record<string, unknown>): Promise<void> {
    // PATCH /config usa JSON Merge Patch (RFC 7396) — parcial, sem precisar ler primeiro
    const res = await fetch(`${this.baseUrl}/config`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/merge-patch+json' },
      body: JSON.stringify(patch),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Falha ao atualizar ghost config: ${text}`);
    }
  }
}
