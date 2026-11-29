import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { WolfMcpBridge } from '../mcp';
import type { MCPServerConfig } from '@shadow/shared';

// ─── Helpers ──────────────────────────────────────────────────────

/** Extrai o body do PATCH /config enviado pelo syncServers. */
function patchBody(): Record<string, unknown> {
  const calls = mockFetch.mock.calls as Array<[string, RequestInit?]>;
  const patchCall = calls.find(([, opts]) => opts?.method === 'PATCH');
  if (!patchCall) throw new Error('PATCH /config not called');
  return JSON.parse(patchCall[1]!.body as string);
}

/** Cria MCPServerConfig stdio com defaults razoáveis. */
function stdio(
  overrides: Partial<MCPServerConfig> & { id: string },
): MCPServerConfig {
  return {
    name: overrides.id,
    type: 'stdio',
    enabled: true,
    ...overrides,
  };
}

/** Cria MCPServerConfig remote com defaults razoáveis. */
function remote(
  overrides: Partial<MCPServerConfig> & { id: string },
): MCPServerConfig {
  return {
    name: overrides.id,
    type: 'remote',
    enabled: true,
    ...overrides,
  };
}

// ─── Setup ────────────────────────────────────────────────────────

let bridge: WolfMcpBridge;

const mockFetch = vi.fn();

beforeEach(() => {
  bridge = new WolfMcpBridge('http://localhost:4070');

  // Mock fetch: GET /config retorna mcp vazio, PATCH /config retorna 200.
  mockFetch.mockReset();
  mockFetch.mockImplementation(async (_url: string, opts?: RequestInit) => {
    if (opts?.method === 'PATCH') {
      return new Response('{}', { status: 200 });
    }
    // GET /config — sem servidores existentes
    return new Response(JSON.stringify({ mcp: {} }), { status: 200 });
  });
  vi.stubGlobal('fetch', mockFetch);
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ─── Tests ────────────────────────────────────────────────────────

describe('WolfMcpBridge.syncServers', () => {
  describe('mapeamento de args em servidores stdio', () => {
    it('preserva args quando servidor stdio é adicionado via UI com command e args separados', async () => {
      await bridge.syncServers([
        stdio({ id: 'perplexity', command: 'npx', args: ['--yes', '@perplexity-ai/mcp-server'] }),
      ]);

      const body = patchBody();
      expect(body.mcp).toHaveProperty('perplexity');

      const entry = (body.mcp as Record<string, Record<string, unknown>>).perplexity;
      expect(entry.command).toBe('npx');
      expect(entry.args).toEqual(['--yes', '@perplexity-ai/mcp-server']);
    });

    it('preserva args quando servidor stdio é importado de config file editado manualmente', async () => {
      // Config file editado: { command: "node", args: ["server.js", "--port", "3000"] }
      await bridge.syncServers([
        stdio({ id: 'local-server', command: 'node', args: ['server.js', '--port', '3000'] }),
      ]);

      const body = patchBody();
      const entry = (body.mcp as Record<string, Record<string, unknown>>)['local-server'];
      expect(entry.command).toBe('node');
      expect(entry.args).toEqual(['server.js', '--port', '3000']);
    });

    it('extrai args da string de command quando config file usa comando único sem campo args', async () => {
      // Formato legado: command contém tudo numa string só
      await bridge.syncServers([
        stdio({ id: 'legacy', command: 'npx --yes @mcp/server' }),
      ]);

      const body = patchBody();
      const entry = (body.mcp as Record<string, Record<string, unknown>>).legacy;
      expect(entry.command).toBe('npx');
      expect(entry.args).toEqual(['--yes', '@mcp/server']);
    });

    it('args explícitos têm prioridade sobre args embutidos na string de command', async () => {
      await bridge.syncServers([
        stdio({
          id: 'conflict',
          command: 'npx --yes @old/package',
          args: ['--yes', '@new/package'],
        }),
      ]);

      const body = patchBody();
      const entry = (body.mcp as Record<string, Record<string, unknown>>).conflict;
      expect(entry.command).toBe('npx');
      expect(entry.args).toEqual(['--yes', '@new/package']);
    });

    it('faz fallback pro parsing da string de command quando args é array vazio', async () => {
      await bridge.syncServers([
        stdio({ id: 'empty-args', command: 'npx --yes @mcp/server', args: [] }),
      ]);

      const body = patchBody();
      const entry = (body.mcp as Record<string, Record<string, unknown>>)['empty-args'];
      expect(entry.command).toBe('npx');
      expect(entry.args).toEqual(['--yes', '@mcp/server']);
    });

    it('omite args quando nem o campo args nem a string de command contêm argumentos', async () => {
      await bridge.syncServers([
        stdio({ id: 'bare', command: 'my-server' }),
      ]);

      const body = patchBody();
      const entry = (body.mcp as Record<string, Record<string, unknown>>).bare;
      expect(entry.command).toBe('my-server');
      expect(entry.args).toBeUndefined();
    });
  });

  describe('mapeamento de servidores remote', () => {
    it('mapeia servidores remote sem command nem args', async () => {
      await bridge.syncServers([
        remote({ id: 'my-remote', url: 'http://localhost:9000' }),
      ]);

      const body = patchBody();
      const entry = (body.mcp as Record<string, Record<string, unknown>>)['my-remote'];
      expect(entry.type).toBe('remote');
      expect(entry.url).toBe('http://localhost:9000');
      expect(entry).not.toHaveProperty('command');
      expect(entry).not.toHaveProperty('args');
    });
  });
});
