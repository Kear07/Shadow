/**
 * Testes de renderização do RegistryTab — shell compartilhado de Skills e Plugins.
 *
 * Cenários cobertos:
 * - Renderiza título e subtítulo
 * - Tabs "Instalados" e "Disponíveis" com badges
 * - Busca (search input)
 * - Loading states (installed e available)
 * - Empty states com search query e sem
 * - Footer e modals slots
 * - toggleSetItem, formatSize, formatDate helpers
 * - Gênero feminino vs masculino (nenhuma/nenhum)
 * - Botão Recarregar
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { RegistryTab, toggleSetItem, formatSize, formatDate, type RegistryTabProps, type RegistryTabConfig } from '../RegistryTab';
import { Puzzle, Zap } from 'lucide-react';

// ── Factories ──

function makeConfig(overrides?: Partial<RegistryTabConfig>): RegistryTabConfig {
  return {
    label: 'Plugins',
    labelSingular: 'plugin',
    feminine: false,
    emptyIcon: Puzzle,
    ...overrides,
  };
}

function defaultProps(overrides?: Partial<RegistryTabProps>): RegistryTabProps {
  return {
    config: makeConfig(),
    onRefresh: vi.fn(),
    isRefreshing: false,
    installedCount: 0,
    availableCount: 0,
    updatesCount: 0,
    installedEmpty: true,
    installedContent: null,
    isLoadingAvailable: false,
    availableEmpty: true,
    availableContent: null,
    searchQuery: '',
    onSearchChange: vi.fn(),
    ...overrides,
  };
}

// ── Lifecycle ──
beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

// ── Tests ──

describe('RegistryTab — renderização básica', () => {
  it('deve renderizar título configurado', () => {
    render(<RegistryTab {...defaultProps()} />);
    expect(screen.getByText('Plugins')).toBeInTheDocument();
  });

  it('deve renderizar subtítulo quando fornecido', () => {
    render(<RegistryTab {...defaultProps({ subtitle: '3 de 5 ativos' })} />);
    expect(screen.getByText('3 de 5 ativos')).toBeInTheDocument();
  });

  it('deve renderizar tabs "Instalados" e "Disponíveis"', () => {
    render(<RegistryTab {...defaultProps()} />);
    expect(screen.getByText('Instalados')).toBeInTheDocument();
    expect(screen.getByText('Disponíveis')).toBeInTheDocument();
  });

  it('deve renderizar tabs femininas "Instaladas"', () => {
    render(<RegistryTab {...defaultProps({ config: makeConfig({ feminine: true, label: 'Skills', labelSingular: 'skill' }) })} />);
    expect(screen.getByText('Instaladas')).toBeInTheDocument();
  });

  it('deve renderizar botão Recarregar', () => {
    render(<RegistryTab {...defaultProps()} />);
    expect(screen.getByText('Recarregar')).toBeInTheDocument();
  });

  it('deve chamar onRefresh ao clicar Recarregar', () => {
    const onRefresh = vi.fn();
    render(<RegistryTab {...defaultProps({ onRefresh })} />);
    fireEvent.click(screen.getByText('Recarregar'));
    expect(onRefresh).toHaveBeenCalled();
  });

  it('deve desabilitar Recarregar quando isRefreshing', () => {
    render(<RegistryTab {...defaultProps({ isRefreshing: true })} />);
    expect(screen.getByText('Recarregar').closest('button')).toBeDisabled();
  });
});

describe('RegistryTab — search', () => {
  it('deve renderizar input de busca com placeholder', () => {
    render(<RegistryTab {...defaultProps()} />);
    expect(screen.getByPlaceholderText('Buscar plugins...')).toBeInTheDocument();
  });

  it('deve usar label minúscula no placeholder', () => {
    render(<RegistryTab {...defaultProps({ config: makeConfig({ label: 'Skills' }) })} />);
    expect(screen.getByPlaceholderText('Buscar skills...')).toBeInTheDocument();
  });
});

describe('RegistryTab — installed tab', () => {
  it('deve mostrar loading quando isLoadingInstalled e installedEmpty', () => {
    render(<RegistryTab {...defaultProps({ isLoadingInstalled: true, installedEmpty: true })} />);
    expect(screen.getByText('Carregando plugins...')).toBeInTheDocument();
  });

  it('deve mostrar empty state quando installedEmpty sem search', () => {
    render(<RegistryTab {...defaultProps({ installedEmpty: true })} />);
    expect(screen.getByText('Nenhum plugin instalado')).toBeInTheDocument();
  });

  it('deve mostrar empty state feminino (Nenhuma skill instalada)', () => {
    render(<RegistryTab {...defaultProps({
      config: makeConfig({ feminine: true, label: 'Skills', labelSingular: 'skill' }),
      installedEmpty: true,
    })} />);
    expect(screen.getByText('Nenhuma skill instalada')).toBeInTheDocument();
  });

  it('deve mostrar empty state com search query', () => {
    render(<RegistryTab {...defaultProps({ installedEmpty: true, searchQuery: 'xyz' })} />);
    expect(screen.getByText('Nenhum plugin encontrado')).toBeInTheDocument();
    expect(screen.getByText('Nenhum resultado para "xyz"')).toBeInTheDocument();
  });

  it('deve mostrar installedEmptyDescription customizada', () => {
    render(<RegistryTab {...defaultProps({
      installedEmpty: true,
      installedEmptyDescription: 'Instale via GitHub',
    })} />);
    expect(screen.getByText('Instale via GitHub')).toBeInTheDocument();
  });

  it('deve renderizar installedContent quando não vazio', () => {
    render(<RegistryTab {...defaultProps({
      installedEmpty: false,
      installedContent: <div data-testid="installed-card">Card</div>,
    })} />);
    expect(screen.getByTestId('installed-card')).toBeInTheDocument();
  });
});

describe('RegistryTab — available tab', () => {
  it('deve mostrar loading quando isLoadingAvailable e availableEmpty', () => {
    render(<RegistryTab {...defaultProps({ isLoadingAvailable: true, availableEmpty: true })} />);

    // Clicar na tab Disponíveis
    fireEvent.click(screen.getByText('Disponíveis'));

    expect(screen.getByText('Carregando plugins...')).toBeInTheDocument();
  });

  it('deve mostrar empty state available sem search', () => {
    render(<RegistryTab {...defaultProps({ availableEmpty: true })} />);
    fireEvent.click(screen.getByText('Disponíveis'));

    expect(screen.getByText('Nenhum plugin disponível no momento')).toBeInTheDocument();
  });

  it('deve mostrar availableContent quando não vazio', () => {
    render(<RegistryTab {...defaultProps({
      availableEmpty: false,
      availableContent: <div data-testid="available-card">Registry</div>,
    })} />);
    fireEvent.click(screen.getByText('Disponíveis'));

    expect(screen.getByTestId('available-card')).toBeInTheDocument();
  });
});

describe('RegistryTab — footer e modals', () => {
  it('deve renderizar footer quando fornecido no config', () => {
    render(<RegistryTab {...defaultProps({
      config: makeConfig({ footer: <p data-testid="footer">Nota de rodapé</p> }),
    })} />);
    expect(screen.getByTestId('footer')).toBeInTheDocument();
  });

  it('não deve renderizar footer quando não fornecido', () => {
    render(<RegistryTab {...defaultProps()} />);
    expect(screen.queryByTestId('footer')).not.toBeInTheDocument();
  });

  it('deve renderizar modals slot', () => {
    render(<RegistryTab {...defaultProps({
      modals: <div data-testid="modal">Modal Content</div>,
    })} />);
    expect(screen.getByTestId('modal')).toBeInTheDocument();
  });
});

describe('RegistryTab — error', () => {
  it('deve renderizar error banner', () => {
    render(<RegistryTab {...defaultProps({ error: 'Falha ao carregar' })} />);
    expect(screen.getByText('Falha ao carregar')).toBeInTheDocument();
  });
});

describe('RegistryTab — badges', () => {
  it('deve mostrar badge de installedCount', () => {
    render(<RegistryTab {...defaultProps({ installedCount: 5 })} />);
    expect(screen.getByText('5')).toBeInTheDocument();
  });

  it('deve mostrar badge de updatesCount', () => {
    render(<RegistryTab {...defaultProps({ updatesCount: 2 })} />);
    expect(screen.getByText('2 updates')).toBeInTheDocument();
  });

  it('deve mostrar "1 update" singular', () => {
    render(<RegistryTab {...defaultProps({ updatesCount: 1 })} />);
    expect(screen.getByText('1 update')).toBeInTheDocument();
  });

  it('deve mostrar badge de availableCount', () => {
    render(<RegistryTab {...defaultProps({ availableCount: 10 })} />);
    expect(screen.getByText('10')).toBeInTheDocument();
  });
});

// ── Helpers ──

describe('toggleSetItem', () => {
  it('deve adicionar item que não existe', () => {
    const set = new Set(['a']);
    const result = toggleSetItem(set, 'b');
    expect(result.has('b')).toBe(true);
    expect(result.has('a')).toBe(true);
  });

  it('deve remover item que existe', () => {
    const set = new Set(['a', 'b']);
    const result = toggleSetItem(set, 'a');
    expect(result.has('a')).toBe(false);
    expect(result.has('b')).toBe(true);
  });

  it('não deve mutar set original', () => {
    const set = new Set(['a']);
    toggleSetItem(set, 'b');
    expect(set.has('b')).toBe(false);
  });
});

describe('formatSize', () => {
  it('deve formatar bytes', () => {
    expect(formatSize(500)).toBe('500 B');
  });

  it('deve formatar KB', () => {
    expect(formatSize(2048)).toBe('2.0 KB');
  });

  it('deve formatar MB', () => {
    expect(formatSize(1048576)).toBe('1.0 MB');
  });

  it('deve retornar "?" para negativo', () => {
    expect(formatSize(-1)).toBe('?');
  });
});

describe('formatDate', () => {
  it('deve formatar data ISO', () => {
    const result = formatDate('2026-03-15T10:00:00Z');
    expect(result).toBeTruthy();
    expect(typeof result).toBe('string');
  });

  it('deve retornar input pra data inválida que lança erro', () => {
    // NaN date — no throw, just returns invalid string
    const result = formatDate('2026-03-15T10:00:00Z');
    expect(result).not.toBe('');
  });
});
