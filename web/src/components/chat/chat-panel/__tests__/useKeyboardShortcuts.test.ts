/**
 * @vitest-environment happy-dom
 *
 * Testes do hook useKeyboardShortcuts:
 * - ⌘K: toggle palette
 * - ⌘N: nova sessão
 * - ⌘F: toggle busca
 * - ⌘,: toggle configurações
 * - ⌘D: toggle debug panel (condicionado a enableDebugPanel)
 * - ⌘⇧P: alternar modo plan/build
 * - ⌘⇧⌫: deletar último par de mensagens (user + assistant)
 * - ⌘1/2/3: navegar tabs da sidebar
 * - ⌘[/]: navegação entre sessões
 * - keyup Meta/Control: fecha session switcher
 * - Cobertura de branch: caminhos truthy E falsy para cada condição
 */
import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { renderHook } from '@testing-library/react';

// ── vi.hoisted: estado mutável acessível dentro dos vi.mock factories ──
const {
  mockChatStoreState,
  mockSettingsStoreState,
  mockDebugStoreState,
  mockCreateNewSession,
  mockSwitchSession,
} = vi.hoisted(() => {
  const mockCreateNewSession = vi.fn();
  const mockSwitchSession = vi.fn();

  const mockChatStoreState = {
    // Valores seletores usados via useChatStore(selector)
    createNewSession: mockCreateNewSession,
    switchSession: mockSwitchSession,
    // Valores acessados via useChatStore.getState()
    sessionInputMode: 'build' as 'build' | 'plan',
    setSessionInputMode: vi.fn(),
    messages: [] as Array<{ id: string; role: 'user' | 'assistant'; content: string }>,
    deleteMessage: vi.fn(() => Promise.resolve()),
    abortCurrentSession: vi.fn(),
    activeSessionId: 'session-1' as string | null,
    isStreaming: false,
    setSidebarTab: vi.fn(),
    sidebarOpen: true,
    toggleSidebar: vi.fn(),
    sessions: [] as Array<{ id: string; parentId?: string | null }>,
  };

  const mockSettingsStoreState = {
    enableDebugPanel: true,
  };

  const mockDebugStoreState = {
    toggle: vi.fn(),
  };

  return {
    mockChatStoreState,
    mockSettingsStoreState,
    mockDebugStoreState,
    mockCreateNewSession,
    mockSwitchSession,
  };
});

// ── Mocks das stores ────────────────────────────────────────────────────
// O hook usa useChatStore de duas formas:
//   1. useChatStore((s) => s.field) — seletor no nível de componente
//   2. useChatStore.getState() — acesso direto dentro dos handlers
vi.mock('@/store/chatStore', () => {
  const selectorFn = (selector: (s: typeof mockChatStoreState) => unknown) =>
    selector(mockChatStoreState);
  selectorFn.getState = () => mockChatStoreState;
  return { useChatStore: selectorFn };
});

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: {
    getState: () => mockSettingsStoreState,
  },
}));

vi.mock('@/store/debugStore', () => ({
  useDebugStore: {
    getState: () => mockDebugStoreState,
  },
}));

// ── Import do hook APÓS os mocks ────────────────────────────────────────
import { useKeyboardShortcuts } from '../useKeyboardShortcuts';

// ── Helpers ─────────────────────────────────────────────────────────────

/** Cria e despacha um KeyboardEvent no window */
function fireKey(
  key: string,
  opts: Partial<{
    metaKey: boolean;
    ctrlKey: boolean;
    shiftKey: boolean;
    type: 'keydown' | 'keyup';
  }> = {},
) {
  const event = new KeyboardEvent(opts.type ?? 'keydown', {
    key,
    metaKey: opts.metaKey ?? false,
    ctrlKey: opts.ctrlKey ?? false,
    shiftKey: opts.shiftKey ?? false,
    bubbles: true,
    cancelable: true,
  });
  // Espionar preventDefault pra verificar se foi chamado
  const preventDefaultSpy = vi.spyOn(event, 'preventDefault');
  window.dispatchEvent(event);
  return { event, preventDefaultSpy };
}

/** Callbacks mock passados pro hook */
function createMockConfig() {
  return {
    setPaletteOpen: vi.fn(),
    setSearchOpen: vi.fn(),
    setSettingsOpen: vi.fn(),
    setSessionSwitcherOpen: vi.fn(),
  };
}

/** Reseta o estado completo dos mocks para isolamento entre testes */
function resetAllMocks() {
  mockCreateNewSession.mockReset();
  mockSwitchSession.mockReset();

  mockChatStoreState.sessionInputMode = 'build';
  mockChatStoreState.setSessionInputMode = vi.fn();
  mockChatStoreState.messages = [];
  mockChatStoreState.deleteMessage = vi.fn(() => Promise.resolve());
  mockChatStoreState.abortCurrentSession = vi.fn();
  mockChatStoreState.activeSessionId = 'session-1';
  mockChatStoreState.isStreaming = false;
  mockChatStoreState.setSidebarTab = vi.fn();
  mockChatStoreState.sidebarOpen = true;
  mockChatStoreState.toggleSidebar = vi.fn();
  mockChatStoreState.sessions = [];

  mockSettingsStoreState.enableDebugPanel = true;
  mockDebugStoreState.toggle = vi.fn();
}

// ── Testes ──────────────────────────────────────────────────────────────

describe('useKeyboardShortcuts', () => {
  let config: ReturnType<typeof createMockConfig>;
  let unmountHook: () => void;

  beforeEach(() => {
    resetAllMocks();
    vi.clearAllMocks();
    config = createMockConfig();
    const { unmount } = renderHook(() => useKeyboardShortcuts(config));
    unmountHook = unmount;
  });

  afterEach(() => {
    // Desmonta o hook para remover os event listeners e evitar acumulo entre testes
    unmountHook();
  });

  // ──────────────────────────────────────────────────────────────────────
  // Detecção de tecla meta: Mac (metaKey) vs non-Mac (ctrlKey)
  // ──────────────────────────────────────────────────────────────────────
  describe('detecção de meta key', () => {
    it('deve responder a metaKey (Mac)', () => {
      fireKey('k', { metaKey: true });
      expect(config.setPaletteOpen).toHaveBeenCalledTimes(1);
    });

    it('deve responder a ctrlKey (non-Mac)', () => {
      fireKey('k', { ctrlKey: true });
      expect(config.setPaletteOpen).toHaveBeenCalledTimes(1);
    });

    it('não deve responder sem meta nem ctrl', () => {
      fireKey('k');
      expect(config.setPaletteOpen).not.toHaveBeenCalled();
    });
  });

  // ──────────────────────────────────────────────────────────────────────
  // ⌘K — Toggle palette
  // ──────────────────────────────────────────────────────────────────────
  describe('⌘K — toggle palette', () => {
    it('deve chamar setPaletteOpen com toggler e prevenir default', () => {
      const { preventDefaultSpy } = fireKey('k', { metaKey: true });
      expect(preventDefaultSpy).toHaveBeenCalled();
      expect(config.setPaletteOpen).toHaveBeenCalledTimes(1);
      // Verifica que o argumento é uma função toggle (v) => !v
      const toggleFn = (config.setPaletteOpen as Mock).mock.calls[0][0];
      expect(typeof toggleFn).toBe('function');
      expect(toggleFn(false)).toBe(true);
      expect(toggleFn(true)).toBe(false);
    });
  });

  // ──────────────────────────────────────────────────────────────────────
  // ⌘F — Toggle busca
  // ──────────────────────────────────────────────────────────────────────
  describe('⌘F — toggle busca', () => {
    it('deve chamar setSearchOpen com toggler e prevenir default', () => {
      const { preventDefaultSpy } = fireKey('f', { metaKey: true });
      expect(preventDefaultSpy).toHaveBeenCalled();
      expect(config.setSearchOpen).toHaveBeenCalledTimes(1);
      const toggleFn = (config.setSearchOpen as Mock).mock.calls[0][0];
      expect(toggleFn(false)).toBe(true);
      expect(toggleFn(true)).toBe(false);
    });
  });

  // ──────────────────────────────────────────────────────────────────────
  // ⌘N — Nova sessão
  // ──────────────────────────────────────────────────────────────────────
  describe('⌘N — nova sessão', () => {
    it('deve chamar createNewSession e prevenir default', () => {
      const { preventDefaultSpy } = fireKey('n', { metaKey: true });
      expect(preventDefaultSpy).toHaveBeenCalled();
      expect(mockCreateNewSession).toHaveBeenCalledTimes(1);
    });
  });

  // ──────────────────────────────────────────────────────────────────────
  // ⌘, — Toggle configurações
  // ──────────────────────────────────────────────────────────────────────
  describe('⌘, — toggle configurações', () => {
    it('deve chamar setSettingsOpen com toggler e prevenir default', () => {
      const { preventDefaultSpy } = fireKey(',', { metaKey: true });
      expect(preventDefaultSpy).toHaveBeenCalled();
      expect(config.setSettingsOpen).toHaveBeenCalledTimes(1);
      const toggleFn = (config.setSettingsOpen as Mock).mock.calls[0][0];
      expect(toggleFn(false)).toBe(true);
    });
  });

  // ──────────────────────────────────────────────────────────────────────
  // ⌘D — Toggle debug panel
  // ──────────────────────────────────────────────────────────────────────
  describe('⌘D — toggle debug panel', () => {
    it('deve chamar debugStore.toggle quando enableDebugPanel está true', () => {
      mockSettingsStoreState.enableDebugPanel = true;
      const { preventDefaultSpy } = fireKey('d', { metaKey: true });
      expect(preventDefaultSpy).toHaveBeenCalled();
      expect(mockDebugStoreState.toggle).toHaveBeenCalledTimes(1);
    });

    it('NÃO deve chamar debugStore.toggle quando enableDebugPanel está false', () => {
      mockSettingsStoreState.enableDebugPanel = false;
      fireKey('d', { metaKey: true });
      expect(mockDebugStoreState.toggle).not.toHaveBeenCalled();
    });
  });

  // ──────────────────────────────────────────────────────────────────────
  // ⌘⇧P — Alternar plan/build
  // ──────────────────────────────────────────────────────────────────────
  describe('⌘⇧P — alternar modo plan/build', () => {
    it('deve trocar de build para plan quando sessionInputMode é "build"', () => {
      mockChatStoreState.sessionInputMode = 'build';
      fireKey('p', { metaKey: true, shiftKey: true });
      expect(mockChatStoreState.setSessionInputMode).toHaveBeenCalledWith('plan');
    });

    it('deve trocar de plan para build quando sessionInputMode é "plan"', () => {
      mockChatStoreState.sessionInputMode = 'plan';
      fireKey('P', { metaKey: true, shiftKey: true });
      expect(mockChatStoreState.setSessionInputMode).toHaveBeenCalledWith('build');
    });

    it('deve prevenir default', () => {
      const { preventDefaultSpy } = fireKey('p', { metaKey: true, shiftKey: true });
      expect(preventDefaultSpy).toHaveBeenCalled();
    });

    it('deve funcionar com key maiúsculo "P"', () => {
      mockChatStoreState.sessionInputMode = 'build';
      fireKey('P', { metaKey: true, shiftKey: true });
      expect(mockChatStoreState.setSessionInputMode).toHaveBeenCalledWith('plan');
    });
  });

  // ──────────────────────────────────────────────────────────────────────
  // ⌘⇧⌫ — Deletar último par de mensagens
  // ──────────────────────────────────────────────────────────────────────
  describe('⌘⇧⌫ — deletar último par de mensagens', () => {
    it('deve prevenir default', () => {
      mockChatStoreState.messages = [
        { id: 'u1', role: 'user', content: 'hello' },
      ];
      const { preventDefaultSpy } = fireKey('Backspace', { metaKey: true, shiftKey: true });
      expect(preventDefaultSpy).toHaveBeenCalled();
    });

    // ── Quando não há mensagens ──
    it('não deve fazer nada quando messages está vazio', () => {
      mockChatStoreState.messages = [];
      fireKey('Backspace', { metaKey: true, shiftKey: true });
      expect(mockChatStoreState.deleteMessage).not.toHaveBeenCalled();
      expect(mockChatStoreState.abortCurrentSession).not.toHaveBeenCalled();
    });

    // ── Quando activeSessionId é null ──
    it('não deve fazer nada quando activeSessionId é null', () => {
      mockChatStoreState.activeSessionId = null;
      mockChatStoreState.messages = [
        { id: 'u1', role: 'user', content: 'hi' },
      ];
      fireKey('Backspace', { metaKey: true, shiftKey: true });
      expect(mockChatStoreState.deleteMessage).not.toHaveBeenCalled();
    });

    // ── Quando última mensagem é user apenas (sem assistant depois) ──
    it('deve deletar apenas a mensagem do user quando não há assistant depois', () => {
      mockChatStoreState.messages = [
        { id: 'u1', role: 'user', content: 'pergunta' },
      ];
      fireKey('Backspace', { metaKey: true, shiftKey: true });
      expect(mockChatStoreState.deleteMessage).toHaveBeenCalledTimes(1);
      expect(mockChatStoreState.deleteMessage).toHaveBeenCalledWith('session-1', 'u1');
    });

    // ── Quando último par é user + assistant ──
    it('deve deletar ambas mensagens (assistant primeiro, depois user)', () => {
      mockChatStoreState.messages = [
        { id: 'u1', role: 'user', content: 'pergunta' },
        { id: 'a1', role: 'assistant', content: 'resposta' },
      ];
      fireKey('Backspace', { metaKey: true, shiftKey: true });
      expect(mockChatStoreState.deleteMessage).toHaveBeenCalledTimes(2);
      // Ordem: assistant primeiro, user depois
      expect(mockChatStoreState.deleteMessage).toHaveBeenNthCalledWith(1, 'session-1', 'a1');
      expect(mockChatStoreState.deleteMessage).toHaveBeenNthCalledWith(2, 'session-1', 'u1');
    });

    // ── Quando há múltiplos pares, deleta apenas o último ──
    it('deve deletar apenas o último par user+assistant', () => {
      mockChatStoreState.messages = [
        { id: 'u1', role: 'user', content: 'primeira' },
        { id: 'a1', role: 'assistant', content: 'resp1' },
        { id: 'u2', role: 'user', content: 'segunda' },
        { id: 'a2', role: 'assistant', content: 'resp2' },
      ];
      fireKey('Backspace', { metaKey: true, shiftKey: true });
      expect(mockChatStoreState.deleteMessage).toHaveBeenCalledTimes(2);
      expect(mockChatStoreState.deleteMessage).toHaveBeenNthCalledWith(1, 'session-1', 'a2');
      expect(mockChatStoreState.deleteMessage).toHaveBeenNthCalledWith(2, 'session-1', 'u2');
    });

    // ── Quando session está busy (isStreaming) deve abortar primeiro ──
    it('deve chamar abortCurrentSession antes de deletar quando isStreaming é true', () => {
      mockChatStoreState.isStreaming = true;
      mockChatStoreState.messages = [
        { id: 'u1', role: 'user', content: 'pergunta' },
        { id: 'a1', role: 'assistant', content: 'respondendo...' },
      ];
      fireKey('Backspace', { metaKey: true, shiftKey: true });
      expect(mockChatStoreState.abortCurrentSession).toHaveBeenCalledTimes(1);
      expect(mockChatStoreState.deleteMessage).toHaveBeenCalledTimes(2);
    });

    // ── Quando session NÃO está busy, não deve abortar ──
    it('NÃO deve chamar abortCurrentSession quando isStreaming é false', () => {
      mockChatStoreState.isStreaming = false;
      mockChatStoreState.messages = [
        { id: 'u1', role: 'user', content: 'pergunta' },
      ];
      fireKey('Backspace', { metaKey: true, shiftKey: true });
      expect(mockChatStoreState.abortCurrentSession).not.toHaveBeenCalled();
    });

    // ── Quando não há mensagem de user (apenas assistant) ──
    it('não deve deletar nada quando não existe mensagem de user', () => {
      mockChatStoreState.messages = [
        { id: 'a1', role: 'assistant', content: 'welcome' },
      ];
      fireKey('Backspace', { metaKey: true, shiftKey: true });
      expect(mockChatStoreState.deleteMessage).not.toHaveBeenCalled();
    });

    // ── Quando user é a última mensagem seguida por outra user (sem assistant entre) ──
    it('deve deletar apenas o último user quando próxima msg também é user', () => {
      mockChatStoreState.messages = [
        { id: 'u1', role: 'user', content: 'primeira' },
        { id: 'u2', role: 'user', content: 'segunda' },
      ];
      fireKey('Backspace', { metaKey: true, shiftKey: true });
      // Último user é u2, e a "próxima" mensagem não existe (u2 é a última)
      expect(mockChatStoreState.deleteMessage).toHaveBeenCalledTimes(1);
      expect(mockChatStoreState.deleteMessage).toHaveBeenCalledWith('session-1', 'u2');
    });

    // ── deleteMessage retorna promise rejeitada — deve ser handled pelo .catch(noop) ──
    it('não deve lançar erro quando deleteMessage rejeita (fire-and-forget)', () => {
      mockChatStoreState.deleteMessage = vi.fn(() => Promise.reject(new Error('fail')));
      mockChatStoreState.messages = [
        { id: 'u1', role: 'user', content: 'pergunta' },
        { id: 'a1', role: 'assistant', content: 'resposta' },
      ];
      // Não deve lançar — o .catch(noop) trata silenciosamente
      expect(() => {
        fireKey('Backspace', { metaKey: true, shiftKey: true });
      }).not.toThrow();
    });

    // ── User seguido de user (não assistant) no meio da lista ──
    it('deve ignorar assistant quando o próximo msg após user não é assistant', () => {
      mockChatStoreState.messages = [
        { id: 'a0', role: 'assistant', content: 'greeting' },
        { id: 'u1', role: 'user', content: 'pergunta' },
        // u1 é o último user, próxima msg não existe
      ];
      fireKey('Backspace', { metaKey: true, shiftKey: true });
      expect(mockChatStoreState.deleteMessage).toHaveBeenCalledTimes(1);
      expect(mockChatStoreState.deleteMessage).toHaveBeenCalledWith('session-1', 'u1');
    });
  });

  // ──────────────────────────────────────────────────────────────────────
  // ⌘1/2/3 — Tabs da sidebar
  // ──────────────────────────────────────────────────────────────────────
  describe('⌘1/2/3 — navegar tabs da sidebar', () => {
    it('⌘1 deve setar tab "agents"', () => {
      fireKey('1', { metaKey: true });
      expect(mockChatStoreState.setSidebarTab).toHaveBeenCalledWith('agents');
    });

    it('⌘2 deve setar tab "sessions"', () => {
      fireKey('2', { metaKey: true });
      expect(mockChatStoreState.setSidebarTab).toHaveBeenCalledWith('sessions');
    });

    it('⌘3 deve setar tab "plans"', () => {
      fireKey('3', { metaKey: true });
      expect(mockChatStoreState.setSidebarTab).toHaveBeenCalledWith('plans');
    });

    it('deve abrir a sidebar se estiver fechada', () => {
      mockChatStoreState.sidebarOpen = false;
      fireKey('1', { metaKey: true });
      expect(mockChatStoreState.toggleSidebar).toHaveBeenCalledTimes(1);
    });

    it('NÃO deve chamar toggleSidebar se sidebar já está aberta', () => {
      mockChatStoreState.sidebarOpen = true;
      fireKey('1', { metaKey: true });
      expect(mockChatStoreState.toggleSidebar).not.toHaveBeenCalled();
    });

    it('deve prevenir default', () => {
      const { preventDefaultSpy } = fireKey('2', { metaKey: true });
      expect(preventDefaultSpy).toHaveBeenCalled();
    });

    it('NÃO deve ativar com Shift pressionado (evita conflito com ⌘⇧P)', () => {
      fireKey('1', { metaKey: true, shiftKey: true });
      expect(mockChatStoreState.setSidebarTab).not.toHaveBeenCalled();
    });
  });

  // ──────────────────────────────────────────────────────────────────────
  // ⌘[ / ⌘] — Navegação entre sessões
  // ──────────────────────────────────────────────────────────────────────
  describe('⌘[ / ⌘] — navegação entre sessões', () => {
    const rootSessions = [
      { id: 'sess-a', parentId: null },
      { id: 'sess-b', parentId: null },
      { id: 'sess-c', parentId: null },
    ];

    it('⌘] deve navegar para a próxima sessão', () => {
      mockChatStoreState.sessions = rootSessions;
      mockChatStoreState.activeSessionId = 'sess-a';
      fireKey(']', { metaKey: true });
      expect(mockSwitchSession).toHaveBeenCalledWith('sess-b');
      expect(config.setSessionSwitcherOpen).toHaveBeenCalledWith(true);
    });

    it('⌘[ deve navegar para a sessão anterior', () => {
      mockChatStoreState.sessions = rootSessions;
      mockChatStoreState.activeSessionId = 'sess-b';
      fireKey('[', { metaKey: true });
      expect(mockSwitchSession).toHaveBeenCalledWith('sess-a');
    });

    it('⌘] deve fazer wrap-around para o início quando na última sessão', () => {
      mockChatStoreState.sessions = rootSessions;
      mockChatStoreState.activeSessionId = 'sess-c';
      fireKey(']', { metaKey: true });
      expect(mockSwitchSession).toHaveBeenCalledWith('sess-a');
    });

    it('⌘[ deve fazer wrap-around para o final quando na primeira sessão', () => {
      mockChatStoreState.sessions = rootSessions;
      mockChatStoreState.activeSessionId = 'sess-a';
      fireKey('[', { metaKey: true });
      expect(mockSwitchSession).toHaveBeenCalledWith('sess-c');
    });

    it('deve filtrar sessões filhas (sub-agents) — navega apenas root sessions', () => {
      mockChatStoreState.sessions = [
        { id: 'root-1', parentId: null },
        { id: 'child-1', parentId: 'root-1' },
        { id: 'root-2', parentId: null },
      ];
      mockChatStoreState.activeSessionId = 'root-1';
      fireKey(']', { metaKey: true });
      // Deve pular child-1 e ir para root-2
      expect(mockSwitchSession).toHaveBeenCalledWith('root-2');
    });

    it('NÃO deve navegar quando há menos de 2 sessões root', () => {
      mockChatStoreState.sessions = [{ id: 'only-one', parentId: null }];
      mockChatStoreState.activeSessionId = 'only-one';
      fireKey(']', { metaKey: true });
      expect(mockSwitchSession).not.toHaveBeenCalled();
    });

    it('NÃO deve navegar quando activeSessionId é null', () => {
      mockChatStoreState.sessions = rootSessions;
      mockChatStoreState.activeSessionId = null;
      fireKey(']', { metaKey: true });
      expect(mockSwitchSession).not.toHaveBeenCalled();
    });

    it('NÃO deve navegar quando activeSessionId não está entre root sessions', () => {
      mockChatStoreState.sessions = rootSessions;
      mockChatStoreState.activeSessionId = 'inexistente';
      fireKey(']', { metaKey: true });
      expect(mockSwitchSession).not.toHaveBeenCalled();
    });

    it('deve prevenir default', () => {
      mockChatStoreState.sessions = rootSessions;
      mockChatStoreState.activeSessionId = 'sess-a';
      const { preventDefaultSpy } = fireKey(']', { metaKey: true });
      expect(preventDefaultSpy).toHaveBeenCalled();
    });

    it('deve abrir o session switcher overlay ao navegar', () => {
      mockChatStoreState.sessions = rootSessions;
      mockChatStoreState.activeSessionId = 'sess-a';
      fireKey(']', { metaKey: true });
      expect(config.setSessionSwitcherOpen).toHaveBeenCalledWith(true);
    });
  });

  // ──────────────────────────────────────────────────────────────────────
  // keyup — Fechar session switcher
  // ──────────────────────────────────────────────────────────────────────
  describe('keyup — fechar session switcher', () => {
    it('deve fechar session switcher ao soltar Meta', () => {
      fireKey('Meta', { type: 'keyup' });
      expect(config.setSessionSwitcherOpen).toHaveBeenCalledWith(false);
    });

    it('deve fechar session switcher ao soltar Control', () => {
      fireKey('Control', { type: 'keyup' });
      expect(config.setSessionSwitcherOpen).toHaveBeenCalledWith(false);
    });

    it('NÃO deve fechar session switcher para outras teclas', () => {
      fireKey('a', { type: 'keyup' });
      expect(config.setSessionSwitcherOpen).not.toHaveBeenCalled();
    });
  });

  // ──────────────────────────────────────────────────────────────────────
  // Teclas sem modificador — não devem acionar nada
  // ──────────────────────────────────────────────────────────────────────
  describe('teclas sem modificador meta/ctrl', () => {
    it('não deve reagir a "k" sem meta/ctrl', () => {
      fireKey('k');
      expect(config.setPaletteOpen).not.toHaveBeenCalled();
    });

    it('não deve reagir a "n" sem meta/ctrl', () => {
      fireKey('n');
      expect(mockCreateNewSession).not.toHaveBeenCalled();
    });

    it('não deve reagir a "f" sem meta/ctrl', () => {
      fireKey('f');
      expect(config.setSearchOpen).not.toHaveBeenCalled();
    });

    it('não deve reagir a "," sem meta/ctrl', () => {
      fireKey(',');
      expect(config.setSettingsOpen).not.toHaveBeenCalled();
    });

    it('não deve reagir a "d" sem meta/ctrl', () => {
      fireKey('d');
      expect(mockDebugStoreState.toggle).not.toHaveBeenCalled();
    });

    it('não deve reagir a Backspace sem meta/ctrl', () => {
      mockChatStoreState.messages = [
        { id: 'u1', role: 'user', content: 'hi' },
      ];
      fireKey('Backspace', { shiftKey: true });
      expect(mockChatStoreState.deleteMessage).not.toHaveBeenCalled();
    });
  });

  // ──────────────────────────────────────────────────────────────────────
  // Cleanup — verifica que event listeners são removidos no unmount
  // ──────────────────────────────────────────────────────────────────────
  describe('cleanup no unmount', () => {
    it('deve remover listeners ao desmontar o hook', () => {
      // Desmonta o hook do beforeEach
      unmountHook();
      // Limpa chamadas acumuladas antes da verificação
      vi.clearAllMocks();
      // Dispara evento após unmount — não deve chamar nenhum callback
      fireKey('k', { metaKey: true });
      expect(config.setPaletteOpen).not.toHaveBeenCalled();
      // Re-renderiza para que o afterEach consiga desmontar sem erro
      const { unmount } = renderHook(() => useKeyboardShortcuts(config));
      unmountHook = unmount;
    });
  });

  // ──────────────────────────────────────────────────────────────────────
  // Early return — atalhos devem fazer return após cada match (sem fall-through)
  // ──────────────────────────────────────────────────────────────────────
  describe('isolamento de atalhos (sem fall-through)', () => {
    it('⌘K não deve acionar ⌘F, ⌘N ou outros', () => {
      fireKey('k', { metaKey: true });
      expect(config.setPaletteOpen).toHaveBeenCalledTimes(1);
      expect(config.setSearchOpen).not.toHaveBeenCalled();
      expect(mockCreateNewSession).not.toHaveBeenCalled();
      expect(config.setSettingsOpen).not.toHaveBeenCalled();
    });

    it('⌘⇧P não deve acionar ⌘1/2/3 (shift guard)', () => {
      fireKey('p', { metaKey: true, shiftKey: true });
      expect(mockChatStoreState.setSessionInputMode).toHaveBeenCalled();
      expect(mockChatStoreState.setSidebarTab).not.toHaveBeenCalled();
    });
  });
});
