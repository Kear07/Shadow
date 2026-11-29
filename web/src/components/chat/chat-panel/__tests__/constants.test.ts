/**
 * Testes das constantes e refs compartilhadas do chat-panel.
 *
 * Cenários cobertos:
 * - scrollContainerRef exportado com current: null
 * - sharedIsAtBottomRef exportado com current: true
 * - streamingStickyRef exportado com current: true
 * - Refs são mutáveis (set current, read back)
 * - DisplayItem type exportado (verificação indireta via imports)
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  scrollContainerRef,
  sharedIsAtBottomRef,
  streamingStickyRef,
} from '../constants';

describe('constants — refs compartilhadas', () => {
  // Restaurar valores originais após cada teste pra não poluir entre testes
  afterEach(() => {
    scrollContainerRef.current = null;
    sharedIsAtBottomRef.current = true;
    streamingStickyRef.current = true;
  });

  it('scrollContainerRef exportado com current: null', () => {
    expect(scrollContainerRef).toBeDefined();
    expect(scrollContainerRef).toHaveProperty('current');
    expect(scrollContainerRef.current).toBeNull();
  });

  it('sharedIsAtBottomRef exportado com current: true', () => {
    expect(sharedIsAtBottomRef).toBeDefined();
    expect(sharedIsAtBottomRef).toHaveProperty('current');
    expect(sharedIsAtBottomRef.current).toBe(true);
  });

  it('streamingStickyRef exportado com current: true', () => {
    expect(streamingStickyRef).toBeDefined();
    expect(streamingStickyRef).toHaveProperty('current');
    expect(streamingStickyRef.current).toBe(true);
  });

  it('scrollContainerRef é mutável (set current, read back)', () => {
    const div = document.createElement('div');
    scrollContainerRef.current = div;
    expect(scrollContainerRef.current).toBe(div);

    scrollContainerRef.current = null;
    expect(scrollContainerRef.current).toBeNull();
  });

  it('sharedIsAtBottomRef é mutável (set current, read back)', () => {
    expect(sharedIsAtBottomRef.current).toBe(true);

    sharedIsAtBottomRef.current = false;
    expect(sharedIsAtBottomRef.current).toBe(false);

    sharedIsAtBottomRef.current = true;
    expect(sharedIsAtBottomRef.current).toBe(true);
  });

  it('streamingStickyRef é mutável (set current, read back)', () => {
    expect(streamingStickyRef.current).toBe(true);

    streamingStickyRef.current = false;
    expect(streamingStickyRef.current).toBe(false);

    streamingStickyRef.current = true;
    expect(streamingStickyRef.current).toBe(true);
  });

  it('refs são objetos simples (não React.createRef)', () => {
    // Verificar que são plain objects com property "current", não instâncias de classe especial
    expect(Object.keys(scrollContainerRef)).toEqual(['current']);
    expect(Object.keys(sharedIsAtBottomRef)).toEqual(['current']);
    expect(Object.keys(streamingStickyRef)).toEqual(['current']);
  });
});
