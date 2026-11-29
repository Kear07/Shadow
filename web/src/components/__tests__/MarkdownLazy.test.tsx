/**
 * Testes de renderização do MarkdownLazy — cobre os 3 wrappers + loading fallbacks.
 *
 * Estratégia: mock next/dynamic para retornar o componente diretamente (sync),
 * e mock MarkdownRenderer com stubs que expõem props via data-attributes.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import React from 'react';

// vi.hoisted() garante que as variáveis existem antes do hoisting dos vi.mock()
const {
  MockStatic,
  MockStreaming,
  MockLight,
  capturedLoadingFns,
} = vi.hoisted(() => {
  const capturedLoadingFns: Array<(props: { error: Error | null }) => React.ReactNode | null> = [];

  const MockStatic = vi.fn((props: any) =>
    React.createElement('div', {
      'data-testid': 'md-static',
      'data-content': props.content,
      'data-classname': props.className ?? '',
    }),
  );

  const MockStreaming = vi.fn((props: any) =>
    React.createElement('div', {
      'data-testid': 'md-streaming',
      'data-content': props.content,
      'data-classname': props.className ?? '',
      'data-is-animating': String(props.isAnimating),
    }),
  );

  const MockLight = vi.fn((props: any) =>
    React.createElement('div', {
      'data-testid': 'md-light',
      'data-content': props.content,
      'data-classname': props.className ?? '',
    }),
  );

  return { MockStatic, MockStreaming, MockLight, capturedLoadingFns };
});

// ── Mock do módulo MarkdownRenderer (será importado pelo loader do dynamic) ──
vi.mock('../MarkdownRenderer', () => ({
  MarkdownRenderer: MockStatic,
  MarkdownRendererStreaming: MockStreaming,
  MarkdownRendererLight: MockLight,
}));

// ── Mock next/dynamic ──
// Executa o loader para cobrir as arrow functions nas linhas 10, 25, 40.
// Também chama loading({ error }) e loading({ error: null }) para cobrir linhas 13-16, 28-31, 43-46.
vi.mock('next/dynamic', () => ({
  default: (loader: () => Promise<{ default: React.ComponentType<any> }>, opts?: any) => {
    if (opts?.loading) {
      capturedLoadingFns.push(opts.loading);
      // Chama o loading pra cobrir as branches (error e !error)
      opts.loading({ error: null });
      opts.loading({ error: new Error('coverage') });
    }

    // Executa o loader pra cobrir as arrow functions (linhas 10, 25, 40)
    // O loader retorna Promise, e o módulo mockado resolve sync via microtask.
    let Resolved: React.ComponentType<any> | null = null;
    void loader().then((mod: { default: React.ComponentType<any> }) => {
      Resolved = mod.default;
    });

    // Também usa toString() como fallback pra seleção imediata
    const loaderStr = loader.toString();
    let ImmediateComponent: React.ComponentType<any>;
    if (loaderStr.includes('MarkdownRendererStreaming')) {
      ImmediateComponent = MockStreaming;
    } else if (loaderStr.includes('MarkdownRendererLight')) {
      ImmediateComponent = MockLight;
    } else {
      ImmediateComponent = MockStatic;
    }

    const DynamicComponent = (props: any) => {
      const C = Resolved ?? ImmediateComponent;
      return React.createElement(C, props);
    };
    DynamicComponent.displayName = 'DynamicMock';
    return DynamicComponent;
  },
}));

// Import AFTER mocks
import { MarkdownLazy, MarkdownLazyStreaming, MarkdownLazyLight } from '../MarkdownLazy';

describe('MarkdownLazy — renderização', () => {
  afterEach(() => {
    cleanup();
  });

  // ── MarkdownLazy (static + Shiki) ──

  it('deve renderizar MarkdownLazy com content', () => {
    render(<MarkdownLazy content="# Hello" />);
    const el = screen.getByTestId('md-static');
    expect(el).toBeInTheDocument();
    expect(el.dataset.content).toBe('# Hello');
  });

  it('deve repassar className no MarkdownLazy', () => {
    render(<MarkdownLazy content="test" className="my-class" />);
    expect(screen.getByTestId('md-static').dataset.classname).toBe('my-class');
  });

  it('deve funcionar sem className no MarkdownLazy', () => {
    render(<MarkdownLazy content="test" />);
    expect(screen.getByTestId('md-static').dataset.classname).toBe('');
  });

  // ── MarkdownLazyStreaming (streaming + caret) ──

  it('deve renderizar MarkdownLazyStreaming com content', () => {
    render(<MarkdownLazyStreaming content="streaming text" />);
    const el = screen.getByTestId('md-streaming');
    expect(el).toBeInTheDocument();
    expect(el.dataset.content).toBe('streaming text');
  });

  it('deve repassar isAnimating no MarkdownLazyStreaming', () => {
    render(<MarkdownLazyStreaming content="test" isAnimating={false} />);
    expect(screen.getByTestId('md-streaming').dataset.isAnimating).toBe('false');
  });

  it('deve repassar isAnimating=undefined quando não passado', () => {
    render(<MarkdownLazyStreaming content="test" />);
    expect(screen.getByTestId('md-streaming').dataset.isAnimating).toBe('undefined');
  });

  it('deve repassar className no MarkdownLazyStreaming', () => {
    render(<MarkdownLazyStreaming content="test" className="stream-cls" />);
    expect(screen.getByTestId('md-streaming').dataset.classname).toBe('stream-cls');
  });

  // ── MarkdownLazyLight (static, sem Shiki) ──

  it('deve renderizar MarkdownLazyLight com content', () => {
    render(<MarkdownLazyLight content="light content" />);
    const el = screen.getByTestId('md-light');
    expect(el).toBeInTheDocument();
    expect(el.dataset.content).toBe('light content');
  });

  it('deve repassar className no MarkdownLazyLight', () => {
    render(<MarkdownLazyLight content="test" className="light-cls" />);
    expect(screen.getByTestId('md-light').dataset.classname).toBe('light-cls');
  });
});

describe('MarkdownLazy — loading fallbacks', () => {
  afterEach(() => {
    cleanup();
  });

  it('todos os 4 dynamic() devem registrar loading function', () => {
    expect(capturedLoadingFns.length).toBe(4);
  });

  it('loading sem erro deve retornar null', () => {
    const loadingFn = capturedLoadingFns[0];
    const result = loadingFn({ error: null });
    expect(result).toBeNull();
  });

  it('loading com erro deve mostrar mensagem de erro', () => {
    const loadingFn = capturedLoadingFns[0];
    render(<>{loadingFn({ error: new Error('fail') })}</>);
    expect(screen.getByText('Erro ao carregar renderizador')).toBeInTheDocument();
    expect(screen.getByText('Erro ao carregar renderizador')).toHaveClass('text-destructive', 'text-xs');
  });

  it('todos os loading functions devem retornar null sem erro', () => {
    for (const loadingFn of capturedLoadingFns) {
      expect(loadingFn({ error: null })).toBeNull();
    }
  });

  it('todos os loading functions devem mostrar erro quando error presente', () => {
    for (let i = 0; i < capturedLoadingFns.length; i++) {
      const loadingFn = capturedLoadingFns[i];
      const result = loadingFn({ error: new Error(`test-${i}`) });
      expect(result).not.toBeNull();
    }
  });
});
