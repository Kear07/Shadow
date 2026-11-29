/**
 * Testes de renderização do ThinkingExpandableContent.
 *
 * Componente compartilhado entre ThinkingVisible e ThinkingHidden.
 * Renderiza grid animado + markdown.
 *
 * Cenários cobertos:
 * - Grid com rows [1fr] quando expandido
 * - Grid com rows [0fr] quando colapsado
 * - MarkdownRendererLight renderiza conteúdo com text-xs
 * - escapeBareAtMentions: bare @mentions escapados, typed @mentions preservados
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

// Mock MarkdownLazy (MarkdownLazyLight) — renderiza texto puro
vi.mock('@/components/MarkdownLazy', () => ({
  MarkdownLazyLight: ({ content }: { content: string }) => (
    <div data-testid="markdown-light">{content}</div>
  ),
}));

import { ThinkingExpandableContent } from '../thinking/ThinkingExpandableContent';

const baseProps = {
  content: '## Pensamento\nAnalisando o código...',
  isExpanded: false,
};

describe('ThinkingExpandableContent — renderização', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  // ── Grid template rows ──

  it('deve ter grid-rows-[0fr] quando colapsado', () => {
    const { container } = render(<ThinkingExpandableContent {...baseProps} />);
    const grid = container.firstElementChild;
    expect(grid?.className).toContain('grid-rows-[0fr]');
    expect(grid?.className).not.toContain('grid-rows-[1fr]');
  });

  it('deve ter grid-rows-[1fr] quando expandido', () => {
    const { container } = render(
      <ThinkingExpandableContent {...baseProps} isExpanded={true} />,
    );
    const grid = container.firstElementChild;
    expect(grid?.className).toContain('grid-rows-[1fr]');
    expect(grid?.className).not.toContain('grid-rows-[0fr]');
  });

  // ── Markdown content ──

  it('deve renderizar conteúdo via MarkdownRendererLight', () => {
    render(<ThinkingExpandableContent {...baseProps} />);
    expect(screen.getByTestId('markdown-light')).toHaveTextContent('Analisando o código');
  });

  // ── Estilos estruturais ──

  it('deve ter overflow-hidden no container filho (impede conteúdo vazar)', () => {
    const { container } = render(<ThinkingExpandableContent {...baseProps} />);
    const overflow = container.querySelector('.overflow-hidden');
    expect(overflow).toBeTruthy();
  });

  it('deve ter max-h-[300px] no container de conteúdo (limita altura)', () => {
    const { container } = render(<ThinkingExpandableContent {...baseProps} />);
    const maxH = container.querySelector('.max-h-\\[300px\\]');
    expect(maxH).toBeTruthy();
  });

  it('deve ter border-l como accent border', () => {
    const { container } = render(<ThinkingExpandableContent {...baseProps} />);
    const border = container.querySelector('.border-l');
    expect(border).toBeTruthy();
  });

  // ── escapeBareAtMentions ──

  it('deve escapar bare @mentions com zero-width space', () => {
    render(
      <ThinkingExpandableContent
        {...baseProps}
        content="Consultando @Pixel Perfect sobre o design"
      />,
    );
    const md = screen.getByTestId('markdown-light');
    expect(md.textContent).toContain('\u200B@Pixel Perfect');
    expect(md.textContent).not.toContain('Consultando @Pixel');
  });

  it('deve preservar typed @mentions (@agent:, @skill:, etc.)', () => {
    render(
      <ThinkingExpandableContent
        {...baseProps}
        content="Usando @agent:TestAgent e @skill:refactoring para ajudar"
      />,
    );
    const md = screen.getByTestId('markdown-light');
    expect(md.textContent).toContain('@agent:TestAgent');
    expect(md.textContent).toContain('@skill:refactoring');
    // Nenhum zero-width space antes dos typed mentions
    expect(md.textContent).not.toContain('\u200B@agent:');
    expect(md.textContent).not.toContain('\u200B@skill:');
  });

  it('deve escapar bare @mentions mas preservar typed em conteúdo misto', () => {
    render(
      <ThinkingExpandableContent
        {...baseProps}
        content="Pedi pro @João revisar com @agent:Reviewer e @Maria aprovar via @tool:lint"
      />,
    );
    const md = screen.getByTestId('markdown-light');
    // Bare mentions escapados
    expect(md.textContent).toContain('\u200B@João');
    expect(md.textContent).toContain('\u200B@Maria');
    // Typed mentions intactos
    expect(md.textContent).toContain('@agent:Reviewer');
    expect(md.textContent).toContain('@tool:lint');
  });

  it('deve preservar todos os typed mention prefixes (@mcp:, @file:, @folder:)', () => {
    render(
      <ThinkingExpandableContent
        {...baseProps}
        content="@mcp:server @file:index.ts @folder:src @agent:Bot @skill:debug @tool:grep"
      />,
    );
    const md = screen.getByTestId('markdown-light');
    for (const prefix of ['@mcp:', '@file:', '@folder:', '@agent:', '@skill:', '@tool:']) {
      expect(md.textContent).toContain(prefix);
      expect(md.textContent).not.toContain(`\u200B${prefix}`);
    }
  });
});
