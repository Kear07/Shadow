/**
 * Testes de renderização do ThinkingHidden — indicador minimal durante streaming.
 *
 * Dois modos:
 * 1. isThinking=true  → one-liner "Pensando..." com spinner
 * 2. isThinking=false → compact header "Pensou por Xs" com expand
 *
 * Cenários cobertos:
 * - Retorna null quando content vazio
 * - Streaming: "Pensando..." com spinner SVG
 * - Streaming: sem botão toggle (não expandível)
 * - Done: "Pensou por" com toggle e ChevronRight
 * - Done: ThinkingExpandableContent renderiza
 * - Toggle expande/colapsa
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

// Mock lucide-react
// Mock ThinkingTimer
vi.mock('../thinking/ThinkingTimer', () => ({
  ThinkingTimer: ({ isActive }: { isActive: boolean }) => (
    <span data-testid="thinking-timer" data-active={isActive}>timer</span>
  ),
}));

// Mock ThinkingExpandableContent
vi.mock('../thinking/ThinkingExpandableContent', () => ({
  ThinkingExpandableContent: ({ isExpanded }: { isExpanded: boolean }) => (
    <div data-testid="thinking-expandable" data-expanded={isExpanded} />
  ),
}));

// Mock useThinkingState
vi.mock('../thinking/useThinkingState', () => ({
  useThinkingState: () => ({
    finalDuration: 5400,
    copied: false,
    handleCopy: vi.fn(),
  }),
}));

import { ThinkingHidden } from '../thinking/ThinkingHidden';

describe('ThinkingHidden — renderização', () => {
  afterEach(() => {
    cleanup();
  });

  // ── Guard: null quando vazio ──

  it('deve retornar null quando content vazio', () => {
    const { container } = render(
      <ThinkingHidden content="" isThinking={false} isDone={true} />,
    );
    expect(container.firstChild).toBeNull();
  });

  // ── Streaming mode (isThinking=true) ──

  it('deve renderizar "Pensando..." durante streaming', () => {
    render(<ThinkingHidden content="thinking content" isThinking={true} isDone={false} />);
    expect(screen.getByText('Pensando...')).toBeInTheDocument();
  });

  it('deve ter spinner SVG durante streaming', () => {
    const { container } = render(
      <ThinkingHidden content="thinking content" isThinking={true} isDone={false} />,
    );
    const spinner = container.querySelector('.ds-spin');
    expect(spinner).toBeTruthy();
  });

  it('NÃO deve ter toggle button durante streaming', () => {
    const { container } = render(
      <ThinkingHidden content="thinking content" isThinking={true} isDone={false} />,
    );
    expect(container.querySelector('button')).toBeNull();
  });

  it('NÃO deve renderizar ThinkingExpandableContent durante streaming', () => {
    render(<ThinkingHidden content="thinking content" isThinking={true} isDone={false} />);
    expect(screen.queryByTestId('thinking-expandable')).not.toBeInTheDocument();
  });

  it('deve ter ThinkingTimer ativo durante streaming', () => {
    render(<ThinkingHidden content="thinking content" isThinking={true} isDone={false} />);
    expect(screen.getByTestId('thinking-timer')).toHaveAttribute('data-active', 'true');
  });

  // ── Done mode (isThinking=false) ──

  it('deve renderizar "Pensou por" quando done', () => {
    render(<ThinkingHidden content="done content" isThinking={false} isDone={true} />);
    expect(screen.getByText('Pensou por')).toBeInTheDocument();
  });

  it('deve renderizar ChevronRight quando done', () => {
    render(<ThinkingHidden content="done content" isThinking={false} isDone={true} />);
    expect(screen.getByTestId('icon-chevron-right')).toBeInTheDocument();
  });

  it('deve renderizar Brain quando done', () => {
    render(<ThinkingHidden content="done content" isThinking={false} isDone={true} />);
    expect(screen.getByTestId('icon-brain')).toBeInTheDocument();
  });

  it('deve renderizar ThinkingExpandableContent colapsado por padrão', () => {
    render(<ThinkingHidden content="done content" isThinking={false} isDone={true} />);
    const expandable = screen.getByTestId('thinking-expandable');
    expect(expandable).toHaveAttribute('data-expanded', 'false');
  });

  it('toggle deve expandir ThinkingExpandableContent ao clicar', () => {
    render(<ThinkingHidden content="done content" isThinking={false} isDone={true} />);
    const toggleBtn = screen.getByText('Pensou por').closest('button')!;
    fireEvent.click(toggleBtn);
    expect(screen.getByTestId('thinking-expandable')).toHaveAttribute('data-expanded', 'true');
  });

  it('toggle duplo deve colapsar novamente', () => {
    render(<ThinkingHidden content="done content" isThinking={false} isDone={true} />);
    const toggleBtn = screen.getByText('Pensou por').closest('button')!;
    fireEvent.click(toggleBtn); // expand
    fireEvent.click(toggleBtn); // collapse
    expect(screen.getByTestId('thinking-expandable')).toHaveAttribute('data-expanded', 'false');
  });

  it('deve ter ThinkingTimer inativo quando done', () => {
    render(<ThinkingHidden content="done content" isThinking={false} isDone={true} />);
    expect(screen.getByTestId('thinking-timer')).toHaveAttribute('data-active', 'false');
  });
});
