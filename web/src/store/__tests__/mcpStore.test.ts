import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { silenceConsole } from '@/__tests__/suppress-console';

// ─── Mock providerStore (mcpStore imports getActiveBridge) ─────────

const mockSyncServers = vi.fn();
const mockGetHealth = vi.fn();
const mockGetTools = vi.fn();
const mockImportServers = vi.fn();
const mockConnectServer = vi.fn();
const mockDisconnectServer = vi.fn();
const mockReconnectAll = vi.fn();

vi.mock('@/store/providerStore', () => ({
  getActiveBridge: () => ({
    capabilities: { supportsMcp: true },
    mcp: {
      syncServers: mockSyncServers,
      getHealth: mockGetHealth,
      getTools: mockGetTools,
      importServers: mockImportServers,
      connectServer: mockConnectServer,
      disconnectServer: mockDisconnectServer,
      reconnectAll: mockReconnectAll,
    },
  }),
}));

import { useMCPStore } from '@/store/mcpStore';
import type { MCPServer } from '@/store/mcpStore';

// ─── Setup ────────────────────────────────────────────────────────

beforeEach(() => {
  // Silencia logs esperados em testes de paths de erro
  silenceConsole('error', 'info');

  vi.useFakeTimers();
  mockSyncServers.mockReset();
  mockGetHealth.mockReset();
  mockGetTools.mockReset();
  mockImportServers.mockReset();
  mockConnectServer.mockReset();
  mockDisconnectServer.mockReset();
  mockReconnectAll.mockReset();

  // Default: sync OK, reconnect OK, health returns settled status
  mockSyncServers.mockResolvedValue(undefined);
  mockReconnectAll.mockResolvedValue(undefined);
  mockConnectServer.mockResolvedValue(undefined);
  mockDisconnectServer.mockResolvedValue(undefined);
  mockGetHealth.mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Helper — reset store */
function resetStore() {
  useMCPStore.setState({
    servers: [],
    loading: false,
    toggling: null,
    syncError: null,
  });
}

// ─── Fixtures ─────────────────────────────────────────────────────

const server1: MCPServer = {
  key: 'test-server',
  type: 'remote',
   
  url: 'https://localhost:3000',
  enabled: true,
  status: 'disconnected',
};

const server2: MCPServer = {
  key: 'another-server',
  type: 'stdio',
  command: 'npx',
  args: ['-y', '@mcp/server'],
  enabled: true,
  status: 'disconnected',
};

// ─── Tests ────────────────────────────────────────────────────────

describe('mcpStore', () => {
  beforeEach(() => {
    resetStore();
  });

  // ─── Estado inicial ──────────────────────────────────────────────

  describe('estado inicial', () => {
    it('começa com servers vazio', () => {
      expect(useMCPStore.getState().servers).toEqual([]);
    });

    it('loading é false', () => {
      expect(useMCPStore.getState().loading).toBe(false);
    });

    it('toggling é null', () => {
      expect(useMCPStore.getState().toggling).toBeNull();
    });

    it('syncError é null', () => {
      expect(useMCPStore.getState().syncError).toBeNull();
    });
  });

  // ─── addServer ───────────────────────────────────────────────────

  describe('addServer', () => {
    it('adiciona servidor remote', async () => {
       
      const promise = useMCPStore.getState().addServer('my-mcp', 'https://localhost:8080');
      // Advance past pollHealth retries (4 × 400ms)
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      const servers = useMCPStore.getState().servers;
      expect(servers).toHaveLength(1);
      expect(servers[0].key).toBe('my-mcp');
      expect(servers[0].type).toBe('remote');
       
      expect(servers[0].url).toBe('https://localhost:8080');
      expect(servers[0].enabled).toBe(true);
      expect(mockReconnectAll).toHaveBeenCalled();
    });

    it('adiciona servidor com env', async () => {
       
      const promise = useMCPStore.getState().addServer('my-mcp', 'https://localhost:8080', { API_KEY: 'secret' });
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      expect(useMCPStore.getState().servers[0].env).toEqual({ API_KEY: 'secret' });
    });

    it('adiciona servidor com headers', async () => {
       
      const promise = useMCPStore.getState().addServer('my-mcp', 'https://localhost:8080', undefined, { Authorization: 'Bearer tok' });
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      expect(useMCPStore.getState().servers[0].headers).toEqual({ Authorization: 'Bearer tok' });
    });

    it('rejeita key com caracteres inválidos', async () => {
       
      await useMCPStore.getState().addServer('bad key!', 'https://localhost:8080');
      expect(useMCPStore.getState().servers).toHaveLength(0);
      expect(useMCPStore.getState().syncError).toContain('letras');
    });

    it('rejeita key duplicada', async () => {
      useMCPStore.setState({ servers: [server1] });
      await useMCPStore.getState().addServer('test-server', 'https://other:9090');
      expect(useMCPStore.getState().syncError).toContain('já existe');
    });

    it('rollback se sync falhar', async () => {
      mockSyncServers.mockRejectedValueOnce(new Error('network fail'));

       
      const promise = useMCPStore.getState().addServer('fail-mcp', 'https://localhost:8080');
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      // Should rollback to empty
      expect(useMCPStore.getState().servers).toHaveLength(0);
      expect(useMCPStore.getState().syncError).toBeTruthy();
    });

    it('funciona mesmo se reconnectAll falhar', async () => {
      mockReconnectAll.mockRejectedValueOnce(new Error('reconnect failed'));

       
      const promise = useMCPStore.getState().addServer('my-mcp', 'https://localhost:8080');
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      // Should still succeed — reconnect is best-effort
      expect(useMCPStore.getState().servers).toHaveLength(1);
      expect(useMCPStore.getState().syncError).toBeNull();
    });
  });

  // ─── addStdioServer ──────────────────────────────────────────────

  describe('addStdioServer', () => {
    it('adiciona servidor stdio', async () => {
      const promise = useMCPStore.getState().addStdioServer('local-mcp', 'npx', ['-y', '@mcp/server']);
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      const servers = useMCPStore.getState().servers;
      expect(servers).toHaveLength(1);
      expect(servers[0].type).toBe('stdio');
      expect(servers[0].command).toBe('npx');
      expect(servers[0].args).toEqual(['-y', '@mcp/server']);
    });

    it('rejeita key inválida', async () => {
      await useMCPStore.getState().addStdioServer('bad name', 'node', []);
      expect(useMCPStore.getState().servers).toHaveLength(0);
      expect(useMCPStore.getState().syncError).toBeTruthy();
    });
  });

  // ─── removeServer ────────────────────────────────────────────────

  describe('removeServer', () => {
    it('remove servidor existente', async () => {
      useMCPStore.setState({ servers: [server1, server2] });

      const promise = useMCPStore.getState().removeServer('test-server');
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      const servers = useMCPStore.getState().servers;
      expect(servers).toHaveLength(1);
      expect(servers[0].key).toBe('another-server');
    });

    it('ignora se key não existir', async () => {
      useMCPStore.setState({ servers: [server1] });
      await useMCPStore.getState().removeServer('non-existent');
      expect(useMCPStore.getState().servers).toHaveLength(1);
    });
  });

  // ─── toggleServer ────────────────────────────────────────────────

  describe('toggleServer', () => {
    it('desativa servidor ativo', async () => {
      useMCPStore.setState({ servers: [{ ...server1, enabled: true }] });

      const promise = useMCPStore.getState().toggleServer('test-server');
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      expect(useMCPStore.getState().servers[0].enabled).toBe(false);
      expect(mockDisconnectServer).toHaveBeenCalledWith('test-server');
    });

    it('ativa servidor desativado', async () => {
      useMCPStore.setState({ servers: [{ ...server1, enabled: false }] });

      const promise = useMCPStore.getState().toggleServer('test-server');
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      expect(useMCPStore.getState().servers[0].enabled).toBe(true);
      expect(mockConnectServer).toHaveBeenCalledWith('test-server');
    });

    it('ignora se servidor não existir', async () => {
      useMCPStore.setState({ servers: [server1] });
      await useMCPStore.getState().toggleServer('non-existent');
      expect(useMCPStore.getState().servers[0].enabled).toBe(true);
    });

    it('rollback se sync falhar', async () => {
      mockSyncServers.mockRejectedValueOnce(new Error('sync fail'));
      useMCPStore.setState({ servers: [{ ...server1, enabled: true }] });

      const promise = useMCPStore.getState().toggleServer('test-server');
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      // Should rollback to original enabled state
      expect(useMCPStore.getState().servers[0].enabled).toBe(true);
      expect(useMCPStore.getState().syncError).toBeTruthy();
    });

    it('funciona mesmo se connect/disconnect falhar', async () => {
      mockConnectServer.mockRejectedValueOnce(new Error('connect failed'));
      useMCPStore.setState({ servers: [{ ...server1, enabled: false }] });

      const promise = useMCPStore.getState().toggleServer('test-server');
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      // Should still succeed — connect is best-effort
      expect(useMCPStore.getState().servers[0].enabled).toBe(true);
      expect(useMCPStore.getState().syncError).toBeNull();
    });
  });

  // ─── refreshStatus ───────────────────────────────────────────────

  describe('refreshStatus', () => {
    it('atualiza status dos servidores com health data', async () => {
      useMCPStore.setState({ servers: [server1] });

      mockGetHealth.mockResolvedValueOnce([
        { key: 'test-server', status: 'connected', toolCount: 5, serverName: 'TestMCP', version: '1.0' },
      ]);

      await useMCPStore.getState().refreshStatus();

      const srv = useMCPStore.getState().servers[0];
      expect(srv.status).toBe('connected');
      expect(srv.toolCount).toBe(5);
      expect(srv.serverName).toBe('TestMCP');
    });

    it('marca como disconnected se não retornar health', async () => {
      useMCPStore.setState({ servers: [server1] });
      mockGetHealth.mockResolvedValueOnce([]);

      await useMCPStore.getState().refreshStatus();

      expect(useMCPStore.getState().servers[0].status).toBe('disconnected');
      expect(useMCPStore.getState().servers[0].toolCount).toBe(0);
    });

    it('seta loading false em caso de erro', async () => {
      mockGetHealth.mockRejectedValueOnce(new Error('fail'));
      useMCPStore.setState({ servers: [server1] });

      await useMCPStore.getState().refreshStatus();
      expect(useMCPStore.getState().loading).toBe(false);
    });
  });

  // ─── importFromConfig ────────────────────────────────────────────

  describe('importFromConfig', () => {
    it('importa servidores do ghost-server config', async () => {
      mockImportServers.mockResolvedValueOnce([
        { id: 'ghost-mcp', name: 'ghost-mcp', type: 'remote', url: 'https://mcp:9000', enabled: true },
      ]);
      mockGetHealth.mockResolvedValueOnce([
        { key: 'ghost-mcp', status: 'connected', toolCount: 3 },
      ]);

      await useMCPStore.getState().importFromConfig();

      const servers = useMCPStore.getState().servers;
      expect(servers).toHaveLength(1);
      expect(servers[0].key).toBe('ghost-mcp');
      expect(servers[0].status).toBe('connected');
      expect(servers[0].toolCount).toBe(3);
      expect(useMCPStore.getState().loading).toBe(false);
    });

    it('importa servidor stdio com command e args', async () => {
      mockImportServers.mockResolvedValueOnce([
        { id: 'stdio-mcp', name: 'stdio-mcp', type: 'stdio', command: 'npx -y @mcp/server', enabled: true, args: ['--port', '3000'] },
      ]);
      mockGetHealth.mockResolvedValueOnce([]);

      await useMCPStore.getState().importFromConfig();

      const srv = useMCPStore.getState().servers[0];
      expect(srv.type).toBe('stdio');
      // args from srv.args takes priority over splitting command
      expect(srv.args).toEqual(['--port', '3000']);
    });

    it('não explode se import falhar', async () => {
      mockImportServers.mockRejectedValueOnce(new Error('config error'));
      mockGetHealth.mockResolvedValueOnce([]);

      await useMCPStore.getState().importFromConfig();
      expect(useMCPStore.getState().loading).toBe(false);
    });
  });

  // ─── getServerTools ──────────────────────────────────────────────

  describe('getServerTools', () => {
    it('retorna tools de um servidor', async () => {
      mockGetTools.mockResolvedValueOnce([
        { serverKey: 'test-server', tools: [{ name: 'bash', description: 'Run command' }] },
      ]);

      const tools = await useMCPStore.getState().getServerTools('test-server');
      expect(tools).toHaveLength(1);
      expect(tools[0].name).toBe('bash');
    });

    it('retorna array vazio se sem tools', async () => {
      mockGetTools.mockResolvedValueOnce([]);

      const tools = await useMCPStore.getState().getServerTools('test-server');
      expect(tools).toEqual([]);
    });

    it('retorna array vazio se erro', async () => {
      mockGetTools.mockRejectedValueOnce(new Error('fail'));

      const tools = await useMCPStore.getState().getServerTools('test-server');
      expect(tools).toEqual([]);
    });
  });

  // ─── updateServerEnv ─────────────────────────────────────────────

  describe('updateServerEnv', () => {
    it('atualiza env de um servidor', async () => {
      useMCPStore.setState({ servers: [server1] });

      const promise = useMCPStore.getState().updateServerEnv('test-server', { TOKEN: 'abc123' });
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      expect(useMCPStore.getState().servers[0].env).toEqual({ TOKEN: 'abc123' });
    });

    it('remove env se valores estiverem vazios', async () => {
      useMCPStore.setState({ servers: [{ ...server1, env: { OLD: 'val' } }] });

      const promise = useMCPStore.getState().updateServerEnv('test-server', { OLD: '  ' });
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      expect(useMCPStore.getState().servers[0].env).toBeUndefined();
    });

    it('ignora servidor inexistente', async () => {
      useMCPStore.setState({ servers: [server1] });
      await useMCPStore.getState().updateServerEnv('nope', { X: '1' });
      expect(mockSyncServers).not.toHaveBeenCalled();
    });
  });

  // ─── updateServerHeaders ────────────────────────────────────────

  describe('updateServerHeaders', () => {
    it('atualiza headers de um servidor', async () => {
      useMCPStore.setState({ servers: [server1] });

      const promise = useMCPStore.getState().updateServerHeaders('test-server', { Authorization: 'Bearer tok' });
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      expect(useMCPStore.getState().servers[0].headers).toEqual({ Authorization: 'Bearer tok' });
    });

    it('remove headers se valores estiverem vazios', async () => {
      useMCPStore.setState({ servers: [{ ...server1, headers: { Authorization: 'old' } }] });

      const promise = useMCPStore.getState().updateServerHeaders('test-server', { Authorization: '  ' });
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      expect(useMCPStore.getState().servers[0].headers).toBeUndefined();
    });

    it('ignora servidor inexistente', async () => {
      useMCPStore.setState({ servers: [server1] });
      await useMCPStore.getState().updateServerHeaders('nope', { X: '1' });
      expect(mockSyncServers).not.toHaveBeenCalled();
    });
  });

  // ─── reconnectServer ───────────────────────────────────────────

  describe('reconnectServer', () => {
    it('chama connectServer no bridge', async () => {
      useMCPStore.setState({ servers: [server1] });

      await useMCPStore.getState().reconnectServer('test-server');

      expect(mockConnectServer).toHaveBeenCalledWith('test-server');
      expect(useMCPStore.getState().loading).toBe(false);
    });

    it('seta syncError em caso de erro', async () => {
      mockConnectServer.mockRejectedValueOnce(new Error('connect fail'));

      await useMCPStore.getState().reconnectServer('test-server');

      expect(useMCPStore.getState().syncError).toBe('connect fail');
      expect(useMCPStore.getState().loading).toBe(false);
    });

    it('atualiza health após reconectar', async () => {
      useMCPStore.setState({ servers: [server1] });
      mockGetHealth.mockResolvedValueOnce([
        { key: 'test-server', status: 'connected', toolCount: 3 },
      ]);

      await useMCPStore.getState().reconnectServer('test-server');

      expect(useMCPStore.getState().servers[0].status).toBe('connected');
      expect(useMCPStore.getState().servers[0].toolCount).toBe(3);
    });
  });

  // ─── reconnectAll ──────────────────────────────────────────────

  describe('reconnectAll', () => {
    it('chama reconnectAll no bridge', async () => {
      await useMCPStore.getState().reconnectAll();

      expect(mockReconnectAll).toHaveBeenCalled();
      expect(useMCPStore.getState().loading).toBe(false);
    });

    it('seta syncError em caso de erro', async () => {
      mockReconnectAll.mockRejectedValueOnce(new Error('reconnect fail'));

      await useMCPStore.getState().reconnectAll();

      expect(useMCPStore.getState().syncError).toBe('reconnect fail');
      expect(useMCPStore.getState().loading).toBe(false);
    });
  });

  // ─── pollHealth (via syncAndRefresh) ───────────────────────────

  describe('pollHealth via syncAndRefresh', () => {
    it('para de fazer polling quando health retorna status settled', async () => {
      // First health call returns connecting, second returns connected
      mockGetHealth
        .mockResolvedValueOnce([{ key: 'my-mcp', status: 'connecting', toolCount: 0 }])
        .mockResolvedValueOnce([{ key: 'my-mcp', status: 'connecting', toolCount: 0 }])
        .mockResolvedValueOnce([{ key: 'my-mcp', status: 'connected', toolCount: 5 }]);

       
      const promise = useMCPStore.getState().addServer('my-mcp', 'https://localhost:8080');
      await vi.advanceTimersByTimeAsync(2000);
      await promise;

      expect(useMCPStore.getState().servers[0].status).toBe('connected');
      expect(useMCPStore.getState().servers[0].toolCount).toBe(5);
    });
  });

  // ─── handleStatusEvent (SSE mcp.status) ─────────────────────────

  describe('handleStatusEvent', () => {
    beforeEach(() => {
      useMCPStore.setState({
        servers: [
          { ...server1, status: 'connected', toolCount: 3 },
          { ...server2, status: 'disconnected', toolCount: 0 },
        ],
      });
    });

    it('atualiza status e error do servidor correspondente', () => {
      useMCPStore.getState().handleStatusEvent({
        key: 'test-server',
        status: 'error',
        error: 'connection refused',
      });

      const [s1, s2] = useMCPStore.getState().servers;
      expect(s1.status).toBe('error');
      expect(s1.statusError).toBe('connection refused');
      // segundo servidor inalterado
      expect(s2.status).toBe('disconnected');
      expect(s2.statusError).toBeUndefined();
    });

    it('atualiza toolCount quando evento inclui tools', () => {
      useMCPStore.getState().handleStatusEvent({
        key: 'test-server',
        status: 'connected',
        tools: 10,
      });

      expect(useMCPStore.getState().servers[0].toolCount).toBe(10);
    });

    it('preserva toolCount anterior quando tools não vem no evento', () => {
      useMCPStore.getState().handleStatusEvent({
        key: 'test-server',
        status: 'connected',
      });

      expect(useMCPStore.getState().servers[0].toolCount).toBe(3);
    });

    it('atualiza authUrl quando presente no evento', () => {
      const mockOpen = vi.fn();
      vi.stubGlobal('window', { open: mockOpen });

      useMCPStore.getState().handleStatusEvent({
        key: 'test-server',
        status: 'auth_required',
        auth_url: 'https://auth.example.com/authorize',
      });

      const srv = useMCPStore.getState().servers[0];
      expect(srv.status).toBe('auth_required');
      expect(srv.authUrl).toBe('https://auth.example.com/authorize');

      vi.unstubAllGlobals();
    });

    it('ignora chave inexistente sem alterar nenhum servidor', () => {
      const before = useMCPStore.getState().servers;

      useMCPStore.getState().handleStatusEvent({
        key: 'unknown-server',
        status: 'connected',
      });

      const after = useMCPStore.getState().servers;
      expect(after).toEqual(before);
    });

    it('NÃO abre browser automaticamente quando status é auth_required (só via botão manual)', () => {
      const mockOpen = vi.fn();
      vi.stubGlobal('window', { open: mockOpen });

      useMCPStore.getState().handleStatusEvent({
        key: 'test-server',
        status: 'auth_required',
        auth_url: 'https://auth.example.com/authorize',
      });

      // Browser NÃO deve abrir sozinho — o user decide via botão na MCPTab
      expect(mockOpen).not.toHaveBeenCalled();

      vi.unstubAllGlobals();
    });

    it('preserva authUrl no servidor quando status é auth_required', () => {
      useMCPStore.getState().handleStatusEvent({
        key: 'test-server',
        status: 'auth_required',
        auth_url: 'https://auth.example.com/authorize',
      });

      const srv = useMCPStore.getState().servers.find((s) => s.key === 'test-server');
      expect(srv?.status).toBe('auth_required');
      expect(srv?.authUrl).toBe('https://auth.example.com/authorize');
    });

    it('limpa statusError quando novo evento não tem error', () => {
      // Primeiro: setar um erro
      useMCPStore.getState().handleStatusEvent({
        key: 'test-server',
        status: 'error',
        error: 'timeout',
      });
      expect(useMCPStore.getState().servers[0].statusError).toBe('timeout');

      // Segundo: status sem error → statusError deve ser undefined
      useMCPStore.getState().handleStatusEvent({
        key: 'test-server',
        status: 'connected',
      });
      expect(useMCPStore.getState().servers[0].statusError).toBeUndefined();
    });
  });
});
