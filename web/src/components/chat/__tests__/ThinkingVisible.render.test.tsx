/**
 * Testes de renderização do ThinkingVisible — exibe thinking ao vivo durante streaming.
 *
 * Dois modos:
 * 1. isThinking=true  → streaming mode (header "Pensando", conteúdo ao vivo, sem toggle)
 * 2. isThinking=false → collapsed mode (header "Pensou por Xs", toggle pra expandir)
 *
 * Cenários cobertos:
 * - Retorna null quando content vazio
 * - Streaming: header "Pensando" com ícone Brain pulsante
 * - Streaming: renderiza conteúdo via MarkdownRendererLight
 * - Streaming: typing cursor presente
 * - Streaming: sentinel div pra IntersectionObserver
 * - Done: header "Pensou por" com botão toggle
 * - Done: ThinkingExpandableContent renderiza
 * - Done: ChevronRight rotaciona quando expandido
 * - Throttle: content updates batched during streaming
 * - Throttle: final content renders immediately when isThinking becomes false
 * - Throttle: timer cleanup on unmount
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';

// Mock lucide-react
// Mock MarkdownLazy
vi.mock('@/components/MarkdownLazy', () => ({
  MarkdownLazyLight: ({ content }: { content: string }) => (
    <div data-testid="markdown-light">{content}</div>
  ),
  MarkdownLazyLightStreaming: ({ content, isAnimating }: { content: string; isAnimating?: boolean }) => (
    <div data-testid="markdown-light-streaming" data-animating={isAnimating}>{content}</div>
  ),
}));

// Mock ThinkingTimer
vi.mock('../thinking/ThinkingTimer', () => ({
  ThinkingTimer: ({ isActive, finalDurationMs }: { isActive: boolean; finalDurationMs?: number }) => (
    <span data-testid="thinking-timer" data-active={isActive}>
      {finalDurationMs ? `${(finalDurationMs / 1000).toFixed(1)}s` : 'ticking...'}
    </span>
  ),
}));

// Mock ThinkingExpandableContent
vi.mock('../thinking/ThinkingExpandableContent', () => ({
  ThinkingExpandableContent: ({ isExpanded, content }: { isExpanded: boolean; content: string }) => (
    <div data-testid="thinking-expandable" data-expanded={isExpanded}>{content}</div>
  ),
}));

// Mock useThinkingState — retorna defaults controlados
vi.mock('../thinking/useThinkingState', () => ({
  useThinkingState: () => ({
    finalDuration: 3200,
    copied: false,
    handleCopy: vi.fn(),
  }),
}));

import { ThinkingVisible } from '../thinking/ThinkingVisible';

describe('ThinkingVisible — renderização', () => {
  afterEach(() => {
    cleanup();
  });

  // ── Guard: null quando vazio ──

  it('deve retornar null quando content vazio', () => {
    const { container } = render(
      <ThinkingVisible content="" isThinking={false} isDone={true} />,
    );
    expect(container.firstChild).toBeNull();
  });

  // ── Streaming mode (isThinking=true) ──

  it('deve renderizar header "Pensando" durante streaming', () => {
    render(<ThinkingVisible content="analisando..." isThinking={true} isDone={false} />);
    expect(screen.getByText('Pensando')).toBeInTheDocument();
  });

  it('deve renderizar ícone Brain estático (sem animate-pulse) durante streaming', () => {
    render(<ThinkingVisible content="analisando..." isThinking={true} isDone={false} />);
    const brain = screen.getByTestId('icon-brain');
    expect(brain.className).not.toContain('animate-pulse');
  });

  it('deve renderizar conteúdo via MarkdownRendererLightStreaming durante streaming', () => {
    render(<ThinkingVisible content="## análise profunda" isThinking={true} isDone={false} />);
    const el = screen.getByTestId('markdown-light-streaming');
    expect(el).toHaveTextContent('análise profunda');
    expect(el).toHaveAttribute('data-animating', 'true');
  });

  it('deve ter typing cursor estático durante streaming', () => {
    const { container } = render(
      <ThinkingVisible content="pensando..." isThinking={true} isDone={false} />,
    );
    const cursor = container.querySelector('.bg-purple\\/40');
    expect(cursor).toBeTruthy();
  });

  it('deve ter sentinel div pra IntersectionObserver durante streaming', () => {
    const { container } = render(
      <ThinkingVisible content="pensando..." isThinking={true} isDone={false} />,
    );
    const sentinel = container.querySelector('.h-px');
    expect(sentinel).toBeTruthy();
  });

  it('deve ter dots estáticos durante streaming', () => {
    const { container } = render(
      <ThinkingVisible content="pensando..." isThinking={true} isDone={false} />,
    );
    const dots = container.querySelectorAll('.rounded-full.bg-purple\\/70, .rounded-full.bg-purple\\/50, .rounded-full.bg-purple\\/30');
    expect(dots.length).toBe(3);
  });

  it('deve ter ThinkingTimer ativo durante streaming', () => {
    render(<ThinkingVisible content="pensando..." isThinking={true} isDone={false} />);
    const timer = screen.getByTestId('thinking-timer');
    expect(timer).toHaveAttribute('data-active', 'true');
  });

  it('deve ter classe thinking-visible-streaming no container', () => {
    const { container } = render(
      <ThinkingVisible content="pensando..." isThinking={true} isDone={false} />,
    );
    expect(container.querySelector('.thinking-visible-streaming')).toBeTruthy();
  });

  // ── Done mode (isThinking=false) ──

  it('deve renderizar header "Pensou por" quando done', () => {
    render(<ThinkingVisible content="pronto" isThinking={false} isDone={true} />);
    expect(screen.getByText('Pensou por')).toBeInTheDocument();
  });

  it('deve renderizar ThinkingExpandableContent quando done', () => {
    render(<ThinkingVisible content="pronto" isThinking={false} isDone={true} />);
    expect(screen.getByTestId('thinking-expandable')).toBeInTheDocument();
  });

  it('deve renderizar ChevronRight no toggle quando done', () => {
    render(<ThinkingVisible content="pronto" isThinking={false} isDone={true} />);
    expect(screen.getByTestId('icon-chevron-right')).toBeInTheDocument();
  });

  it('deve renderizar Brain no toggle quando done', () => {
    render(<ThinkingVisible content="pronto" isThinking={false} isDone={true} />);
    expect(screen.getByTestId('icon-brain')).toBeInTheDocument();
  });

  it('ThinkingExpandableContent deve iniciar expandido quando isDone=true (thinkingMode=visible)', () => {
    render(<ThinkingVisible content="pronto" isThinking={false} isDone={true} />);
    const expandable = screen.getByTestId('thinking-expandable');
    expect(expandable).toHaveAttribute('data-expanded', 'true');
  });

  it('toggle deve colapsar ThinkingExpandableContent ao clicar', () => {
    render(<ThinkingVisible content="pronto" isThinking={false} isDone={true} />);
    const toggleBtn = screen.getByText('Pensou por').closest('button')!;
    fireEvent.click(toggleBtn);
    const expandable = screen.getByTestId('thinking-expandable');
    expect(expandable).toHaveAttribute('data-expanded', 'false');
  });

  it('deve ter ThinkingTimer inativo quando done', () => {
    render(<ThinkingVisible content="pronto" isThinking={false} isDone={true} />);
    const timer = screen.getByTestId('thinking-timer');
    expect(timer).toHaveAttribute('data-active', 'false');
  });

  // ── Throttle: batching de content updates durante streaming ──

  describe('Throttle de conteúdo durante streaming', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      // Stub performance.now so getThrottleMs elapsed calculation works predictably.
      // Start at 0 and advance with the fake clock.
      vi.spyOn(performance, 'now').mockReturnValue(0);
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      cleanup();
    });

    it('deve agrupar atualizações de conteúdo durante streaming (throttle)', () => {
      // Render inicial com conteúdo pequeno (<2KB → throttle = 60ms)
      const { rerender } = render(
        <ThinkingVisible content="token1" isThinking={true} isDone={false} />,
      );

      // O render inicial passa direto (elapsed >= ms na primeira vez)
      const md = screen.getByTestId('markdown-light-streaming');
      expect(md).toHaveTextContent('token1');

      // Simula que pouco tempo passou (dentro do throttle window)
      vi.mocked(performance.now).mockReturnValue(10);

      // Atualização rápida — deve ser throttled (não aparece imediatamente)
      rerender(<ThinkingVisible content="token1 token2" isThinking={true} isDone={false} />);
      expect(md).toHaveTextContent('token1');

      // Mais uma atualização rápida — timer já existe, content é armazenado na ref
      vi.mocked(performance.now).mockReturnValue(20);
      rerender(<ThinkingVisible content="token1 token2 token3" isThinking={true} isDone={false} />);
      expect(md).toHaveTextContent('token1');

      // Avança o timer — a versão mais recente (token3) deve aparecer
      vi.mocked(performance.now).mockReturnValue(70);
      act(() => { vi.advanceTimersByTime(60); });
      expect(md).toHaveTextContent('token1 token2 token3');
    });

    it('deve renderizar conteúdo final imediatamente quando isThinking passa a false', () => {
      // Render com streaming ativo
      const { rerender } = render(
        <ThinkingVisible content="parcial" isThinking={true} isDone={false} />,
      );

      const md = screen.getByTestId('markdown-light-streaming');
      expect(md).toHaveTextContent('parcial');

      // Simula update rápido que ficaria pendente no throttle
      vi.mocked(performance.now).mockReturnValue(10);
      rerender(<ThinkingVisible content="parcial mais dados" isThinking={true} isDone={false} />);
      expect(md).toHaveTextContent('parcial'); // throttled

      // Streaming termina — isThinking=false, conteúdo final deve aparecer imediatamente
      // (sem esperar o timer)
      rerender(<ThinkingVisible content="conteúdo final completo" isThinking={false} isDone={true} />);

      // Agora está no done mode, usa ThinkingExpandableContent
      const expandable = screen.getByTestId('thinking-expandable');
      expect(expandable).toHaveTextContent('conteúdo final completo');
    });

    it('deve limpar timer pendente ao desmontar o componente', () => {
      const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');

      const { rerender, unmount } = render(
        <ThinkingVisible content="inicio" isThinking={true} isDone={false} />,
      );

      // Cria um timer pendente: update rápido dentro do throttle window
      vi.mocked(performance.now).mockReturnValue(10);
      rerender(<ThinkingVisible content="inicio mais dados" isThinking={true} isDone={false} />);

      // Desmonta — deve chamar clearTimeout pra limpar o timer pendente
      const callsBefore = clearTimeoutSpy.mock.calls.length;
      unmount();
      const callsAfter = clearTimeoutSpy.mock.calls.length;

      // Pelo menos uma chamada a clearTimeout deve ter ocorrido no cleanup
      expect(callsAfter).toBeGreaterThan(callsBefore);

      clearTimeoutSpy.mockRestore();
    });
  });
});
