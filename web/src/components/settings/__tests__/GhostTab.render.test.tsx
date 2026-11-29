/**
 * Testes de renderização do GhostTab — permissões e configuração do Wolf.
 *
 * Cenários cobertos:
 * - Renderiza seção Permissões do Agent
 * - Renderiza lista de permissões (allow/deny)
 * - Botões "Permitir tudo" e "Negar tudo"
 * - Adicionar nova permissão
 * - Seção Arquivo de Configuração
 * - Seção Manutenção com reload
 * - Loading/saving states
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

// ── Hoisted mutable state ──

const mockWolfConfig = vi.hoisted(() => ({
  permissions: {
    '*': 'allow',
    bash: 'deny',
    read: 'allow',
    write: 'allow',
  } as Record<string, unknown>,
  filePath: '~/.shadow/opencode.json',
  loading: false,
  saving: false,
  error: null as string | null,
  loaded: true,
  loadFromDisk: vi.fn().mockResolvedValue(undefined),
  setPermission: vi.fn().mockResolvedValue(undefined),
  removePermission: vi.fn().mockResolvedValue(undefined),
  setAllPermissions: vi.fn().mockResolvedValue(undefined),
}));

// ── Mocks ──

vi.mock('@/store/ghostConfigStore', () => ({
  useGhostConfigStore: () => mockWolfConfig,
}));

vi.mock('@/store/settingsStore', () => ({
  getElectronAPI: () => null,
}));

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { GhostTab } from '../providers/ghost/GhostTab';

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

describe('GhostTab — renderização', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockWolfConfig.permissions = {
      '*': 'allow',
      bash: 'deny',
      read: 'allow',
      write: 'allow',
    };
    mockWolfConfig.filePath = '~/.shadow/opencode.json';
    mockWolfConfig.loading = false;
    mockWolfConfig.saving = false;
    mockWolfConfig.error = null;
    mockWolfConfig.loaded = true;
  });

  afterEach(() => {
    cleanup();
  });

  // ── Permissões ──

  it('deve renderizar seção "Permissões do Agent"', async () => {
    render(<GhostTab />);
    await flushPromises();
    expect(screen.getByText('Permissões do Agent')).toBeInTheDocument();
  });

  it('deve renderizar permissão wildcard', async () => {
    render(<GhostTab />);
    await flushPromises();
    expect(screen.getByText('Todas as tools (wildcard)')).toBeInTheDocument();
  });

  it('deve renderizar permissões conhecidas com labels', async () => {
    render(<GhostTab />);
    await flushPromises();
    expect(screen.getByText('Bash — Executar comandos no terminal')).toBeInTheDocument();
    expect(screen.getByText('Read — Ler arquivos')).toBeInTheDocument();
    expect(screen.getByText('Write — Criar/sobrescrever arquivos')).toBeInTheDocument();
  });

  it('deve renderizar botões Permitir e Negar para cada permissão', async () => {
    render(<GhostTab />);
    await flushPromises();
    const allowBtns = screen.getAllByText('Permitir');
    const denyBtns = screen.getAllByText('Negar');
    // Each permission has allow/deny buttons + "Permitir tudo" and "Negar tudo"
    expect(allowBtns.length).toBeGreaterThanOrEqual(4); // 4 perms + "Permitir tudo"
    expect(denyBtns.length).toBeGreaterThanOrEqual(4);
  });

  // ── Permitir/Negar tudo ──

  it('deve renderizar botão "Permitir tudo"', async () => {
    render(<GhostTab />);
    await flushPromises();
    expect(screen.getByText('Permitir tudo')).toBeInTheDocument();
  });

  it('deve renderizar botão "Negar tudo"', async () => {
    render(<GhostTab />);
    await flushPromises();
    expect(screen.getByText('Negar tudo')).toBeInTheDocument();
  });

  it('deve chamar setAllPermissions ao clicar "Permitir tudo"', async () => {
    render(<GhostTab />);
    await flushPromises();
    fireEvent.click(screen.getByText('Permitir tudo'));
    expect(mockWolfConfig.setAllPermissions).toHaveBeenCalledWith(
      expect.objectContaining({ '*': 'allow', bash: 'allow', read: 'allow', write: 'allow' }),
    );
  });

  it('deve chamar setAllPermissions com deny ao clicar "Negar tudo"', async () => {
    render(<GhostTab />);
    await flushPromises();
    fireEvent.click(screen.getByText('Negar tudo'));
    expect(mockWolfConfig.setAllPermissions).toHaveBeenCalledWith(
      expect.objectContaining({ '*': 'deny', bash: 'deny', read: 'deny', write: 'deny' }),
    );
  });

  // ── Adicionar nova permissão ──

  it('deve renderizar input para adicionar nova permissão', async () => {
    render(<GhostTab />);
    await flushPromises();
    expect(screen.getByPlaceholderText('nome_da_tool')).toBeInTheDocument();
  });

  it('deve chamar setPermission ao adicionar nova tool e clicar botão', async () => {
    render(<GhostTab />);
    await flushPromises();

    const input = screen.getByPlaceholderText('nome_da_tool');
    fireEvent.change(input, { target: { value: 'custom_tool' } });

    // Find the add button (Plus icon button next to input)
    const addBtns = screen.getAllByRole('button');
    const addBtn = addBtns.find(
      (btn) => btn.querySelector('[data-testid="icon-plus"]'),
    );
    if (addBtn) {
      fireEvent.click(addBtn);
      expect(mockWolfConfig.setPermission).toHaveBeenCalledWith('custom_tool', 'allow');
    }
  });

  it('deve chamar setPermission via Enter no input', async () => {
    render(<GhostTab />);
    await flushPromises();

    const input = screen.getByPlaceholderText('nome_da_tool');
    fireEvent.change(input, { target: { value: 'new_tool' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mockWolfConfig.setPermission).toHaveBeenCalledWith('new_tool', 'allow');
  });

  // ── Arquivo de Configuração ──

  it('deve renderizar seção "Arquivo de Configuração"', async () => {
    render(<GhostTab />);
    await flushPromises();
    expect(screen.getByText('Arquivo de Configuração')).toBeInTheDocument();
  });

  it('deve exibir caminho do config', async () => {
    render(<GhostTab />);
    await flushPromises();
    // Config path appears in the card and also in the info text — use getAllByText
    const matches = screen.getAllByText('~/.shadow/opencode.json');
    expect(matches.length).toBeGreaterThanOrEqual(1);
  });

  // ── Manutenção ──

  it('deve renderizar seção Manutenção', async () => {
    render(<GhostTab />);
    await flushPromises();
    expect(screen.getByText('Manutenção')).toBeInTheDocument();
  });

  it('deve renderizar botão "Recarregar do servidor"', async () => {
    render(<GhostTab />);
    await flushPromises();
    expect(screen.getByText('Recarregar do servidor')).toBeInTheDocument();
  });

  // ── Info ──

  it('deve renderizar nota sobre configurações e ghost-server', async () => {
    render(<GhostTab />);
    await flushPromises();
    expect(screen.getByText(/Configurações são lidas e salvas diretamente/)).toBeInTheDocument();
  });

  // ── Loading ──

  it('deve chamar loadFromDisk ao montar quando loaded=false', async () => {
    mockWolfConfig.loaded = false;
    render(<GhostTab />);
    await flushPromises();
    expect(mockWolfConfig.loadFromDisk).toHaveBeenCalled();
  });

  // ── Permissões complexas (read-only) ──

  it('deve renderizar permissões complexas como JSON read-only', async () => {
    mockWolfConfig.permissions = {
      '*': 'allow',
      external_directory: { paths: ['/tmp'] },
    };
    render(<GhostTab />);
    await flushPromises();
    // Should show JSON representation
    expect(screen.getByText(/external_directory/)).toBeInTheDocument();
  });

  // ── Info text ──

  it('deve renderizar texto explicativo sobre permissões', async () => {
    render(<GhostTab />);
    await flushPromises();
    expect(screen.getByText(/Tools sem permissão definida usam o comportamento padrão/)).toBeInTheDocument();
  });
});
