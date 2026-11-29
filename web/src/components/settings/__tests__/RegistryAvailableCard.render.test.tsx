/**
 * Testes de renderização do RegistryAvailableCard — card de item disponível no registry.
 *
 * Componente presentational puro.
 * Cenários cobertos:
 * - Renderiza title, description, version
 * - Badge de version com prefixo "v"
 * - Slot de badges, metadata, action
 * - Expand/collapse com chevron
 * - Progress slot
 * - Details section quando expandido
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

import { RegistryAvailableCard } from '../RegistryAvailableCard';

describe('RegistryAvailableCard — renderização', () => {
  afterEach(() => {
    cleanup();
  });

  it('deve renderizar title', () => {
    render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="My Plugin"
        action={<button>Install</button>}
      />,
    );
    expect(screen.getByText('My Plugin')).toBeInTheDocument();
  });

  it('deve renderizar description quando fornecida', () => {
    render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="My Plugin"
        description="A great plugin"
        action={<button>Install</button>}
      />,
    );
    expect(screen.getByText('A great plugin')).toBeInTheDocument();
  });

  it('deve renderizar version com prefixo "v"', () => {
    render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="Plugin"
        version="1.2.3"
        action={<button>Install</button>}
      />,
    );
    expect(screen.getByText('v1.2.3')).toBeInTheDocument();
  });

  it('NÃO deve renderizar version quando ausente', () => {
    render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="Plugin"
        action={<button>Install</button>}
      />,
    );
    expect(screen.queryByText(/^v/)).not.toBeInTheDocument();
  });

  it('deve renderizar slot de badges', () => {
    render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="Plugin"
        badges={<span data-testid="custom-badge">Installed</span>}
        action={<button>Install</button>}
      />,
    );
    expect(screen.getByTestId('custom-badge')).toBeInTheDocument();
  });

  it('deve renderizar slot de metadata', () => {
    render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="Plugin"
        metadata={<span data-testid="meta">By PicPay</span>}
        action={<button>Install</button>}
      />,
    );
    expect(screen.getByTestId('meta')).toBeInTheDocument();
  });

  it('deve renderizar slot de action', () => {
    render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="Plugin"
        action={<button>Install Me</button>}
      />,
    );
    expect(screen.getByText('Install Me')).toBeInTheDocument();
  });

  it('deve renderizar icon slot', () => {
    render(
      <RegistryAvailableCard
        icon={<span data-testid="icon">IC</span>}
        title="Plugin"
        action={<button>Install</button>}
      />,
    );
    expect(screen.getByTestId('icon')).toBeInTheDocument();
  });

  // ── Expand/Collapse ──

  it('NÃO deve renderizar chevron quando expandable=false', () => {
    render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="Plugin"
        action={<button>Install</button>}
        expandable={false}
      />,
    );
    expect(screen.queryByLabelText('Ver detalhes')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Recolher detalhes')).not.toBeInTheDocument();
  });

  it('deve renderizar chevron quando expandable=true', () => {
    render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="Plugin"
        action={<button>Install</button>}
        expandable
        expanded={false}
        onToggleExpand={vi.fn()}
      />,
    );
    expect(screen.getByLabelText('Ver detalhes')).toBeInTheDocument();
  });

  it('deve chamar onToggleExpand ao clicar no chevron', () => {
    const onToggle = vi.fn();
    render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="Plugin"
        action={<button>Install</button>}
        expandable
        expanded={false}
        onToggleExpand={onToggle}
      />,
    );
    fireEvent.click(screen.getByLabelText('Ver detalhes'));
    expect(onToggle).toHaveBeenCalled();
  });

  it('deve renderizar details quando expandable + expanded + details fornecido', () => {
    render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="Plugin"
        action={<button>Install</button>}
        expandable
        expanded
        onToggleExpand={vi.fn()}
        details={<div data-testid="details">Full description here</div>}
      />,
    );
    expect(screen.getByTestId('details')).toBeInTheDocument();
  });

  it('NÃO deve renderizar details quando expandable=true mas expanded=false', () => {
    render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="Plugin"
        action={<button>Install</button>}
        expandable
        expanded={false}
        onToggleExpand={vi.fn()}
        details={<div data-testid="details">Full description here</div>}
      />,
    );
    expect(screen.queryByTestId('details')).not.toBeInTheDocument();
  });

  it('deve mostrar aria-label "Recolher detalhes" quando expanded', () => {
    render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="Plugin"
        action={<button>Install</button>}
        expandable
        expanded
        onToggleExpand={vi.fn()}
      />,
    );
    expect(screen.getByLabelText('Recolher detalhes')).toBeInTheDocument();
  });

  // ── Progress ──

  it('deve renderizar progress slot quando fornecido', () => {
    render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="Plugin"
        action={<button>Install</button>}
        progress={<div data-testid="progress-bar">50%</div>}
      />,
    );
    expect(screen.getByTestId('progress-bar')).toBeInTheDocument();
  });

  it('NÃO deve renderizar progress slot quando ausente', () => {
    render(
      <RegistryAvailableCard
        icon={<span>I</span>}
        title="Plugin"
        action={<button>Install</button>}
      />,
    );
    expect(screen.queryByTestId('progress-bar')).not.toBeInTheDocument();
  });
});
