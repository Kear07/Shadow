import { describe, it, expect } from 'vitest';
import { cn } from '@/lib/utils';

/**
 * Testa a lógica de classes do ChatInput para a sombra de profundidade.
 *
 * O ChatInput usa duas classes CSS:
 * - `chat-input-shadow`: base permanente (pseudo-element com opacity 0)
 * - `chat-input-elevated`: ativa a sombra (opacity 1 via CSS specificity)
 *
 * A prop `elevated` controla se `chat-input-elevated` é adicionada.
 * A transição CSS (opacity 0.3s) garante fade suave nos dois sentidos.
 */
describe('ChatInput — sombra de profundidade (elevated)', () => {
  // Reproduz a lógica exata do ChatInput wrapper
  const getWrapperClasses = (elevated: boolean) =>
    cn(
      "shrink-0 electron-no-drag relative chat-input-shadow",
      elevated && "chat-input-elevated",
    );

  it('deve incluir chat-input-shadow como classe base sempre', () => {
    const classes = getWrapperClasses(false);
    expect(classes).toContain('chat-input-shadow');
  });

  it('deve incluir chat-input-elevated quando elevated=true', () => {
    const classes = getWrapperClasses(true);
    expect(classes).toContain('chat-input-shadow');
    expect(classes).toContain('chat-input-elevated');
  });

  it('NÃO deve incluir chat-input-elevated quando elevated=false', () => {
    const classes = getWrapperClasses(false);
    expect(classes).toContain('chat-input-shadow');
    expect(classes).not.toContain('chat-input-elevated');
  });

  // Testa a lógica de decisão do ChatPanel: elevated = showScrollToBottom && displayItems.length > 0
  describe('lógica de decisão (ChatPanel → ChatInput)', () => {
    const shouldElevate = (showScrollToBottom: boolean, itemCount: number) =>
      showScrollToBottom && itemCount > 0;

    it('elevated quando scrollou pra cima E tem mensagens', () => {
      expect(shouldElevate(true, 5)).toBe(true);
    });

    it('NÃO elevated quando está no bottom do scroll', () => {
      expect(shouldElevate(false, 5)).toBe(false);
    });

    it('NÃO elevated quando não tem mensagens (empty state)', () => {
      expect(shouldElevate(true, 0)).toBe(false);
    });

    it('NÃO elevated quando no bottom E sem mensagens', () => {
      expect(shouldElevate(false, 0)).toBe(false);
    });
  });
});
