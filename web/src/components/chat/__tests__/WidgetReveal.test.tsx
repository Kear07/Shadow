/**
 * Testes do WidgetReveal — animação enter/exit de widgets via CSS transitions.
 *
 * Cenários cobertos:
 * - visible=false inicialmente → retorna null
 * - visible=true → monta children, data-open="true" após rAF
 * - visible true→false → data-open="false" (exit animation)
 * - transitionEnd + !visible → children desmontados, onExitDone chamado
 * - className passthrough
 * - visible false→true → children montam
 * - onExitDone é opcional (sem crash)
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

// rAF síncrono — executa callback imediatamente
vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 1; });
vi.stubGlobal('cancelAnimationFrame', vi.fn());

import { WidgetReveal } from '../WidgetReveal';

describe('WidgetReveal — renderização e animação', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('visible=false inicialmente → retorna null (nada montado)', () => {
    const { container } = render(
      <WidgetReveal visible={false}>
        <span data-testid="child">conteúdo</span>
      </WidgetReveal>,
    );
    expect(container.innerHTML).toBe('');
    expect(screen.queryByTestId('child')).not.toBeInTheDocument();
  });

  it('visible=true → monta children com data-open="true" após rAF', () => {
    const { container } = render(
      <WidgetReveal visible={true}>
        <span data-testid="child">conteúdo</span>
      </WidgetReveal>,
    );
    expect(screen.getByTestId('child')).toBeInTheDocument();
    const wrapper = container.querySelector('.widget-reveal');
    expect(wrapper).toBeTruthy();
    expect(wrapper!.getAttribute('data-open')).toBe('true');
  });

  it('visible true→false → data-open="false" (exit animation inicia)', () => {
    const { container, rerender } = render(
      <WidgetReveal visible={true}>
        <span data-testid="child">conteúdo</span>
      </WidgetReveal>,
    );

    // Agora esconder
    rerender(
      <WidgetReveal visible={false}>
        <span data-testid="child">conteúdo</span>
      </WidgetReveal>,
    );

    const wrapper = container.querySelector('.widget-reveal');
    // Children ainda montados (esperando transitionEnd)
    expect(wrapper).toBeTruthy();
    expect(wrapper!.getAttribute('data-open')).toBe('false');
    expect(screen.getByTestId('child')).toBeInTheDocument();
  });

  it('transitionEnd + !visible → children desmontados, onExitDone chamado', () => {
    const onExitDone = vi.fn();
    const { container, rerender } = render(
      <WidgetReveal visible={true} onExitDone={onExitDone}>
        <span data-testid="child">conteúdo</span>
      </WidgetReveal>,
    );

    // Esconder
    rerender(
      <WidgetReveal visible={false} onExitDone={onExitDone}>
        <span data-testid="child">conteúdo</span>
      </WidgetReveal>,
    );

    // Simular fim da transição CSS
    const wrapper = container.querySelector('.widget-reveal')!;
    fireEvent.transitionEnd(wrapper);

    // Children desmontados
    expect(screen.queryByTestId('child')).not.toBeInTheDocument();
    expect(container.querySelector('.widget-reveal')).not.toBeInTheDocument();
    expect(onExitDone).toHaveBeenCalledTimes(1);
  });

  it('className passthrough na div wrapper', () => {
    const { container } = render(
      <WidgetReveal visible={true} className="minha-classe extra">
        <span>child</span>
      </WidgetReveal>,
    );
    const wrapper = container.querySelector('.widget-reveal');
    expect(wrapper!.className).toContain('minha-classe');
    expect(wrapper!.className).toContain('extra');
  });

  it('visible false→true → children montam corretamente', () => {
    const { container, rerender } = render(
      <WidgetReveal visible={false}>
        <span data-testid="child">conteúdo</span>
      </WidgetReveal>,
    );

    // Nada montado
    expect(container.innerHTML).toBe('');

    // Tornar visível
    rerender(
      <WidgetReveal visible={true}>
        <span data-testid="child">conteúdo</span>
      </WidgetReveal>,
    );

    expect(screen.getByTestId('child')).toBeInTheDocument();
    const wrapper = container.querySelector('.widget-reveal');
    expect(wrapper!.getAttribute('data-open')).toBe('true');
  });

  it('onExitDone é opcional — não crasha sem ele', () => {
    const { container, rerender } = render(
      <WidgetReveal visible={true}>
        <span data-testid="child">conteúdo</span>
      </WidgetReveal>,
    );

    rerender(
      <WidgetReveal visible={false}>
        <span data-testid="child">conteúdo</span>
      </WidgetReveal>,
    );

    const wrapper = container.querySelector('.widget-reveal')!;
    // Não deve lançar erro
    expect(() => fireEvent.transitionEnd(wrapper)).not.toThrow();
    expect(screen.queryByTestId('child')).not.toBeInTheDocument();
  });

  it('transitionEnd enquanto visible=true NÃO desmonta children', () => {
    const onExitDone = vi.fn();
    const { container } = render(
      <WidgetReveal visible={true} onExitDone={onExitDone}>
        <span data-testid="child">conteúdo</span>
      </WidgetReveal>,
    );

    const wrapper = container.querySelector('.widget-reveal')!;
    fireEvent.transitionEnd(wrapper);

    // Children permanecem montados
    expect(screen.getByTestId('child')).toBeInTheDocument();
    expect(onExitDone).not.toHaveBeenCalled();
  });

  it('className undefined → sem classe extra (sem "undefined" no class)', () => {
    const { container } = render(
      <WidgetReveal visible={true}>
        <span>child</span>
      </WidgetReveal>,
    );
    const wrapper = container.querySelector('.widget-reveal');
    expect(wrapper!.className).not.toContain('undefined');
  });
});
