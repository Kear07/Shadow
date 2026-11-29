/**
 * Testes de regressão do globals.css — regras críticas de light mode.
 *
 * Verificam que as regras CSS que corrigem a visibilidade de code blocks,
 * tabelas e inline code dentro da bolha do usuário (.bubble-user)
 * em light mode estão presentes e corretas.
 *
 * Contexto do bug:
 *   .light .bubble-user { color: white } faz o texto inteiro branco na bolha
 *   do usuário (correto pro texto normal sobre fundo verde escuro). Porém essa cor
 *   cascateia para dentro de code blocks Streamdown, tornando tokens Shiki
 *   invisíveis (branco sobre fundo claro). A correção corta a cascata com
 *   color: var(--color-sidebar-foreground) no wrapper .bg-sidebar, restaurando
 *   as cores github-light do Shiki — idêntico ao code block do assistente.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const CSS_PATH = resolve(__dirname, '..', 'globals.css');
const css = readFileSync(CSS_PATH, 'utf-8');

// Helper: remove comentários CSS pra facilitar assertion no código efetivo
function stripComments(src: string): string {
  return src.replaceAll(/\/\*[\s\S]*?\*\//g, '');
}

const stripped = stripComments(css);

describe('globals.css — code blocks na bolha do usuário em light mode', () => {
  it('deve ter regra .light .bubble-user que define color: white', () => {
    // Pré-condição: a bolha do usuário tem texto branco em light mode
    expect(stripped).toMatch(/\.light\s+\.bubble-user\s*\{[^}]*color:\s*white\b/);
  });

  it('deve cortar cascata de cor branca no wrapper de code blocks (.bg-sidebar)', () => {
    // A regra que impede color:white de cascatear para dentro de code blocks
    expect(stripped).toMatch(
      /\.light\s+\.bubble-user\s+\.bg-sidebar\s*\{[^}]*color:\s*var\(--color-sidebar-foreground\)/,
    );
  });

  it('NÃO deve forçar tema escuro nos code blocks da bolha do usuário', () => {
    // Regressão: a abordagem anterior forçava fundo escuro (#1e293b) e --shiki-dark.
    // A abordagem correta deixa o tema claro padrão funcionar.
    expect(stripped).not.toMatch(
      /\.light\s+\.bubble-user\s+\.bg-sidebar\s*\{[^}]*background-color:\s*#1e293b/,
    );
    expect(stripped).not.toMatch(
      /\.light\s+\.bubble-user\s+\.bg-sidebar\s+code\s+span\s*\{[^}]*--shiki-dark/,
    );
  });

  it('deve cortar cascata de cor branca em tabelas dentro da bolha do usuário', () => {
    expect(stripped).toMatch(
      /\.light\s+\.bubble-user\s+table\s*\{[^}]*color:\s*var\(--color-foreground\)/,
    );
  });

  it('deve manter inline code com fundo semi-transparente e cor branca', () => {
    // Inline code dentro da bolha do usuário precisa de fundo contrastante
    // porque fica inline no texto branco (não tem wrapper separado como code blocks)
    expect(stripped).toMatch(
      /\.light\s+\.bubble-user\s+code\[data-streamdown="inline-code"\]\s*\{[^}]*background-color:\s*rgba\(0,\s*0,\s*0/,
    );
    expect(stripped).toMatch(
      /\.light\s+\.bubble-user\s+code\[data-streamdown="inline-code"\]\s*\{[^}]*color:\s*#fff/,
    );
  });

  it('deve ter regra de links brancos dentro da bolha do usuário', () => {
    expect(stripped).toMatch(
      /\.light\s+\.bubble-user\s+a\[data-streamdown="link"\]\s*\{[^}]*color:\s*#fff/,
    );
  });

  it('deve ter reset de cor nas floating-actions dentro da bolha do usuário', () => {
    // Floating actions ficam sobre um bg-background/95, precisam de cor do tema
    expect(stripped).toMatch(
      /\.light\s+\.bubble-user\s+\.floating-actions\s*\{[^}]*color:\s*var\(--color-foreground\)/,
    );
  });
});
