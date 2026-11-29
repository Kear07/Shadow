/**
 * Testes de renderização do UpdateBanner — banner de auto-update.
 *
 * UpdateBanner depende de window.electronAPI para estado. Cenários cobertos:
 * - Não renderiza nada em estados silenciosos (idle, checking, not-available)
 * - Renderiza banner "available" com spinner e texto
 * - Renderiza banner "downloading" com barra de progresso e %
 * - Renderiza banner "downloaded" com botão de reiniciar
 * - Renderiza banner "error" com mensagem e botão retry
 * - AvailableBanner mostra retry após 60s (#341 RC-4)
 * - Botão retry chama checkForUpdate
 * - Botão instalar chama installUpdate
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';

// ─── Mocks ────────────────────────────────────────────────────────

// lucide-react — stubs com data-testid
// ReleaseNotesDialog — stub
vi.mock('../ReleaseNotesDialog', () => ({
  ReleaseNotesDialog: ({ open }: { open: boolean }) =>
    open ? <div data-testid="release-notes-dialog">Release Notes</div> : null,
}));

// formatBytes
vi.mock('@/lib/utils', () => ({
  formatBytes: (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`,
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

import { UpdateBanner } from '../UpdateBanner';
import type { UpdateProgress } from '@shadow/shared';

// ─── Helpers ──────────────────────────────────────────────────────

type MockElectronAPI = {
  getUpdateStatus: ReturnType<typeof vi.fn>;
  onUpdateStatus: ReturnType<typeof vi.fn>;
  checkForUpdate: ReturnType<typeof vi.fn>;
  installUpdate: ReturnType<typeof vi.fn>;
};

let mockApi: MockElectronAPI;
let statusCallback: ((p: UpdateProgress) => void) | null = null;

function setupElectronAPI(initialStatus: UpdateProgress) {
  const cleanupFn = vi.fn();
  statusCallback = null;

  mockApi = {
    getUpdateStatus: vi.fn().mockResolvedValue(initialStatus),
    onUpdateStatus: vi.fn((cb: (p: UpdateProgress) => void) => {
      statusCallback = cb;
      return cleanupFn;
    }),
    checkForUpdate: vi.fn().mockResolvedValue(undefined),
    installUpdate: vi.fn().mockResolvedValue(undefined),
  };

  (window as any).electronAPI = mockApi;
  return cleanupFn;
}

/** Simula push de novo status do main process */
function pushStatus(p: UpdateProgress) {
  act(() => {
    statusCallback?.(p);
  });
}

// ─── Tests ────────────────────────────────────────────────────────

describe('UpdateBanner — renderização', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.useRealTimers();
    delete (window as any).electronAPI;
    statusCallback = null;
  });

  // ── Estados silenciosos ──

  it('não deve renderizar nada quando status é idle', async () => {
    setupElectronAPI({ status: 'idle' });
    const { container } = render(<UpdateBanner />);
    await act(async () => {});
    expect(container.innerHTML).toBe('');
  });

  it('não deve renderizar nada quando status é checking', async () => {
    setupElectronAPI({ status: 'checking' });
    const { container } = render(<UpdateBanner />);
    await act(async () => {});
    expect(container.innerHTML).toBe('');
  });

  it('não deve renderizar nada quando status é not-available', async () => {
    setupElectronAPI({ status: 'not-available' });
    const { container } = render(<UpdateBanner />);
    await act(async () => {});
    expect(container.innerHTML).toBe('');
  });

  // ── Available ──

  it('deve renderizar banner available com spinner e texto', async () => {
    setupElectronAPI({
      status: 'available',
      updateInfo: { version: '2.0.0', releaseDate: '2026-03-18' },
    });
    render(<UpdateBanner />);
    await act(async () => {});

    expect(screen.getByText(/Nova versão disponível/)).toBeInTheDocument();
    expect(screen.getByText(/v2\.0\.0/)).toBeInTheDocument();
    expect(screen.getByText('Iniciando download em segundo plano…')).toBeInTheDocument();
    expect(screen.getByText('Ver novidades')).toBeInTheDocument();
  });

  it('deve mostrar retry no available após 60s sem progresso (#341 RC-4)', async () => {
    setupElectronAPI({
      status: 'available',
      updateInfo: { version: '2.0.0', releaseDate: '2026-03-18' },
    });
    render(<UpdateBanner />);
    await act(async () => {});

    // Antes do timeout: sem botão retry
    expect(screen.queryByText('Tentar novamente')).not.toBeInTheDocument();
    expect(screen.getByText('Iniciando download em segundo plano…')).toBeInTheDocument();

    // Avança 60s
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });

    // Depois do timeout: botão retry aparece + texto muda
    expect(screen.getByText('Tentar novamente')).toBeInTheDocument();
    expect(screen.getByText('O download pode ter travado')).toBeInTheDocument();
  });

  it('botão retry no available deve chamar checkForUpdate', async () => {
    setupElectronAPI({
      status: 'available',
      updateInfo: { version: '2.0.0', releaseDate: '2026-03-18' },
    });
    render(<UpdateBanner />);
    await act(async () => {});

    // Avança pra mostrar retry
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });

    fireEvent.click(screen.getByText('Tentar novamente'));
    expect(mockApi.checkForUpdate).toHaveBeenCalledOnce();
  });

  // ── Downloading ──

  it('deve renderizar banner downloading com progresso', async () => {
    setupElectronAPI({
      status: 'downloading',
      percent: 42,
      bytesPerSecond: 512000,
      transferred: 50 * 1024 * 1024,
      total: 120 * 1024 * 1024,
      updateInfo: { version: '2.0.0', releaseDate: '2026-03-18' },
    });
    render(<UpdateBanner />);
    await act(async () => {});

    expect(screen.getByText(/Baixando.*v2\.0\.0/)).toBeInTheDocument();
    expect(screen.getByText(/42%/)).toBeInTheDocument();
    expect(screen.getByText(/500 KB\/s/)).toBeInTheDocument();
  });

  it('deve mostrar barra de progresso no downloading', async () => {
    setupElectronAPI({
      status: 'downloading',
      percent: 75,
    });
    render(<UpdateBanner />);
    await act(async () => {});

    expect(screen.getByText(/75%/)).toBeInTheDocument();
  });

  // ── Downloaded ──

  it('deve renderizar banner downloaded com botão de reiniciar', async () => {
    setupElectronAPI({
      status: 'downloaded',
      updateInfo: { version: '2.0.0', releaseDate: '2026-03-18' },
    });
    render(<UpdateBanner />);
    await act(async () => {});

    expect(screen.getByText(/Atualização pronta.*v2\.0\.0/)).toBeInTheDocument();
    expect(screen.getByText('Reinicie para aplicar as novidades')).toBeInTheDocument();
    expect(screen.getByText('Reiniciar e atualizar')).toBeInTheDocument();
    expect(screen.getByText('Ver novidades')).toBeInTheDocument();
  });

  it('botão reiniciar deve chamar installUpdate', async () => {
    setupElectronAPI({
      status: 'downloaded',
      updateInfo: { version: '2.0.0', releaseDate: '2026-03-18' },
    });
    render(<UpdateBanner />);
    await act(async () => {});

    fireEvent.click(screen.getByText('Reiniciar e atualizar'));
    expect(mockApi.installUpdate).toHaveBeenCalledOnce();
  });

  // ── Error ──

  it('deve renderizar banner de erro com mensagem', async () => {
    setupElectronAPI({
      status: 'error',
      error: 'net::ERR_CONNECTION_REFUSED',
    });
    render(<UpdateBanner />);
    await act(async () => {});

    expect(screen.getByText('Falha na atualização')).toBeInTheDocument();
    expect(screen.getByText('net::ERR_CONNECTION_REFUSED')).toBeInTheDocument();
    expect(screen.getByText('Tentar novamente')).toBeInTheDocument();
  });

  it('deve mostrar mensagem padrão quando error está vazio', async () => {
    setupElectronAPI({
      status: 'error',
    });
    render(<UpdateBanner />);
    await act(async () => {});

    expect(screen.getByText('Erro desconhecido ao verificar atualizações')).toBeInTheDocument();
  });

  it('botão retry no erro deve chamar checkForUpdate', async () => {
    setupElectronAPI({
      status: 'error',
      error: 'timeout',
    });
    render(<UpdateBanner />);
    await act(async () => {});

    fireEvent.click(screen.getByText('Tentar novamente'));
    expect(mockApi.checkForUpdate).toHaveBeenCalledOnce();
  });

  it('retry deve resetar spinner após 15s se nenhum status chegar (#341 CR-2)', async () => {
    setupElectronAPI({
      status: 'error',
      error: 'timeout',
    });
    render(<UpdateBanner />);
    await act(async () => {});

    // Clicar retry — spinner aparece
    fireEvent.click(screen.getByText('Tentar novamente'));
    expect(screen.getByText('Verificando...')).toBeInTheDocument();

    // Avança 15s — fallback reseta o retrying
    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });

    // Spinner some, volta pra "Tentar novamente"
    expect(screen.queryByText('Verificando...')).not.toBeInTheDocument();
    expect(screen.getByText('Tentar novamente')).toBeInTheDocument();
  });

  // ── Transições de estado via push ──

  it('deve atualizar quando main process envia novo status', async () => {
    setupElectronAPI({ status: 'idle' });
    const { container } = render(<UpdateBanner />);
    await act(async () => {});

    // Inicialmente vazio
    expect(container.innerHTML).toBe('');

    // Push de status available
    pushStatus({
      status: 'available',
      updateInfo: { version: '3.0.0', releaseDate: '2026-03-18' },
    });

    expect(screen.getByText(/Nova versão disponível/)).toBeInTheDocument();
    expect(screen.getByText(/v3\.0\.0/)).toBeInTheDocument();
  });

  it('deve transicionar de available para downloading', async () => {
    setupElectronAPI({
      status: 'available',
      updateInfo: { version: '2.0.0', releaseDate: '2026-03-18' },
    });
    render(<UpdateBanner />);
    await act(async () => {});

    expect(screen.getByText('Iniciando download em segundo plano…')).toBeInTheDocument();

    pushStatus({
      status: 'downloading',
      percent: 10,
      updateInfo: { version: '2.0.0', releaseDate: '2026-03-18' },
    });

    expect(screen.getByText(/Baixando.*v2\.0\.0/)).toBeInTheDocument();
    expect(screen.getByText(/10%/)).toBeInTheDocument();
  });

  // ── Release Notes ──

  it('botão "Ver novidades" deve abrir dialog de release notes', async () => {
    setupElectronAPI({
      status: 'downloaded',
      updateInfo: { version: '2.0.0', releaseDate: '2026-03-18' },
    });
    render(<UpdateBanner />);
    await act(async () => {});

    expect(screen.queryByTestId('release-notes-dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Ver novidades'));

    expect(screen.getByTestId('release-notes-dialog')).toBeInTheDocument();
  });

  // ── Sem electronAPI ──

  it('deve renderizar vazio quando não há electronAPI (browser)', async () => {
    delete (window as any).electronAPI;
    const { container } = render(<UpdateBanner />);
    await act(async () => {});
    expect(container.innerHTML).toBe('');
  });
});
