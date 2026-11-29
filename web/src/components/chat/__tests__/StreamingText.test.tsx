/**
 * Testes do StreamingText — wrapper fino sobre MarkdownLazyStreaming.
 *
 * Mocka o MarkdownLazy pra isolar o componente e verificar
 * que as props são delegadas corretamente.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

// Mock do MarkdownLazy — retorna stub que expõe props como data-attributes
vi.mock('@/components/MarkdownLazy', () => ({
  MarkdownLazyStreaming: (props: { content: string; className?: string; isAnimating?: boolean }) => (
    <div
      data-testid="markdown-streaming"
      data-content={props.content}
      data-classname={props.className ?? ''}
      data-is-animating={String(props.isAnimating)}
    />
  ),
}));

import { StreamingText } from '../StreamingText';

describe('StreamingText', () => {
  afterEach(() => {
    cleanup();
  });

  it('deve renderizar MarkdownLazyStreaming com content correto', () => {
    render(<StreamingText content="Hello **world**" />);
    const el = screen.getByTestId('markdown-streaming');
    expect(el).toBeInTheDocument();
    expect(el.dataset.content).toBe('Hello **world**');
  });

  it('deve passar isAnimating=true por padrão', () => {
    render(<StreamingText content="test" />);
    const el = screen.getByTestId('markdown-streaming');
    expect(el.dataset.isAnimating).toBe('true');
  });

  it('deve passar isAnimating=false quando explícito', () => {
    render(<StreamingText content="test" isAnimating={false} />);
    const el = screen.getByTestId('markdown-streaming');
    expect(el.dataset.isAnimating).toBe('false');
  });

  it('deve repassar className pro componente interno', () => {
    render(<StreamingText content="test" className="custom-class" />);
    const el = screen.getByTestId('markdown-streaming');
    expect(el.dataset.classname).toBe('custom-class');
  });

  it('deve funcionar sem className (opcional)', () => {
    render(<StreamingText content="test" />);
    const el = screen.getByTestId('markdown-streaming');
    expect(el.dataset.classname).toBe('');
  });

  // ── Testes de throttle por tamanho (exercitam getThrottleMs) ──

  it('deve renderizar conteúdo médio (5-10KB) sem erro', () => {
    const content = 'x'.repeat(7000);
    render(<StreamingText content={content} />);
    const el = screen.getByTestId('markdown-streaming');
    expect(el.dataset.content).toBe(content);
  });

  it('deve renderizar conteúdo longo (10-20KB) sem erro', () => {
    const content = 'y'.repeat(15000);
    render(<StreamingText content={content} />);
    const el = screen.getByTestId('markdown-streaming');
    expect(el.dataset.content).toBe(content);
  });

  it('deve renderizar conteúdo muito longo (>20KB) sem erro', () => {
    const content = 'z'.repeat(25000);
    render(<StreamingText content={content} />);
    const el = screen.getByTestId('markdown-streaming');
    expect(el.dataset.content).toBe(content);
  });

  it('deve renderizar conteúdo final imediatamente quando isAnimating=false', () => {
    const content = 'w'.repeat(15000);
    render(<StreamingText content={content} isAnimating={false} />);
    const el = screen.getByTestId('markdown-streaming');
    expect(el.dataset.content).toBe(content);
    expect(el.dataset.isAnimating).toBe('false');
  });
});
