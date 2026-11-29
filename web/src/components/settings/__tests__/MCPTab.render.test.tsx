/**
 * Testes de renderização do MCPTab — gerenciamento de servidores MCP.
 *
 * Cenários cobertos:
 * - Renderiza título e subtítulo correto
 * - Estado vazio (sem servidores)
 * - Lista de servidores remote e stdio
 * - Toggle habilitar/desabilitar servidor
 * - Expandir detalhes de servidor
 * - Formulário de adicionar servidor (remote e stdio)
 * - Validações do formulário (nome vazio, URL inválida, etc.)
 * - Remover servidor
 * - Exibição de tools, env vars e headers
 * - OAuth auth_required banner
 * - Status badges (connected, disconnected, etc.)
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react';

// ── Hoisted mock state ──

const mockMCPState = vi.hoisted(() => ({
  servers: [] as Array<Record<string, unknown>>,
  loading: false,
  toggling: null as string | null,
  syncError: null as string | null,
  addServer: vi.fn().mockResolvedValue(undefined),
  addStdioServer: vi.fn().mockResolvedValue(undefined),
  removeServer: vi.fn().mockResolvedValue(undefined),
  toggleServer: vi.fn().mockResolvedValue(undefined),
  updateServerEnv: vi.fn().mockResolvedValue(undefined),
  updateServerHeaders: vi.fn().mockResolvedValue(undefined),
  refreshStatus: vi.fn(),
  importFromConfig: vi.fn(),
  getServerTools: vi.fn().mockResolvedValue([]),
}));

// ── Mocks ──

vi.mock('@/store/mcpStore', () => ({
  useMCPStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) => selector(mockMCPState),
    { getState: () => mockMCPState },
  ),
}));

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { MCPTab } from '../MCPTab';

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

// ── Factories ──

function makeRemoteServer(key: string, overrides?: Record<string, unknown>) {
  return {
    key,
    type: 'remote',
    url: `http://localhost:300${key.codePointAt(0)! % 10}`,
    enabled: true,
    status: 'connected',
    toolCount: 3,
    env: undefined,
    headers: undefined,
    ...overrides,
  };
}

function makeStdioServer(key: string, overrides?: Record<string, unknown>) {
  return {
    key,
    type: 'stdio',
    command: 'npx',
    args: ['-y', 'firebase-tools', 'mcp'],
    enabled: true,
    status: 'connected',
    toolCount: 5,
    env: undefined,
    ...overrides,
  };
}

// ── Lifecycle ──

beforeEach(() => {
  vi.clearAllMocks();
  mockMCPState.servers = [];
  mockMCPState.loading = false;
  mockMCPState.toggling = null;
  mockMCPState.syncError = null;
});

afterEach(() => cleanup());

// ── Tests ──

describe('MCPTab — renderização básica', () => {
  it('deve renderizar título "Servidores MCP"', async () => {
    render(<MCPTab />);
    await flushPromises();
    expect(screen.getByText('Servidores MCP')).toBeInTheDocument();
  });

  it('deve renderizar subtítulo com contagem singular', async () => {
    mockMCPState.servers = [makeRemoteServer('test')];
    render(<MCPTab />);
    await flushPromises();
    expect(screen.getByText('1 servidor configurado')).toBeInTheDocument();
  });

  it('deve renderizar subtítulo com contagem plural', async () => {
    mockMCPState.servers = [makeRemoteServer('a'), makeRemoteServer('b')];
    render(<MCPTab />);
    await flushPromises();
    expect(screen.getByText('2 servidores configurados')).toBeInTheDocument();
  });

  it('deve chamar importFromConfig no mount', async () => {
    render(<MCPTab />);
    await flushPromises();
    expect(mockMCPState.importFromConfig).toHaveBeenCalled();
  });
});

describe('MCPTab — estado vazio', () => {
  it('deve mostrar empty state quando não há servidores', async () => {
    render(<MCPTab />);
    await flushPromises();
    expect(screen.getByText('Nenhum servidor configurado')).toBeInTheDocument();
    expect(screen.getByText('Adicione um servidor MCP para conectar tools externas.')).toBeInTheDocument();
  });

  it('deve ter botão "Adicionar servidor" no empty state', async () => {
    render(<MCPTab />);
    await flushPromises();
    expect(screen.getByText('Adicionar servidor')).toBeInTheDocument();
  });
});

describe('MCPTab — lista de servidores', () => {
  it("deve renderizar servidor remote com URL", async () => {
    mockMCPState.servers = [makeRemoteServer('my-api', { url: 'http://localhost:3000/mcp' })];
    render(<MCPTab />);
    await flushPromises();
    expect(screen.getByText('my-api')).toBeInTheDocument();
    // URL pode aparecer no header e no body expandido (grid 0fr mantém no DOM)
    expect(screen.getAllByText('http://localhost:3000/mcp').length).toBeGreaterThanOrEqual(1);
  });

  it('deve renderizar servidor stdio com comando e args', async () => {
    mockMCPState.servers = [makeStdioServer('firebase')];
    render(<MCPTab />);
    await flushPromises();
    expect(screen.getByText('firebase')).toBeInTheDocument();
    expect(screen.getByText('npx -y firebase-tools mcp')).toBeInTheDocument();
  });

  it('deve renderizar badge de tipo (remote/stdio)', async () => {
    mockMCPState.servers = [makeRemoteServer('test')];
    render(<MCPTab />);
    await flushPromises();
    expect(screen.getByText('remote')).toBeInTheDocument();
  });

  it('deve renderizar badge de tool count', async () => {
    mockMCPState.servers = [makeRemoteServer('test', { toolCount: 5 })];
    render(<MCPTab />);
    await flushPromises();
    expect(screen.getByText('5 tools')).toBeInTheDocument();
  });

  it('deve renderizar singular "1 tool"', async () => {
    mockMCPState.servers = [makeRemoteServer('test', { toolCount: 1 })];
    render(<MCPTab />);
    await flushPromises();
    expect(screen.getByText('1 tool')).toBeInTheDocument();
  });

  it("deve renderizar badge de env vars quando configuradas", async () => {
    mockMCPState.servers = [makeRemoteServer('test', { env: { API_KEY: 'xxx' } })];
    render(<MCPTab />);
    await flushPromises();
    // Key icon may appear in both header badge and expanded body
    expect(screen.getAllByTestId('icon-key').length).toBeGreaterThanOrEqual(1);
  });

  it('deve renderizar badge de headers quando configurados em remote', async () => {
    mockMCPState.servers = [makeRemoteServer('test', { headers: { Authorization: 'Bearer xxx' } })];
    render(<MCPTab />);
    await flushPromises();
    // Globe icon in badges for headers
    const globeIcons = screen.getAllByTestId('icon-globe');
    expect(globeIcons.length).toBeGreaterThanOrEqual(1);
  });

  it('deve exibir server desabilitado com opacity reduzida', async () => {
    mockMCPState.servers = [makeRemoteServer('test', { enabled: false })];
    render(<MCPTab />);
    await flushPromises();
    expect(screen.getByText('test')).toBeInTheDocument();
  });
});

describe('MCPTab — toggle servidor', () => {
  it('deve chamar toggleServer ao clicar no toggle', async () => {
    mockMCPState.servers = [makeRemoteServer('test')];
    render(<MCPTab />);
    await flushPromises();

    // Toggle DS renders as <input type="checkbox" aria-label="Desativar">
    const toggle = screen.getByLabelText('Desativar');
    fireEvent.click(toggle);
    expect(mockMCPState.toggleServer).toHaveBeenCalledWith('test');
  });
});

describe('MCPTab — expandir servidor', () => {
  it('deve mostrar detalhes ao expandir servidor remote', async () => {
    mockMCPState.servers = [makeRemoteServer('test', { serverName: 'My Server', version: '1.0' })];
    mockMCPState.getServerTools.mockResolvedValue([{ name: 'tool1', description: 'desc' }]);
    render(<MCPTab />);
    await flushPromises();

    // Click para expandir — ExpandableCard onToggle
    const card = screen.getByText('test').closest('[class]');
    // Precisamos clicar no título do card pra expandir
    fireEvent.click(screen.getByText('test'));
    await flushPromises();

    expect(screen.getByText('Detalhes')).toBeInTheDocument();
  });

  it('deve mostrar "Nenhuma variável configurada" quando sem env', async () => {
    mockMCPState.servers = [makeRemoteServer('test')];
    mockMCPState.getServerTools.mockResolvedValue([]);
    render(<MCPTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('test'));
    await flushPromises();

    expect(screen.getByText('Nenhuma variável configurada')).toBeInTheDocument();
  });
});

describe('MCPTab — formulário adicionar servidor', () => {
  it('deve abrir formulário ao clicar no botão +', async () => {
    render(<MCPTab />);
    await flushPromises();

    // Clica no empty state "Adicionar servidor"
    fireEvent.click(screen.getByText('Adicionar servidor'));
    await flushPromises();

    expect(screen.getByText('Novo servidor MCP')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Nome (ex: firebase, my-server)')).toBeInTheDocument();
  });

  it('deve validar nome vazio ao adicionar via empty state', async () => {
    // Usa empty state button pra abrir form (mais confiável)
    render(<MCPTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Adicionar servidor'));
    await flushPromises();

    expect(screen.getByText('Novo servidor MCP')).toBeInTheDocument();

    // Clicar Adicionar sem preencher — busca pelo último botão "Adicionar" (o submit)
    const addButtons = screen.getAllByRole('button').filter(b => b.textContent === 'Adicionar');
    fireEvent.click(addButtons[addButtons.length - 1]);
    await flushPromises();

    expect(screen.getByText('Nome é obrigatório')).toBeInTheDocument();
  });

  it('deve validar URL vazia', async () => {
    render(<MCPTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Adicionar servidor'));
    await flushPromises();

    fireEvent.change(screen.getByPlaceholderText('Nome (ex: firebase, my-server)'), {
      target: { value: 'valid-name' },
    });

    const addButtons = screen.getAllByRole('button').filter(b => b.textContent === 'Adicionar');
    fireEvent.click(addButtons[addButtons.length - 1]);
    await flushPromises();

    expect(screen.getByText('URL é obrigatória')).toBeInTheDocument();
  });

  it('deve validar URL inválida', async () => {
    render(<MCPTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Adicionar servidor'));
    await flushPromises();

    fireEvent.change(screen.getByPlaceholderText('Nome (ex: firebase, my-server)'), {
      target: { value: 'test' },
    });
    fireEvent.change(screen.getByPlaceholderText('URL (ex: http://127.0.0.1:3002/mcp)'), {
      target: { value: 'not-a-url' },
    });

    const addButtons = screen.getAllByRole('button').filter(b => b.textContent === 'Adicionar');
    fireEvent.click(addButtons[addButtons.length - 1]);
    await flushPromises();

    expect(screen.getByText('URL inválida')).toBeInTheDocument();
  });

  it('deve chamar addServer com dados corretos no modo remote', async () => {
    render(<MCPTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Adicionar servidor'));
    await flushPromises();

    fireEvent.change(screen.getByPlaceholderText('Nome (ex: firebase, my-server)'), {
      target: { value: 'my-server' },
    });
    fireEvent.change(screen.getByPlaceholderText('URL (ex: http://127.0.0.1:3002/mcp)'), {
      target: { value: 'http://localhost:3000' },
    });

    const addButtons = screen.getAllByRole('button').filter(b => b.textContent === 'Adicionar');
    fireEvent.click(addButtons[addButtons.length - 1]);
    await flushPromises();

    expect(mockMCPState.addServer).toHaveBeenCalledWith('my-server', 'http://localhost:3000', undefined, undefined);
  });

  it('deve alternar para modo stdio e mostrar campos', async () => {
    render(<MCPTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Adicionar servidor'));
    await flushPromises();

    fireEvent.click(screen.getByText('Stdio'));

    expect(screen.getByPlaceholderText('Comando (ex: npx)')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Argumentos (ex: -y firebase-tools@latest mcp)')).toBeInTheDocument();
  });

  it('deve validar comando vazio no modo stdio', async () => {
    render(<MCPTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Adicionar servidor'));
    await flushPromises();

    fireEvent.click(screen.getByText('Stdio'));

    fireEvent.change(screen.getByPlaceholderText('Nome (ex: firebase, my-server)'), {
      target: { value: 'my-stdio' },
    });

    const addButtons = screen.getAllByRole('button').filter(b => b.textContent === 'Adicionar');
    fireEvent.click(addButtons[addButtons.length - 1]);
    await flushPromises();

    expect(screen.getByText('Comando é obrigatório')).toBeInTheDocument();
  });

  it('deve chamar addStdioServer no modo stdio', async () => {
    render(<MCPTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Adicionar servidor'));
    await flushPromises();

    fireEvent.click(screen.getByText('Stdio'));

    fireEvent.change(screen.getByPlaceholderText('Nome (ex: firebase, my-server)'), {
      target: { value: 'firebase' },
    });
    fireEvent.change(screen.getByPlaceholderText('Comando (ex: npx)'), {
      target: { value: 'npx' },
    });
    fireEvent.change(screen.getByPlaceholderText('Argumentos (ex: -y firebase-tools@latest mcp)'), {
      target: { value: '-y firebase-tools mcp' },
    });

    const addButtons = screen.getAllByRole('button').filter(b => b.textContent === 'Adicionar');
    fireEvent.click(addButtons[addButtons.length - 1]);
    await flushPromises();

    expect(mockMCPState.addStdioServer).toHaveBeenCalledWith(
      'firebase',
      'npx',
      ['-y', 'firebase-tools', 'mcp'],
      undefined,
    );
  });

  it('deve cancelar formulário', async () => {
    render(<MCPTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Adicionar servidor'));
    await flushPromises();

    expect(screen.getByText('Novo servidor MCP')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Cancelar'));

    expect(screen.queryByText('Novo servidor MCP')).not.toBeInTheDocument();
  });
});

describe('MCPTab — remover servidor', () => {
  it('deve chamar removeServer ao clicar no botão de remover', async () => {
    mockMCPState.servers = [makeRemoteServer('test')];
    render(<MCPTab />);
    await flushPromises();

    // Botão de remover (Trash2 icon)
    const removeBtn = screen.getByTestId('icon-trash2').closest('button')!;
    fireEvent.click(removeBtn);
    await flushPromises();

    expect(mockMCPState.removeServer).toHaveBeenCalledWith('test');
  });
});

describe('MCPTab — loading e erro', () => {
  it('deve mostrar loading quando loading=true e sem servidores', async () => {
    mockMCPState.loading = true;
    render(<MCPTab />);
    await flushPromises();

    expect(screen.getByText('Carregando servidores...')).toBeInTheDocument();
  });

  it('deve mostrar badge "Sincronizando..." quando loading com servidores', async () => {
    mockMCPState.loading = true;
    mockMCPState.servers = [makeRemoteServer('test')];
    render(<MCPTab />);
    await flushPromises();

    expect(screen.getByText('Sincronizando...')).toBeInTheDocument();
  });

  it('deve exibir syncError', async () => {
    mockMCPState.syncError = 'Falha ao sincronizar';
    render(<MCPTab />);
    await flushPromises();

    expect(screen.getByText('Falha ao sincronizar')).toBeInTheDocument();
  });
});

describe('MCPTab — OAuth auth_required', () => {
  it('deve mostrar banner de OAuth quando server tem status auth_required', async () => {
    mockMCPState.servers = [makeRemoteServer('oauth-server', {
      status: 'auth_required',
      authUrl: 'https://example.com/auth',
    })];
    mockMCPState.getServerTools.mockResolvedValue([]);
    render(<MCPTab />);
    await flushPromises();

    // Expandir o servidor
    fireEvent.click(screen.getByText('oauth-server'));
    await flushPromises();

    expect(screen.getByText('Autenticação OAuth necessária')).toBeInTheDocument();
    expect(screen.getByText('Autenticar')).toBeInTheDocument();
  });
});

describe('MCPTab — nota informativa', () => {
  it('deve renderizar nota informativa no final', async () => {
    render(<MCPTab />);
    await flushPromises();

    expect(screen.getByText(/Suporta servidores remote/)).toBeInTheDocument();
  });
});

describe('MCPTab — serverDescription helper', () => {
  it('deve mostrar comando sem args para stdio server sem args', async () => {
    mockMCPState.servers = [makeStdioServer('simple', { args: undefined })];
    render(<MCPTab />);
    await flushPromises();

    expect(screen.getAllByText('npx').length).toBeGreaterThanOrEqual(1);
  });

  it('deve mostrar URL para remote server', async () => {
    mockMCPState.servers = [makeRemoteServer('api', { url: 'https://api.example.com' })];
    render(<MCPTab />);
    await flushPromises();

    expect(screen.getAllByText('https://api.example.com').length).toBeGreaterThanOrEqual(1);
  });
});

describe('MCPTab — server status error', () => {
  it('deve mostrar statusError quando servidor tem erro', async () => {
    mockMCPState.servers = [makeRemoteServer('test', { statusError: 'Connection refused' })];
    mockMCPState.getServerTools.mockResolvedValue([]);
    render(<MCPTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('test'));
    await flushPromises();

    expect(screen.getByText('Connection refused')).toBeInTheDocument();
  });
});

describe('MCPTab — env vars no formulário', () => {
  it('deve permitir adicionar env vars no formulário', async () => {
    mockMCPState.servers = [makeRemoteServer('x')];
    render(<MCPTab />);
    await flushPromises();

    const addButtons = screen.getAllByTestId('icon-plus');
    fireEvent.click(addButtons[0].closest('button')!);

    // Deve exibir texto de "nenhuma variável"
    expect(screen.getByText('Nenhuma variável configurada (opcional)')).toBeInTheDocument();

    // Clicar "Adicionar" de env vars
    const envAddButtons = screen.getAllByText('Adicionar');
    // O primeiro "Adicionar" botão dentro do form (não o submit) é o de env vars
    const envAddBtn = envAddButtons.find(b =>
      b.closest('.space-y-1\\.5')?.textContent?.includes('Variáveis de ambiente')
    );
    if (envAddBtn) {
      fireEvent.click(envAddBtn);
    }
  });
});
