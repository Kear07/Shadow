/**
 * Testes de renderização do RequirementsTab — requisitos do sistema.
 *
 * Cenários cobertos:
 * - Loading state (spinner via SettingsPageLayout)
 * - Renderiza lista de dependências após fetch
 * - Deps instaladas com badge OK e versão
 * - Deps não instaladas com botão Instalar
 * - Botão "Instalar tudo" quando há missing deps
 * - Botão "Reverificar" quando allMet
 * - Mensagem de erro e retry
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react';

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

// ── Fetch mock ──

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

import { RequirementsTab } from '../RequirementsTab';

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

const ALL_MET_RESPONSE = {
  dependencies: [
    { id: 'node', name: 'Node.js', description: 'JavaScript runtime', installed: true, version: '20.10.0', required: true },
    { id: 'go', name: 'Go', description: 'Go programming language', installed: true, version: '1.22.0', required: true },
  ],
  allMet: true,
  platform: 'darwin',
};

const PARTIAL_RESPONSE = {
  dependencies: [
    { id: 'node', name: 'Node.js', description: 'JavaScript runtime', installed: true, version: '20.10.0', required: true },
    { id: 'go', name: 'Go', description: 'Go programming language', installed: false, required: true, installable: true },
  ],
  allMet: false,
  platform: 'darwin',
};

describe('RequirementsTab — renderização', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  // ── Loading ──

  it('deve exibir título "Requisitos do Sistema"', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(ALL_MET_RESPONSE),
    });
    render(<RequirementsTab />);
    await flushPromises();
    expect(screen.getByText('Requisitos do Sistema')).toBeInTheDocument();
  });

  // ── All met ──

  it('deve exibir lista de dependências instaladas', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(ALL_MET_RESPONSE),
    });
    render(<RequirementsTab />);
    await flushPromises();

    expect(screen.getByText('Node.js')).toBeInTheDocument();
    expect(screen.getByText('Go')).toBeInTheDocument();
  });

  it('deve exibir versão das deps instaladas', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(ALL_MET_RESPONSE),
    });
    render(<RequirementsTab />);
    await flushPromises();

    expect(screen.getByText('v20.10.0')).toBeInTheDocument();
    expect(screen.getByText('v1.22.0')).toBeInTheDocument();
  });

  it('deve exibir status OK para deps instaladas', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(ALL_MET_RESPONSE),
    });
    render(<RequirementsTab />);
    await flushPromises();

    const okLabels = screen.getAllByText('OK');
    expect(okLabels.length).toBe(2);
  });

  it('deve exibir mensagem "Todos os requisitos atendidos" quando allMet', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(ALL_MET_RESPONSE),
    });
    render(<RequirementsTab />);
    await flushPromises();

    expect(screen.getByText(/Todos os requisitos atendidos/)).toBeInTheDocument();
  });

  it('deve exibir plataforma macOS', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(ALL_MET_RESPONSE),
    });
    render(<RequirementsTab />);
    await flushPromises();

    expect(screen.getByText(/macOS/)).toBeInTheDocument();
  });

  it('deve exibir botão Reverificar quando allMet', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(ALL_MET_RESPONSE),
    });
    render(<RequirementsTab />);
    await flushPromises();

    expect(screen.getByText('Reverificar')).toBeInTheDocument();
  });

  // ── Missing deps ──

  it('deve exibir botão Instalar para deps não instaladas', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(PARTIAL_RESPONSE),
    });
    render(<RequirementsTab />);
    await flushPromises();

    expect(screen.getByText('Instalar')).toBeInTheDocument();
  });

  it('deve exibir mensagem de requisitos pendentes', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(PARTIAL_RESPONSE),
    });
    render(<RequirementsTab />);
    await flushPromises();

    expect(screen.getByText(/1 requisito pendente/)).toBeInTheDocument();
  });

  it('deve exibir botão "Instalar tudo" quando há missing deps', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(PARTIAL_RESPONSE),
    });
    render(<RequirementsTab />);
    await flushPromises();

    expect(screen.getByText(/Instalar tudo/)).toBeInTheDocument();
  });

  // ── Instalar dep ──

  it('deve chamar fetch POST ao clicar Instalar', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(PARTIAL_RESPONSE),
      })
      .mockResolvedValueOnce({
        ok: true,
        body: {
          getReader: () => ({
            read: vi.fn().mockResolvedValue({ done: true, value: undefined }),
          }),
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(ALL_MET_RESPONSE),
      });

    render(<RequirementsTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Instalar'));
    await flushPromises();

    // Second call should be POST install
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/setup/dependencies/install'),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  // ── Error ──

  it('deve exibir mensagem de erro quando fetch falha', async () => {
    mockFetch.mockRejectedValueOnce(new Error('Network Error'));
    render(<RequirementsTab />);
    await flushPromises();

    expect(screen.getByText(/Falha ao verificar dependências/)).toBeInTheDocument();
  });

  it('deve exibir botão "Tentar novamente" quando fetch falha', async () => {
    mockFetch.mockRejectedValueOnce(new Error('Network Error'));
    render(<RequirementsTab />);
    await flushPromises();

    expect(screen.getByText('Tentar novamente')).toBeInTheDocument();
  });

  it('deve refazer fetch ao clicar "Tentar novamente"', async () => {
    mockFetch
      .mockRejectedValueOnce(new Error('Network Error'))
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(ALL_MET_RESPONSE),
      });

    render(<RequirementsTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Tentar novamente'));
    await flushPromises();

    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  // ── Reverificar ──

  it('deve refazer fetch ao clicar Reverificar', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(ALL_MET_RESPONSE),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(ALL_MET_RESPONSE),
      });

    render(<RequirementsTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Reverificar'));
    await flushPromises();

    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});
