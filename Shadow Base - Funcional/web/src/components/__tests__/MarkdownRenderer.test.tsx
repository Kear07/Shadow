/**
 * Testes do MarkdownRenderer — 3 variantes de renderer Streamdown.
 *
 * MarkdownRenderer.tsx exporta:
 * - MarkdownRenderer       → mode="static" + plugins de código (Shiki)
 * - MarkdownRendererStreaming → mode="streaming" + caret + parseIncompleteMarkdown
 * - MarkdownRendererLight  → mode="static" sem plugins de código
 *
 * Streamdown e @streamdown/code são mockados para isolar a lógica de
 * props passthrough, className composition e custom components.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

// ── Mocks ──

vi.mock('streamdown', () => ({
  Streamdown: ({ children, mode, className, components, isAnimating, animated, caret, parseIncompleteMarkdown, plugins, controls, linkSafety, shikiTheme }: any) => (
    <div
      data-testid="streamdown"
      data-mode={mode}
      data-class={className}
      data-animating={String(isAnimating ?? false)}
      data-has-animated={String(!!animated)}
      data-animated-animation={animated?.animation ?? ''}
      data-animated-duration={String(animated?.duration ?? '')}
      data-caret={caret ?? 'none'}
      data-parse-incomplete={String(!!parseIncompleteMarkdown)}
      data-has-plugins={String(!!plugins)}
      data-has-code-plugin={String(!!plugins?.code)}
      data-has-math-plugin={String(!!plugins?.math)}
      data-has-mermaid-plugin={String(!!plugins?.mermaid)}
      data-has-controls={String(!!controls)}
      data-has-link-safety={String(!!linkSafety)}
      data-has-shiki-theme={String(!!shikiTheme)}
      data-has-components={String(!!components)}
    >
      {children}
      {/* Expõe componentes customizados para testes */}
      {components?.a && (
        <div data-testid="custom-components">
          <div data-testid="link-incomplete">
            {components.a({ href: 'streamdown:incomplete-link', children: 'loading link' })}
          </div>
          <div data-testid="link-complete">
            {components.a({ href: 'https://example.com', children: 'Example' })}
          </div>
          <div data-testid="heading-h1">
            {components.h1({ children: 'Heading 1', node: {}, className: 'ignored' })}
          </div>
          <div data-testid="heading-h4">
            {components.h4({ children: 'Heading 4', node: {}, className: 'ignored' })}
          </div>
          <div data-testid="heading-h5">
            {components.h5({ children: 'Heading 5', node: {}, className: 'ignored' })}
          </div>
          <div data-testid="heading-h6">
            {components.h6({ children: 'Heading 6', node: {}, className: 'ignored' })}
          </div>
          <div data-testid="comp-p">
            {components.p({ children: 'paragraph text', node: {}, className: '' })}
          </div>
          <div data-testid="comp-ul">
            {components.ul({ children: 'list items', node: {}, className: '' })}
          </div>
          <div data-testid="comp-ol">
            {components.ol({ children: 'ordered items', node: {}, className: '' })}
          </div>
          <div data-testid="comp-li">
            {components.li({ children: 'item', node: {}, className: '' })}
          </div>
          <div data-testid="comp-inlinecode">
            {components.inlineCode({ children: 'code()', node: {}, className: '' })}
          </div>
          <div data-testid="comp-blockquote">
            {components.blockquote({ children: 'quoted text', node: {}, className: '' })}
          </div>
          <div data-testid="comp-hr">
            {components.hr({ node: {} })}
          </div>
          <div data-testid="comp-img">
            {components.img({ src: '/test.png', alt: 'test image', node: {}, className: '' })}
          </div>
        </div>
      )}
    </div>
  ),
}));

vi.mock('@streamdown/code', () => ({
  code: { name: 'code-plugin' },
}));

vi.mock('@streamdown/math', () => ({
  math: { name: 'math-plugin' },
}));

vi.mock('@streamdown/mermaid', () => ({
  mermaid: { name: 'mermaid-plugin' },
}));

vi.mock('katex/dist/katex.min.css', () => ({}));

afterEach(() => {
  cleanup();
});

// ── Import após mocks ──

import {
  MarkdownRenderer,
  MarkdownRendererStreaming,
  MarkdownRendererLight,
  MarkdownRendererLightStreaming,
} from '../MarkdownRenderer';

// ── Helpers ──

function getStreamdown() {
  return screen.getByTestId('streamdown');
}

// ── MarkdownRenderer (static) ──

describe('MarkdownRenderer', () => {
  it('renderiza Streamdown com mode="static"', () => {
    render(<MarkdownRenderer content="hello" />);
    expect(getStreamdown()).toHaveAttribute('data-mode', 'static');
  });

  it('passa content como children do Streamdown', () => {
    render(<MarkdownRenderer content="**bold text**" />);
    expect(getStreamdown()).toHaveTextContent('**bold text**');
  });

  it('aplica CHAT_ROOT_CLASS como className padrão', () => {
    render(<MarkdownRenderer content="hi" />);
    expect(getStreamdown().getAttribute('data-class')).toBe('space-y-1.5');
  });

  it('compõe className customizado com CHAT_ROOT_CLASS', () => {
    render(<MarkdownRenderer content="hi" className="extra-class" />);
    expect(getStreamdown().getAttribute('data-class')).toBe('space-y-1.5 extra-class');
  });

  it('inclui todos os plugins (code, math, mermaid)', () => {
    render(<MarkdownRenderer content="hi" />);
    expect(getStreamdown()).toHaveAttribute('data-has-code-plugin', 'true');
    expect(getStreamdown()).toHaveAttribute('data-has-math-plugin', 'true');
    expect(getStreamdown()).toHaveAttribute('data-has-mermaid-plugin', 'true');
  });

  it('não tem caret nem parseIncompleteMarkdown', () => {
    render(<MarkdownRenderer content="hi" />);
    expect(getStreamdown()).toHaveAttribute('data-caret', 'none');
    expect(getStreamdown()).toHaveAttribute('data-parse-incomplete', 'false');
  });

  it('passa controls e linkSafety', () => {
    render(<MarkdownRenderer content="hi" />);
    expect(getStreamdown()).toHaveAttribute('data-has-controls', 'true');
    expect(getStreamdown()).toHaveAttribute('data-has-link-safety', 'true');
  });

  it('passa shikiTheme', () => {
    render(<MarkdownRenderer content="hi" />);
    expect(getStreamdown()).toHaveAttribute('data-has-shiki-theme', 'true');
  });
});

// ── MarkdownRendererStreaming ──

describe('MarkdownRendererStreaming', () => {
  it('renderiza Streamdown com mode="streaming"', () => {
    render(<MarkdownRendererStreaming content="streaming..." />);
    expect(getStreamdown()).toHaveAttribute('data-mode', 'streaming');
  });

  it('usa caret="circle"', () => {
    render(<MarkdownRendererStreaming content="streaming..." />);
    expect(getStreamdown()).toHaveAttribute('data-caret', 'circle');
  });

  it('isAnimating=true por padrão', () => {
    render(<MarkdownRendererStreaming content="streaming..." />);
    expect(getStreamdown()).toHaveAttribute('data-animating', 'true');
  });

  it('isAnimating=false passado corretamente', () => {
    render(<MarkdownRendererStreaming content="done" isAnimating={false} />);
    expect(getStreamdown()).toHaveAttribute('data-animating', 'false');
  });

  it('parseIncompleteMarkdown=true', () => {
    render(<MarkdownRendererStreaming content="partial **bold" />);
    expect(getStreamdown()).toHaveAttribute('data-parse-incomplete', 'true');
  });

  it('passa content como children do Streamdown', () => {
    render(<MarkdownRendererStreaming content="stream content" />);
    expect(getStreamdown()).toHaveTextContent('stream content');
  });

  it('aplica CHAT_ROOT_CLASS como className padrão', () => {
    render(<MarkdownRendererStreaming content="hi" />);
    expect(getStreamdown().getAttribute('data-class')).toBe('space-y-1.5');
  });

  it('compõe className customizado com CHAT_ROOT_CLASS', () => {
    render(<MarkdownRendererStreaming content="hi" className="stream-extra" />);
    expect(getStreamdown().getAttribute('data-class')).toBe('space-y-1.5 stream-extra');
  });

  it('inclui todos os plugins (code, math, mermaid)', () => {
    render(<MarkdownRendererStreaming content="hi" />);
    expect(getStreamdown()).toHaveAttribute('data-has-code-plugin', 'true');
    expect(getStreamdown()).toHaveAttribute('data-has-math-plugin', 'true');
    expect(getStreamdown()).toHaveAttribute('data-has-mermaid-plugin', 'true');
  });
});

// ── MarkdownRendererLight ──

describe('MarkdownRendererLight', () => {
  it('renderiza Streamdown com mode="static"', () => {
    render(<MarkdownRendererLight content="light" />);
    expect(getStreamdown()).toHaveAttribute('data-mode', 'static');
  });

  it('inclui math mas NÃO Shiki/mermaid (light)', () => {
    render(<MarkdownRendererLight content="light" />);
    expect(getStreamdown()).toHaveAttribute('data-has-plugins', 'true');
    expect(getStreamdown()).toHaveAttribute('data-has-code-plugin', 'false');
    expect(getStreamdown()).toHaveAttribute('data-has-mermaid-plugin', 'false');
    expect(getStreamdown()).toHaveAttribute('data-has-math-plugin', 'true');
  });

  it('aplica CHAT_ROOT_CLASS como className padrão', () => {
    render(<MarkdownRendererLight content="light" />);
    expect(getStreamdown().getAttribute('data-class')).toBe('space-y-1.5');
  });

  it('compõe className customizado com CHAT_ROOT_CLASS', () => {
    render(<MarkdownRendererLight content="light" className="light-extra" />);
    expect(getStreamdown().getAttribute('data-class')).toBe('space-y-1.5 light-extra');
  });

  it('não tem caret nem parseIncompleteMarkdown', () => {
    render(<MarkdownRendererLight content="light" />);
    expect(getStreamdown()).toHaveAttribute('data-caret', 'none');
    expect(getStreamdown()).toHaveAttribute('data-parse-incomplete', 'false');
  });

  it('não tem shikiTheme', () => {
    render(<MarkdownRendererLight content="light" />);
    expect(getStreamdown()).toHaveAttribute('data-has-shiki-theme', 'false');
  });
});

// ── Custom Components ──

describe('componentes customizados do Streamdown', () => {
  it('link incompleto renderiza como <span> sem href', () => {
    render(<MarkdownRenderer content="test" />);
    const container = screen.getByTestId('link-incomplete');
    const span = container.querySelector('span');
    expect(span).toBeTruthy();
    expect(span!.textContent).toBe('loading link');
    expect(span!.getAttribute('data-streamdown')).toBe('link');
    // Não deve ter <a>
    expect(container.querySelector('a')).toBeNull();
  });

  it('link completo renderiza como <a> com target="_blank"', () => {
    render(<MarkdownRenderer content="test" />);
    const container = screen.getByTestId('link-complete');
    const anchor = container.querySelector('a');
    expect(anchor).toBeTruthy();
    expect(anchor!.getAttribute('href')).toBe('https://example.com');
    expect(anchor!.getAttribute('target')).toBe('_blank');
    expect(anchor!.getAttribute('rel')).toBe('noopener noreferrer');
    expect(anchor!.getAttribute('data-streamdown')).toBe('link');
    expect(anchor!.textContent).toBe('Example');
  });

  it('h1 tem text-[1.1em] e font-bold', () => {
    render(<MarkdownRenderer content="test" />);
    const h1 = screen.getByTestId('heading-h1').querySelector('h1');
    expect(h1).toBeTruthy();
    expect(h1!.className).toContain('text-[1.1em]');
    expect(h1!.className).toContain('font-bold');
  });

  it('h4 tem text-[1em] e font-semibold', () => {
    render(<MarkdownRenderer content="test" />);
    const h4 = screen.getByTestId('heading-h4').querySelector('h4');
    expect(h4).toBeTruthy();
    expect(h4!.className).toContain('text-[1em]');
    expect(h4!.className).toContain('font-semibold');
  });

  it('h5 tem text-[1em] e font-medium', () => {
    render(<MarkdownRenderer content="test" />);
    const h5 = screen.getByTestId('heading-h5').querySelector('h5');
    expect(h5).toBeTruthy();
    expect(h5!.className).toContain('text-[1em]');
    expect(h5!.className).toContain('font-medium');
  });

  it('h6 tem text-[1em] e text-muted-foreground', () => {
    render(<MarkdownRenderer content="test" />);
    const h6 = screen.getByTestId('heading-h6').querySelector('h6');
    expect(h6).toBeTruthy();
    expect(h6!.className).toContain('text-[1em]');
    expect(h6!.className).toContain('text-muted-foreground');
  });

  it('p tem mb-1.5 e leading-relaxed', () => {
    render(<MarkdownRenderer content="test" />);
    const p = screen.getByTestId('comp-p').querySelector('p');
    expect(p).toBeTruthy();
    expect(p!.className).toContain('mb-1.5');
    expect(p!.className).toContain('leading-relaxed');
    expect(p!.textContent).toBe('paragraph text');
  });

  it('ul tem list-disc e pl-4', () => {
    render(<MarkdownRenderer content="test" />);
    const ul = screen.getByTestId('comp-ul').querySelector('ul');
    expect(ul).toBeTruthy();
    expect(ul!.className).toContain('list-disc');
    expect(ul!.className).toContain('pl-4');
    expect(ul!.getAttribute('data-streamdown')).toBe('unordered-list');
  });

  it('ol tem list-decimal e pl-4', () => {
    render(<MarkdownRenderer content="test" />);
    const ol = screen.getByTestId('comp-ol').querySelector('ol');
    expect(ol).toBeTruthy();
    expect(ol!.className).toContain('list-decimal');
    expect(ol!.className).toContain('pl-4');
    expect(ol!.getAttribute('data-streamdown')).toBe('ordered-list');
  });

  it('li tem leading-relaxed e data-streamdown', () => {
    render(<MarkdownRenderer content="test" />);
    const li = screen.getByTestId('comp-li').querySelector('li');
    expect(li).toBeTruthy();
    expect(li!.className).toContain('leading-relaxed');
    expect(li!.getAttribute('data-streamdown')).toBe('list-item');
  });

  it('inlineCode tem bg-muted e font-mono', () => {
    render(<MarkdownRenderer content="test" />);
    const code = screen.getByTestId('comp-inlinecode').querySelector('code');
    expect(code).toBeTruthy();
    expect(code!.className).toContain('bg-muted');
    expect(code!.className).toContain('font-mono');
    expect(code!.getAttribute('data-streamdown')).toBe('inline-code');
    expect(code!.textContent).toBe('code()');
  });

  it('blockquote tem border-l-2 e italic', () => {
    render(<MarkdownRenderer content="test" />);
    const bq = screen.getByTestId('comp-blockquote').querySelector('blockquote');
    expect(bq).toBeTruthy();
    expect(bq!.className).toContain('border-l-2');
    expect(bq!.className).toContain('italic');
    expect(bq!.getAttribute('data-streamdown')).toBe('blockquote');
  });

  it('hr tem border-border/50 e my-2', () => {
    render(<MarkdownRenderer content="test" />);
    const hr = screen.getByTestId('comp-hr').querySelector('hr');
    expect(hr).toBeTruthy();
    expect(hr!.className).toContain('border-border/50');
    expect(hr!.getAttribute('data-streamdown')).toBe('horizontal-rule');
  });

  it('img tem max-w-full e maxHeight 400px', () => {
    render(<MarkdownRenderer content="test" />);
    const img = screen.getByTestId('comp-img').querySelector('img');
    expect(img).toBeTruthy();
    expect(img!.className).toContain('max-w-full');
    expect(img!.getAttribute('src')).toBe('/test.png');
    expect(img!.getAttribute('alt')).toBe('test image');
    expect(img!.style.maxHeight).toBe('400px');
    expect(img!.getAttribute('data-streamdown')).toBe('image');
  });
});

// ── MarkdownRendererLightStreaming ──

describe('MarkdownRendererLightStreaming', () => {
  afterEach(() => {
    cleanup();
  });

  it('deve usar mode=streaming', () => {
    render(<MarkdownRendererLightStreaming content="test" />);
    const el = screen.getByTestId('streamdown');
    expect(el.dataset.mode).toBe('streaming');
  });

  it('deve passar animated quando isAnimating=true (default)', () => {
    render(<MarkdownRendererLightStreaming content="test" />);
    const el = screen.getByTestId('streamdown');
    expect(el.dataset.hasAnimated).toBe('true');
    expect(el.dataset.animatedAnimation).toBe('fadeIn');
    expect(el.dataset.animatedDuration).toBe('80');
  });

  it('não deve passar animated quando isAnimating=false', () => {
    render(<MarkdownRendererLightStreaming content="test" isAnimating={false} />);
    const el = screen.getByTestId('streamdown');
    expect(el.dataset.hasAnimated).toBe('false');
    expect(el.dataset.animatedAnimation).toBe('');
  });

  it('inclui math mas não Shiki/mermaid (light)', () => {
    render(<MarkdownRendererLightStreaming content="test" />);
    const el = screen.getByTestId('streamdown');
    expect(el.dataset.hasPlugins).toBe('true');
    expect(el.dataset.hasCodePlugin).toBe('false');
    expect(el.dataset.hasMermaidPlugin).toBe('false');
    expect(el.dataset.hasMathPlugin).toBe('true');
    expect(el.dataset.hasShikiTheme).toBe('false');
  });

  it('deve ter parseIncompleteMarkdown ativo', () => {
    render(<MarkdownRendererLightStreaming content="test" />);
    const el = screen.getByTestId('streamdown');
    expect(el.dataset.parseIncomplete).toBe('true');
  });

  it('deve ter controls e linkSafety', () => {
    render(<MarkdownRendererLightStreaming content="test" />);
    const el = screen.getByTestId('streamdown');
    expect(el.dataset.hasControls).toBe('true');
    expect(el.dataset.hasLinkSafety).toBe('true');
  });
});

// ── MarkdownRendererStreaming — animated condicional ──

describe('MarkdownRendererStreaming animated prop', () => {
  afterEach(() => {
    cleanup();
  });

  it('deve passar animated quando isAnimating=true (default)', () => {
    render(<MarkdownRendererStreaming content="test" />);
    const el = screen.getByTestId('streamdown');
    expect(el.dataset.hasAnimated).toBe('true');
    expect(el.dataset.animatedAnimation).toBe('fadeIn');
    expect(el.dataset.animatedDuration).toBe('80');
  });

  it('não deve passar animated quando isAnimating=false', () => {
    render(<MarkdownRendererStreaming content="test" isAnimating={false} />);
    const el = screen.getByTestId('streamdown');
    expect(el.dataset.hasAnimated).toBe('false');
  });
});
