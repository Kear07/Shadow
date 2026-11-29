/**
 * Testes do useKeyboardShortcuts — atalhos de teclado globais do chat.
 *
 * Testa:
 * - Cmd+K → toggle palette
 * - Cmd+F → toggle search
 * - Cmd+N → createNewSession
 * - Cmd+, → toggle settings
 * - Cmd+D → toggle debug (quando habilitado)
 * - Cmd+] → próxima sessão (wraps)
 * - Cmd+[ → sessão anterior (wraps)
 * - Meta key up → fecha session switcher
 * - preventDefault chamado em todos os atalhos
 *
 * Mocks: chatStore, debugStore, settingsStore.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

// ── Mocks ──

const mockCreateNewSession = vi.fn();
const mockSwitchSession = vi.fn();
const mockDebugToggle = vi.fn();

vi.mock('@/store/chatStore', () => ({
  useChatStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) =>
      selector({
        createNewSession: mockCreateNewSession,
        switchSession: mockSwitchSession,
      }),
    {
      getState: () => ({
        sessions: [
          { id: 's1', title: 'Session 1' },
          { id: 's2', title: 'Session 2', parentId: 'p1' }, // child — ignorada na navegação
          { id: 's3', title: 'Session 3' },
        ],
        activeSessionId: 's1',
      }),
    },
  ),
}));

vi.mock('@/store/debugStore', () => ({
  useDebugStore: {
    getState: () => ({ toggle: mockDebugToggle }),
  },
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: {
    getState: () => ({ enableDebugPanel: true }),
  },
}));

import { useKeyboardShortcuts } from '../chat-panel/useKeyboardShortcuts';

describe('useKeyboardShortcuts', () => {
  const setPaletteOpen = vi.fn();
  const setSearchOpen = vi.fn();
  const setSettingsOpen = vi.fn();
  const setSessionSwitcherOpen = vi.fn();

  function setup() {
    return renderHook(() =>
      useKeyboardShortcuts({
        setPaletteOpen,
        setSearchOpen,
        setSettingsOpen,
        setSessionSwitcherOpen,
      }),
    );
  }

  function fireKey(key: string, opts: Partial<KeyboardEventInit> = {}) {
    const event = new KeyboardEvent('keydown', {
      key,
      metaKey: true,
      bubbles: true,
      cancelable: true,
      ...opts,
    });
    const spy = vi.spyOn(event, 'preventDefault');
    window.dispatchEvent(event);
    return spy;
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    // Cleanup é automático pelo unmount do renderHook
  });

  // ── Cmd+K ──

  it('Cmd+K deve toggle palette e chamar preventDefault', () => {
    setup();
    const spy = fireKey('k');
    expect(setPaletteOpen).toHaveBeenCalled();
    expect(spy).toHaveBeenCalled();
  });

  // ── Cmd+F ──

  it('Cmd+F deve toggle search', () => {
    setup();
    fireKey('f');
    expect(setSearchOpen).toHaveBeenCalled();
  });

  // ── Cmd+N ──

  it('Cmd+N deve criar nova sessão', () => {
    setup();
    fireKey('n');
    expect(mockCreateNewSession).toHaveBeenCalled();
  });

  // ── Cmd+, ──

  it('Cmd+, deve toggle settings', () => {
    setup();
    fireKey(',');
    expect(setSettingsOpen).toHaveBeenCalled();
  });

  // ── Cmd+D ──

  it('Cmd+D deve toggle debug panel quando habilitado', () => {
    setup();
    fireKey('d');
    expect(mockDebugToggle).toHaveBeenCalled();
  });

  // ── Cmd+] (próxima sessão) ──

  it('Cmd+] deve navegar pra próxima sessão root', () => {
    setup();
    fireKey(']');
    // activeSessionId é s1, rootSessions são [s1, s3], próxima é s3
    expect(mockSwitchSession).toHaveBeenCalledWith('s3');
    expect(setSessionSwitcherOpen).toHaveBeenCalledWith(true);
  });

  // ── Cmd+[ (sessão anterior) ──

  it('Cmd+[ deve navegar pra sessão anterior (wrap around)', () => {
    setup();
    fireKey('[');
    // activeSessionId é s1, index 0, anterior com wrap = s3 (último)
    expect(mockSwitchSession).toHaveBeenCalledWith('s3');
  });

  // ── Meta keyup ──

  it('deve fechar session switcher ao soltar Meta', () => {
    setup();
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Meta', bubbles: true }));
    expect(setSessionSwitcherOpen).toHaveBeenCalledWith(false);
  });

  // ── Sem metaKey ──

  it('NÃO deve executar atalho sem metaKey/ctrlKey', () => {
    setup();
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', metaKey: false, ctrlKey: false, bubbles: true }),
    );
    expect(setPaletteOpen).not.toHaveBeenCalled();
  });

  // ── Cleanup ──

  it('deve remover listeners no unmount', () => {
    const spy = vi.spyOn(window, 'removeEventListener');
    const { unmount } = setup();
    unmount();
    // Deve ter removido keydown e keyup
    const calls = spy.mock.calls.map((c) => c[0]);
    expect(calls).toContain('keydown');
    expect(calls).toContain('keyup');
    spy.mockRestore();
  });
});
