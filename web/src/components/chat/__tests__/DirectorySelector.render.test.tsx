/**
 * Testes de renderização do DirectorySelector — seletor de diretório de trabalho.
 *
 * Cenários cobertos:
 * - Sem diretório: mostra botão "Diretório"
 * - Com diretório: mostra nome da pasta, branch git, botão clear
 * - handleClear limpa workingDirectory
 * - Exibe último segmento do path como nome curto
 * - Branch git aparece quando disponível
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

// ── Mocks ──

const mockStoreState = vi.hoisted(() => ({
  workingDirectory: null as string | null,
  gitBranch: null as string | null,
  setWorkingDirectory: vi.fn(),
}));

vi.mock('@/store/chatStore', () => ({
  useChatStore: (selector: (s: typeof mockStoreState) => unknown) => selector(mockStoreState),
}));

vi.mock('@/store/settingsStore', () => ({
  isElectron: () => false,
  getElectronAPI: () => null,
}));

import { DirectorySelector } from '../DirectorySelector';

describe('DirectorySelector — renderização', () => {
  beforeEach(() => {
    mockStoreState.workingDirectory = null;
    mockStoreState.gitBranch = null;
    mockStoreState.setWorkingDirectory = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  // ── Sem diretório ──

  it('deve mostrar botão "Diretório" quando sem diretório selecionado', () => {
    render(<DirectorySelector />);
    expect(screen.getByText('Diretório')).toBeInTheDocument();
    expect(screen.getByTestId('icon-folder-open')).toBeInTheDocument();
  });

  it('NÃO deve mostrar botão clear quando sem diretório', () => {
    render(<DirectorySelector />);
    expect(screen.queryByTitle('Remover diretório')).not.toBeInTheDocument();
  });

  // ── Com diretório ──

  it('deve mostrar nome curto da pasta quando diretório selecionado', () => {
    mockStoreState.workingDirectory = '/Users/lucas/Projetos/meu-app';
    render(<DirectorySelector />);
    expect(screen.getByText('meu-app')).toBeInTheDocument();
  });

  it('deve mostrar branch git quando disponível', () => {
    mockStoreState.workingDirectory = '/home/user/project';
    mockStoreState.gitBranch = 'feat/awesome';
    render(<DirectorySelector />);
    expect(screen.getByText('feat/awesome')).toBeInTheDocument();
    expect(screen.getByTestId('icon-git-branch')).toBeInTheDocument();
  });

  it('NÃO deve mostrar branch quando null', () => {
    mockStoreState.workingDirectory = '/home/user/project';
    mockStoreState.gitBranch = null;
    render(<DirectorySelector />);
    expect(screen.queryByTestId('icon-git-branch')).not.toBeInTheDocument();
  });

  it('deve mostrar botão clear quando diretório selecionado', () => {
    mockStoreState.workingDirectory = '/home/user/project';
    render(<DirectorySelector />);
    expect(screen.getByTitle('Remover diretório')).toBeInTheDocument();
  });

  it('handleClear deve chamar setWorkingDirectory(null, null)', () => {
    mockStoreState.workingDirectory = '/home/user/project';
    render(<DirectorySelector />);
    fireEvent.click(screen.getByTitle('Remover diretório'));
    expect(mockStoreState.setWorkingDirectory).toHaveBeenCalledWith(null, null);
  });

  it('deve ter title com path completo no chip', () => {
    mockStoreState.workingDirectory = '/home/user/project';
    const { container } = render(<DirectorySelector />);
    // O wrapper div tem title={workingDirectory}
    const chip = container.querySelector('[title="/home/user/project"]');
    expect(chip).toBeTruthy();
  });
});
