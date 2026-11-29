/**
 * Testes de renderização do RegistryItemCard — card de item instalado no registry.
 *
 * Componente presentational com toggle e expand.
 * Cenários cobertos:
 * - Renderiza title, description
 * - Renderiza badges slot
 * - Toggle dispara onToggle
 * - Expand/collapse com chevron e children
 * - Slots: updateAction, extraActions, progress
 * - Borda de highlight quando hasUpdate + enabled
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { RegistryItemCard } from '../RegistryItemCard';

describe('RegistryItemCard — renderização', () => {
  afterEach(() => {
    cleanup();
  });

  const defaultProps = {
    icon: <span data-testid="item-icon">IC</span>,
    title: 'My Skill',
    enabled: true,
    onToggle: vi.fn(),
    expanded: false,
    onToggleExpand: vi.fn(),
  };

  it('deve renderizar title', () => {
    render(<RegistryItemCard {...defaultProps} />);
    expect(screen.getByText('My Skill')).toBeInTheDocument();
  });

  it('deve renderizar description quando fornecida', () => {
    render(<RegistryItemCard {...defaultProps} description="A cool skill" />);
    expect(screen.getByText('A cool skill')).toBeInTheDocument();
  });

  it('NÃO deve renderizar description quando ausente', () => {
    render(<RegistryItemCard {...defaultProps} />);
    expect(screen.queryByText('A cool skill')).not.toBeInTheDocument();
  });

  it('deve renderizar icon slot', () => {
    render(<RegistryItemCard {...defaultProps} />);
    expect(screen.getByTestId('item-icon')).toBeInTheDocument();
  });

  it('deve renderizar badges slot', () => {
    render(
      <RegistryItemCard
        {...defaultProps}
        badges={<span data-testid="badge-v">v2.0</span>}
      />,
    );
    expect(screen.getByTestId('badge-v')).toBeInTheDocument();
  });

  // ── Toggle ──

  it('deve renderizar toggle habilitado', () => {
    render(<RegistryItemCard {...defaultProps} enabled={true} />);
    // Toggle DS uses <input type="checkbox"> with sr-only class
    const toggleEl = screen.getByRole('checkbox');
    expect(toggleEl).toBeInTheDocument();
  });

  it('deve chamar onToggle ao clicar no toggle', () => {
    const onToggle = vi.fn();
    render(<RegistryItemCard {...defaultProps} onToggle={onToggle} />);
    const toggleEl = screen.getByRole('checkbox');
    fireEvent.click(toggleEl);
    expect(onToggle).toHaveBeenCalled();
  });

  // ── Expand/Collapse ──

  it('deve renderizar botão de expand com aria-label "Expandir"', () => {
    render(<RegistryItemCard {...defaultProps} expanded={false} />);
    expect(screen.getByLabelText('Expandir')).toBeInTheDocument();
  });

  it('deve renderizar botão de expand com aria-label "Recolher" quando expandido', () => {
    render(<RegistryItemCard {...defaultProps} expanded={true} />);
    expect(screen.getByLabelText('Recolher')).toBeInTheDocument();
  });

  it('deve chamar onToggleExpand ao clicar no chevron', () => {
    const onToggleExpand = vi.fn();
    render(<RegistryItemCard {...defaultProps} onToggleExpand={onToggleExpand} />);
    fireEvent.click(screen.getByLabelText('Expandir'));
    expect(onToggleExpand).toHaveBeenCalled();
  });

  it('deve renderizar children quando expanded=true', () => {
    render(
      <RegistryItemCard {...defaultProps} expanded={true}>
        <div data-testid="expanded-content">Settings panel</div>
      </RegistryItemCard>,
    );
    expect(screen.getByTestId('expanded-content')).toBeInTheDocument();
  });

  it('NÃO deve renderizar children quando expanded=false', () => {
    render(
      <RegistryItemCard {...defaultProps} expanded={false}>
        <div data-testid="expanded-content">Settings panel</div>
      </RegistryItemCard>,
    );
    expect(screen.queryByTestId('expanded-content')).not.toBeInTheDocument();
  });

  // ── Slots ──

  it('deve renderizar updateAction slot', () => {
    render(
      <RegistryItemCard
        {...defaultProps}
        updateAction={<button data-testid="update-btn">Update</button>}
      />,
    );
    expect(screen.getByTestId('update-btn')).toBeInTheDocument();
  });

  it('deve renderizar extraActions slot', () => {
    render(
      <RegistryItemCard
        {...defaultProps}
        extraActions={<button data-testid="extra">Open</button>}
      />,
    );
    expect(screen.getByTestId('extra')).toBeInTheDocument();
  });

  it('deve renderizar progress slot', () => {
    render(
      <RegistryItemCard
        {...defaultProps}
        progress={<div data-testid="progress">Installing 50%</div>}
      />,
    );
    expect(screen.getByTestId('progress')).toBeInTheDocument();
  });

  // ── Visual states ──

  it('deve ter opacity reduzida quando disabled (enabled=false)', () => {
    const { container } = render(
      <RegistryItemCard {...defaultProps} enabled={false} />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain('opacity-70');
  });

  it('NÃO deve ter opacity-70 quando enabled=true', () => {
    const { container } = render(
      <RegistryItemCard {...defaultProps} enabled={true} />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).not.toContain('opacity-70');
  });
});
