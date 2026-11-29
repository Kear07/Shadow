/**
 * Testes de renderização do SoulTab — personalidade do agente.
 *
 * Cenários cobertos:
 * - Seção Identidade com nome do agente
 * - Edição de nome
 * - Toggle auto-evolução
 * - Categorias de traços renderizadas
 * - Formulário de adicionar traço
 * - Seção de preferências do usuário
 * - Botão de reset
 * - Instruções Extras (textarea)
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

// ── Hoisted mutable state ──

const mockSoulState = vi.hoisted(() => ({
  traits: [
    {
      id: 'trait-1',
      category: 'personality' as const,
      label: 'Prestativo',
      value: 'Sempre ajuda',
      confidence: 95,
      source: 'user' as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'trait-2',
      category: 'style' as const,
      label: 'Conciso',
      value: 'Respostas curtas',
      confidence: 80,
      source: 'auto' as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ],
  preferences: [
    { id: 'pref-1', key: 'linguagem', value: 'TypeScript', category: 'behavior' as const },
  ],
  agentName: 'Shadow',
  customPrompt: '',
  autoEvolve: true,
  addTrait: vi.fn(),
  removeTrait: vi.fn(),
  addPreference: vi.fn(),
  removePreference: vi.fn(),
  setAgentName: vi.fn(),
  setCustomPrompt: vi.fn(),
  setAutoEvolve: vi.fn(),
  resetToDefaults: vi.fn(),
}));

// ── Mocks ──

vi.mock('@/store/soulStore', () => ({
  useSoulStore: () => mockSoulState,
}));

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { SoulTab } from '../SoulTab';

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

describe('SoulTab — renderização', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSoulState.agentName = 'Shadow';
    mockSoulState.autoEvolve = true;
    mockSoulState.customPrompt = '';
  });

  afterEach(() => {
    cleanup();
  });

  // ── Identidade ──

  it('deve renderizar título "Personalidade" no header', async () => {
    render(<SoulTab />);
    await flushPromises();
    // Title appears in SettingsPageLayout header and as category label — use getAllByText
    const matches = screen.getAllByText('Personalidade');
    expect(matches.length).toBeGreaterThanOrEqual(1);
  });

  it('deve renderizar seção Identidade com nome do agente', async () => {
    render(<SoulTab />);
    await flushPromises();
    expect(screen.getByText('Identidade')).toBeInTheDocument();
    expect(screen.getByText('Shadow')).toBeInTheDocument();
  });

  it('deve entrar em modo de edição de nome ao clicar no botão Editar', async () => {
    render(<SoulTab />);
    await flushPromises();

    fireEvent.click(screen.getByLabelText('Editar nome'));
    expect(screen.getByDisplayValue('Shadow')).toBeInTheDocument();
  });

  it('deve confirmar edição de nome ao clicar check', async () => {
    render(<SoulTab />);
    await flushPromises();

    fireEvent.click(screen.getByLabelText('Editar nome'));
    const input = screen.getByDisplayValue('Shadow');
    fireEvent.change(input, { target: { value: 'Novo Nome' } });
    fireEvent.click(screen.getByLabelText('Confirmar nome'));

    expect(mockSoulState.setAgentName).toHaveBeenCalledWith('Novo Nome');
  });

  it('deve cancelar edição de nome ao clicar X', async () => {
    render(<SoulTab />);
    await flushPromises();

    fireEvent.click(screen.getByLabelText('Editar nome'));
    const input = screen.getByDisplayValue('Shadow');
    fireEvent.change(input, { target: { value: 'Mudança' } });
    fireEvent.click(screen.getByLabelText('Cancelar edição'));

    // Não deve ter chamado setAgentName
    expect(mockSoulState.setAgentName).not.toHaveBeenCalled();
  });

  // ── Auto-evolução ──

  it('deve renderizar toggle de auto-evolução', async () => {
    render(<SoulTab />);
    await flushPromises();
    expect(screen.getByText('Auto-evolução')).toBeInTheDocument();
  });

  // ── Categorias de Traços ──

  it('deve renderizar todas as categorias', async () => {
    render(<SoulTab />);
    await flushPromises();
    // "Personalidade" appears both as page title and category — use getAllByText
    expect(screen.getAllByText('Personalidade').length).toBeGreaterThanOrEqual(2);
    // "Preferências" appears as category and as "Preferências do Usuário" section
    expect(screen.getAllByText('Preferências').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Estilo')).toBeInTheDocument();
    expect(screen.getByText('Princípios')).toBeInTheDocument();
    expect(screen.getByText('Contexto')).toBeInTheDocument();
  });

  it('deve renderizar traços existentes com label e valor', async () => {
    render(<SoulTab />);
    await flushPromises();
    expect(screen.getByText('Prestativo')).toBeInTheDocument();
    expect(screen.getByText('Sempre ajuda')).toBeInTheDocument();
    expect(screen.getByText('Conciso')).toBeInTheDocument();
  });

  it('deve renderizar badge de source do traço', async () => {
    render(<SoulTab />);
    await flushPromises();
    expect(screen.getByText('Manual')).toBeInTheDocument();
    expect(screen.getByText('Auto')).toBeInTheDocument();
  });

  it('deve renderizar contagem de traços por categoria', async () => {
    render(<SoulTab />);
    await flushPromises();
    // Multiple categories show (1) or (0) — use getAllByText
    const ones = screen.getAllByText('(1)');
    expect(ones.length).toBeGreaterThanOrEqual(1);
  });

  // ── Adicionar Traço ──

  it('deve exibir formulário de adicionar traço ao clicar no botão', async () => {
    render(<SoulTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Adicionar traço'));

    expect(screen.getByPlaceholderText('Nome do traço')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Descrição do traço')).toBeInTheDocument();
    expect(screen.getByText('Adicionar')).toBeInTheDocument();
    expect(screen.getByText('Cancelar')).toBeInTheDocument();
  });

  it('deve chamar addTrait ao preencher e submeter o formulário', async () => {
    render(<SoulTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Adicionar traço'));

    fireEvent.change(screen.getByPlaceholderText('Nome do traço'), {
      target: { value: 'Novo Traço' },
    });
    fireEvent.change(screen.getByPlaceholderText('Descrição do traço'), {
      target: { value: 'Descrição do novo traço' },
    });

    fireEvent.click(screen.getByText('Adicionar'));

    expect(mockSoulState.addTrait).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'personality',
        label: 'Novo Traço',
        value: 'Descrição do novo traço',
        confidence: 70,
        source: 'user',
      }),
    );
  });

  it('deve fechar formulário ao clicar Cancelar', async () => {
    render(<SoulTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Adicionar traço'));
    expect(screen.getByPlaceholderText('Nome do traço')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Cancelar'));
    expect(screen.queryByPlaceholderText('Nome do traço')).not.toBeInTheDocument();
  });

  // ── Preferências ──

  it('deve renderizar seção Preferências do Usuário', async () => {
    render(<SoulTab />);
    await flushPromises();
    expect(screen.getByText('Preferências do Usuário')).toBeInTheDocument();
  });

  it('deve renderizar preferências existentes', async () => {
    render(<SoulTab />);
    await flushPromises();
    expect(screen.getByText(/linguagem/)).toBeInTheDocument();
    expect(screen.getByText('TypeScript')).toBeInTheDocument();
  });

  it('deve exibir formulário de adicionar preferência', async () => {
    render(<SoulTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Adicionar preferência'));

    expect(screen.getByPlaceholderText('Chave (ex: linguagem)')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Valor (ex: TypeScript)')).toBeInTheDocument();
  });

  // ── Instruções Extras ──

  it('deve renderizar seção Instruções Extras', async () => {
    render(<SoulTab />);
    await flushPromises();
    expect(screen.getByText('Instruções Extras')).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText('Instruções adicionais para o system prompt (opcional)'),
    ).toBeInTheDocument();
  });

  // ── Reset ──

  it('deve renderizar botão "Resetar personalidade"', async () => {
    render(<SoulTab />);
    await flushPromises();
    expect(screen.getByText('Resetar personalidade')).toBeInTheDocument();
  });

  it('deve chamar resetToDefaults ao clicar "Resetar personalidade"', async () => {
    render(<SoulTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Resetar personalidade'));
    expect(mockSoulState.resetToDefaults).toHaveBeenCalled();
  });

  // ── Confiança ──

  it('deve exibir porcentagem de confiança do traço', async () => {
    render(<SoulTab />);
    await flushPromises();
    expect(screen.getByText('95%')).toBeInTheDocument();
    expect(screen.getByText('80%')).toBeInTheDocument();
  });
});
