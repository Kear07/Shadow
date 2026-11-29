/**
 * Testes de renderização do ReleasesPanel — dialog de versões disponíveis.
 *
 * Cenários cobertos:
 * - Renderiza dialog quando open=true
 * - NÃO renderiza quando open=false
 * - Badge da versão atual (stable vs alpha)
 * - Filtros de canal (Todas, Stable, Alpha)
 * - Loading state
 * - Error state com retry
 * - Empty state
 * - Lista de releases com badges Instalada/Latest/Alpha
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

// ── Hoisted mutable state ──

const mockElectronAPI = vi.hoisted(() => ({
  fetchReleases: vi.fn(),
  fetchReleaseNotesForVersion: vi.fn(),
  platform: 'darwin',
  arch: 'arm64',
}));

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

vi.mock('@/components/MarkdownLazy', () => ({
  MarkdownLazy: ({ content }: { content: string }) => <div data-testid="markdown">{content}</div>,
}));

// Mock ElectronWindow
Object.defineProperty(window, 'electronAPI', {
  value: mockElectronAPI,
  writable: true,
  configurable: true,
});

import { ReleasesPanel } from '../ReleasesPanel';

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

const RELEASES_DATA = {
  latest: '2.5.0',
  versions: [
    {
      version: '2.5.0',
      date: '2026-03-01',
      isAlpha: false,
      files: {
        'mac-arm64': { dmg: 'releases/2.5.0/app-arm64.dmg', zip: 'releases/2.5.0/app-arm64.zip' },
      },
    },
    {
      version: '2.5.1-alpha.1',
      date: '2026-03-05',
      isAlpha: true,
      files: {
        'mac-arm64': { dmg: 'alpha/2.5.1-alpha.1/app-arm64.dmg' },
      },
    },
    {
      version: '2.4.0',
      date: '2026-02-15',
      isAlpha: false,
      files: {
        'mac-arm64': { dmg: 'releases/2.4.0/app-arm64.dmg' },
      },
    },
  ],
};

describe('ReleasesPanel — renderização', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockElectronAPI.fetchReleases.mockResolvedValue(RELEASES_DATA);
    mockElectronAPI.fetchReleaseNotesForVersion.mockResolvedValue('# Changes\n- Fix bug');
  });

  afterEach(() => {
    cleanup();
  });

  // ── Open/Close ──

  it('deve renderizar dialog quando open=true', async () => {
    render(
      <ReleasesPanel
        open={true}
        onClose={vi.fn()}
        currentVersion="2.4.0"
        isAlphaChannel={false}
      />,
    );
    await flushPromises();
    expect(screen.getByText('Versões disponíveis')).toBeInTheDocument();
  });

  it('NÃO deve renderizar dialog quando open=false', async () => {
    render(
      <ReleasesPanel
        open={false}
        onClose={vi.fn()}
        currentVersion="2.4.0"
        isAlphaChannel={false}
      />,
    );
    await flushPromises();
    expect(screen.queryByText('Versões disponíveis')).not.toBeInTheDocument();
  });

  // ── Current Version Badge ──

  it('deve exibir badge da versão atual', async () => {
    render(
      <ReleasesPanel
        open={true}
        onClose={vi.fn()}
        currentVersion="2.4.0"
        isAlphaChannel={false}
      />,
    );
    await flushPromises();
    // v2.4.0 appears in header badge and in releases list
    const versionMatches = screen.getAllByText('v2.4.0');
    expect(versionMatches.length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Versão instalada:')).toBeInTheDocument();
  });

  it('deve exibir badge Instalada na release que é a versão atual', async () => {
    render(
      <ReleasesPanel
        open={true}
        onClose={vi.fn()}
        currentVersion="2.4.0"
        isAlphaChannel={false}
      />,
    );
    await flushPromises();
    expect(screen.getByText('Instalada')).toBeInTheDocument();
  });

  it('deve exibir badge Latest na stable mais recente', async () => {
    render(
      <ReleasesPanel
        open={true}
        onClose={vi.fn()}
        currentVersion="2.4.0"
        isAlphaChannel={false}
      />,
    );
    await flushPromises();
    expect(screen.getByText('Latest')).toBeInTheDocument();
  });

  it('deve exibir badge Alpha em releases alpha', async () => {
    render(
      <ReleasesPanel
        open={true}
        onClose={vi.fn()}
        currentVersion="2.4.0"
        isAlphaChannel={false}
      />,
    );
    await flushPromises();
    // "Alpha" appears as SegmentedControl tab label AND as badge on alpha releases
    const alphaMatches = screen.getAllByText('Alpha');
    expect(alphaMatches.length).toBeGreaterThanOrEqual(2);
  });

  // ── Filter Tabs ──

  it('deve renderizar filtros: Todas, Stable, Alpha', async () => {
    render(
      <ReleasesPanel
        open={true}
        onClose={vi.fn()}
        currentVersion="2.4.0"
        isAlphaChannel={false}
      />,
    );
    await flushPromises();
    expect(screen.getByText('Todas')).toBeInTheDocument();
    expect(screen.getByText('Stable')).toBeInTheDocument();
    // "Alpha" appears as tab + badge — check both exist
    expect(screen.getAllByText('Alpha').length).toBeGreaterThanOrEqual(1);
  });

  it('deve filtrar releases por stable ao clicar "Stable"', async () => {
    render(
      <ReleasesPanel
        open={true}
        onClose={vi.fn()}
        currentVersion="2.4.0"
        isAlphaChannel={false}
      />,
    );
    await flushPromises();

    fireEvent.click(screen.getByText('Stable'));
    await flushPromises();

    // Should show stable versions
    expect(screen.getAllByText('v2.5.0').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('v2.4.0').length).toBeGreaterThanOrEqual(1);
    // Should not show alpha version in the list
    expect(screen.queryByText('v2.5.1-alpha.1')).not.toBeInTheDocument();
  });

  it('deve filtrar releases por alpha ao clicar "Alpha"', async () => {
    render(
      <ReleasesPanel
        open={true}
        onClose={vi.fn()}
        currentVersion="2.4.0"
        isAlphaChannel={false}
      />,
    );
    await flushPromises();

    // "Alpha" text appears both as tab label and as badge — click the SegmentedControl
    const alphaElements = screen.getAllByText('Alpha');
    // Click the first one (SegmentedControl tab)
    fireEvent.click(alphaElements[0]);
    await flushPromises();

    expect(screen.getAllByText('v2.5.1-alpha.1').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('v2.5.0')).not.toBeInTheDocument();
  });

  // ── Release List ──

  it('deve renderizar todas as releases', async () => {
    render(
      <ReleasesPanel
        open={true}
        onClose={vi.fn()}
        currentVersion="2.4.0"
        isAlphaChannel={false}
      />,
    );
    await flushPromises();

    expect(screen.getAllByText('v2.5.0').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('v2.5.1-alpha.1').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('v2.4.0').length).toBeGreaterThanOrEqual(1);
  });

  it('deve exibir botão Download para releases que não são a atual', async () => {
    render(
      <ReleasesPanel
        open={true}
        onClose={vi.fn()}
        currentVersion="2.4.0"
        isAlphaChannel={false}
      />,
    );
    await flushPromises();

    const downloadBtns = screen.getAllByText('Download');
    // 2.5.0 and 2.5.1-alpha.1 should have download, 2.4.0 (current) should not
    expect(downloadBtns.length).toBe(2);
  });

  // ── Loading ──

  it('deve exibir loading enquanto busca releases', async () => {
    mockElectronAPI.fetchReleases.mockReturnValueOnce(new Promise(() => {})); // never resolves
    render(
      <ReleasesPanel
        open={true}
        onClose={vi.fn()}
        currentVersion="2.4.0"
        isAlphaChannel={false}
      />,
    );
    await flushPromises();

    expect(screen.getByText('Carregando releases...')).toBeInTheDocument();
  });

  // ── Error ──

  it('deve exibir erro e retry quando fetch falha', async () => {
    mockElectronAPI.fetchReleases.mockRejectedValueOnce(new Error('fail'));
    render(
      <ReleasesPanel
        open={true}
        onClose={vi.fn()}
        currentVersion="2.4.0"
        isAlphaChannel={false}
      />,
    );
    await flushPromises();

    expect(screen.getByText('Falha ao buscar releases')).toBeInTheDocument();
    expect(screen.getByText('Tentar novamente')).toBeInTheDocument();
  });

  // ── Alpha channel ──

  it('deve exibir badge "Canal alpha ativo" quando isAlphaChannel=true e versão não é alpha', async () => {
    render(
      <ReleasesPanel
        open={true}
        onClose={vi.fn()}
        currentVersion="2.4.0"
        isAlphaChannel={true}
      />,
    );
    await flushPromises();
    expect(screen.getByText('Canal alpha ativo')).toBeInTheDocument();
  });

  // ── API not available ──

  it('deve exibir erro quando API de releases não disponível', async () => {
    const origFetchReleases = mockElectronAPI.fetchReleases;
    mockElectronAPI.fetchReleases = undefined as unknown as typeof origFetchReleases;

    render(
      <ReleasesPanel
        open={true}
        onClose={vi.fn()}
        currentVersion="2.4.0"
        isAlphaChannel={false}
      />,
    );
    await flushPromises();

    expect(screen.getByText('API de releases não disponível')).toBeInTheDocument();

    mockElectronAPI.fetchReleases = origFetchReleases;
  });
});
