/**
 * Testes para store/chat/helpers.ts
 *
 * Foco em validateAndFixSelectedModel — garante que modelo válido
 * do usuário não é sobrescrito, e modelo inválido/vazio cai pro default.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { silenceConsole } from '@/__tests__/suppress-console';

// ── Mocks ──────────────────────────────────────────────────────────────────

const mockSetSelectedModel = vi.fn();
let mockSelectedModel = "github-copilot/claude-sonnet-4";

const mockGetAll = vi.fn<() => Array<{ id: string; label: string }>>().mockReturnValue([]);
const mockGetDefault = vi.fn<() => { id: string; label: string } | null>().mockReturnValue(null);

vi.mock("@/store/providerStore", () => ({
  getActiveBridge: vi.fn(() => ({
    models: {
      getAll: mockGetAll,
      getDefault: mockGetDefault,
    },
  })),
}));

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: {
    getState: () => ({
      selectedModel: mockSelectedModel,
      setSelectedModel: mockSetSelectedModel,
    }),
  },
}));

import {
  validateAndFixSelectedModel,
  sendDesktopNotification,
  isSuppressLoadMessages,
  setSuppressLoadMessages,
  clearAllSuppressLoadMessages,
  pruneOldMessages,
  MAX_MESSAGES_IN_MEMORY,
  waitForProviderReady,
  ensureProviderReadyPromise,
  resolveProviderReadyIfPending,
  resetProviderReadyPromise,
  isLoadingSessions,
  setIsLoadingSessions,
  isInitialTabResolved,
  setInitialTabResolved,
} from "../helpers";
import { getActiveBridge } from "@/store/providerStore";

// ── Setup ──────────────────────────────────────────────────────────────────

const MODELS = [
  { id: "github-copilot/claude-sonnet-4", label: "Claude Sonnet 4" },
  { id: "github-copilot/gpt-4o", label: "GPT-4o" },
  { id: "github-copilot/claude-sonnet-4-5", label: "Claude Sonnet 4.5" },
];

const DEFAULT_MODEL = MODELS[0]; // claude-sonnet-4

beforeEach(() => {
  // Suppress expected console output (model validation logs)
  vi.spyOn(console, 'log').mockImplementation(() => {});

  vi.clearAllMocks();
  mockSelectedModel = "github-copilot/claude-sonnet-4";
  mockGetAll.mockReturnValue(MODELS);
  mockGetDefault.mockReturnValue(DEFAULT_MODEL);
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ── Tests ──────────────────────────────────────────────────────────────────

describe("validateAndFixSelectedModel", () => {
  describe("modelo válido do usuário NÃO é sobrescrito", () => {
    it("deve manter modelo válido do usuário mesmo quando difere do default", () => {
      // Bug original: else-if forçava default sobre escolha válida do usuário
      mockSelectedModel = "github-copilot/gpt-4o";

      validateAndFixSelectedModel();

      expect(mockSetSelectedModel).not.toHaveBeenCalled();
    });

    it("deve manter Claude Sonnet 4.5 quando selecionado pelo usuário", () => {
      mockSelectedModel = "github-copilot/claude-sonnet-4-5";

      validateAndFixSelectedModel();

      expect(mockSetSelectedModel).not.toHaveBeenCalled();
    });

    it("deve manter modelo quando é igual ao default", () => {
      mockSelectedModel = "github-copilot/claude-sonnet-4";

      validateAndFixSelectedModel();

      expect(mockSetSelectedModel).not.toHaveBeenCalled();
    });
  });

  describe("modelo inválido é corrigido para o default", () => {
    it("deve corrigir modelo inexistente para o default", () => {
      mockSelectedModel = "provider/modelo-que-nao-existe";

      validateAndFixSelectedModel();

      expect(mockSetSelectedModel).toHaveBeenCalledWith("github-copilot/claude-sonnet-4");
    });

    it("deve corrigir modelo vazio para o default", () => {
      mockSelectedModel = "";

      validateAndFixSelectedModel();

      expect(mockSetSelectedModel).toHaveBeenCalledWith("github-copilot/claude-sonnet-4");
    });

    it("deve usar primeiro modelo disponível quando não há default", () => {
      mockSelectedModel = "provider/invalido";
      mockGetDefault.mockReturnValue(null);

      validateAndFixSelectedModel();

      expect(mockSetSelectedModel).toHaveBeenCalledWith("github-copilot/claude-sonnet-4");
    });
  });

  describe("edge cases", () => {
    it("não deve fazer nada quando bridge não existe", () => {
      vi.mocked(getActiveBridge).mockReturnValueOnce(null as any);

      validateAndFixSelectedModel();

      expect(mockSetSelectedModel).not.toHaveBeenCalled();
    });

    it("não deve fazer nada quando lista de modelos está vazia", () => {
      mockGetAll.mockReturnValue([]);

      validateAndFixSelectedModel();

      expect(mockSetSelectedModel).not.toHaveBeenCalled();
    });

    it("deve corrigir quando selectedModel é undefined", () => {
      mockSelectedModel = undefined as any;

      validateAndFixSelectedModel();

      expect(mockSetSelectedModel).toHaveBeenCalledWith("github-copilot/claude-sonnet-4");
    });
  });
});

// ─── mergeClientSideDataFromState ──────────────────────────────────

import { mergeClientSideDataFromState } from '../helpers'; // already imported above via helpers
import type { ChatMessage } from '@shadow/shared';

function makeMsg(id: string, overrides?: Partial<ChatMessage>): ChatMessage {
  return {
    id,
    role: 'assistant',
    content: 'test',
    timestamp: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('mergeClientSideDataFromState', () => {
  it('preserva errorDetail e errorCategory do state ao mergear', () => {
    const stateMessages = [
      makeMsg('m1', { errorDetail: 'llm error: server_error', errorCategory: 'model_error' }),
      makeMsg('m2'),
    ];
    const newMessages = [
      makeMsg('m1', { content: '' }),
      makeMsg('m2', { content: 'ok' }),
    ];

    const result = mergeClientSideDataFromState(
      { messages: stateMessages } as any,
      newMessages,
    );

    expect(result[0].errorDetail).toBe('llm error: server_error');
    expect(result[0].errorCategory).toBe('model_error');
    expect(result[1].errorDetail).toBeUndefined();
  });

  it('retorna messages inalteradas quando state não tem client data', () => {
    const stateMessages = [makeMsg('m1'), makeMsg('m2')];
    const newMessages = [makeMsg('m1'), makeMsg('m2')];

    const result = mergeClientSideDataFromState(
      { messages: stateMessages } as any,
      newMessages,
    );

    expect(result).toBe(newMessages); // mesma referência (early return)
  });

  it('preserva errorDetail sem afetar mensagens sem erro', () => {
    const stateMessages = [
      makeMsg('m1', { errorDetail: 'timeout error' }),
      makeMsg('m2'),
    ];
    const newMessages = [makeMsg('m1'), makeMsg('m2')];

    const result = mergeClientSideDataFromState(
      { messages: stateMessages } as any,
      newMessages,
    );

    expect(result[0].errorDetail).toBe('timeout error');
    expect(result[1].errorDetail).toBeUndefined();
  });
});

// ─── sendDesktopNotification ─────────────────────────────────────

describe('sendDesktopNotification', () => {
  const originalNotification = globalThis.Notification;

  afterEach(() => {
    // Restaura Notification original (ou remove se não existia)
    if (originalNotification) {
      Object.defineProperty(globalThis, 'Notification', {
        value: originalNotification,
        writable: true,
        configurable: true,
      });
    } else {
      delete (globalThis as any).Notification;
    }
  });

  it('não faz nada quando Notification é undefined', () => {
    delete (globalThis as any).Notification;

    // Não deve lançar exceção
    expect(() => sendDesktopNotification('title', 'body')).not.toThrow();
  });

  it('não cria notificação quando permissão não é "granted"', () => {
    const mockNotificationCtor = vi.fn();
    Object.defineProperty(globalThis, 'Notification', {
      value: Object.assign(mockNotificationCtor, { permission: 'denied' }),
      writable: true,
      configurable: true,
    });

    sendDesktopNotification('title', 'body');

    expect(mockNotificationCtor).not.toHaveBeenCalled();
  });

  it('cria notificação quando permissão é "granted"', () => {
    const mockNotificationCtor = vi.fn();
    Object.defineProperty(globalThis, 'Notification', {
      value: Object.assign(mockNotificationCtor, { permission: 'granted' }),
      writable: true,
      configurable: true,
    });

    sendDesktopNotification('Novo Msg', 'Conteúdo aqui');

    expect(mockNotificationCtor).toHaveBeenCalledWith('Novo Msg', {
      body: 'Conteúdo aqui',
      icon: '/favicon.ico',
      silent: true,
    });
  });

  it('não propaga exceção se Notification construtor lança erro', () => {
    const mockNotificationCtor = vi.fn(() => {
      throw new Error('Notification not supported');
    });
    Object.defineProperty(globalThis, 'Notification', {
      value: Object.assign(mockNotificationCtor, { permission: 'granted' }),
      writable: true,
      configurable: true,
    });

    expect(() => sendDesktopNotification('t', 'b')).not.toThrow();
  });
});

// ─── suppressLoadMessages ────────────────────────────────────────

describe('suppressLoadMessages', () => {
  afterEach(() => {
    clearAllSuppressLoadMessages();
  });

  it('retorna false por padrão para sessão desconhecida', () => {
    expect(isSuppressLoadMessages('session-1')).toBe(false);
  });

  it('retorna false quando sessionId é null', () => {
    expect(isSuppressLoadMessages(null)).toBe(false);
  });

  it('setSuppressLoadMessages define valor true e isSuppressLoadMessages retorna true', () => {
    setSuppressLoadMessages('session-1', true);
    expect(isSuppressLoadMessages('session-1')).toBe(true);
  });

  it('setSuppressLoadMessages com false remove a entrada', () => {
    setSuppressLoadMessages('session-1', true);
    setSuppressLoadMessages('session-1', false);
    expect(isSuppressLoadMessages('session-1')).toBe(false);
  });

  it('setSuppressLoadMessages ignora sessionId null', () => {
    setSuppressLoadMessages(null, true);
    expect(isSuppressLoadMessages(null)).toBe(false);
  });

  it('clearAllSuppressLoadMessages limpa todas as sessões', () => {
    setSuppressLoadMessages('s1', true);
    setSuppressLoadMessages('s2', true);
    setSuppressLoadMessages('s3', true);

    clearAllSuppressLoadMessages();

    expect(isSuppressLoadMessages('s1')).toBe(false);
    expect(isSuppressLoadMessages('s2')).toBe(false);
    expect(isSuppressLoadMessages('s3')).toBe(false);
  });
});

// ─── Provider Ready Promise ──────────────────────────────────────

describe('Provider Ready Promise', () => {
  afterEach(() => {
    resetProviderReadyPromise();
  });

  it('waitForProviderReady resolve imediatamente quando nenhuma promise existe', async () => {
    resetProviderReadyPromise();
    await expect(waitForProviderReady()).resolves.toBeUndefined();
  });

  it('ensureProviderReadyPromise cria promise que bloqueia waitForProviderReady', async () => {
    ensureProviderReadyPromise();

    let resolved = false;
    const p = waitForProviderReady().then(() => { resolved = true; });

    // Não deve resolver sozinha
    await Promise.resolve();
    expect(resolved).toBe(false);

    // Resolve explicitamente
    resolveProviderReadyIfPending();
    await p;
    expect(resolved).toBe(true);
  });

  it('ensureProviderReadyPromise não recria promise se já existe', () => {
    ensureProviderReadyPromise();
    const p1 = waitForProviderReady();

    ensureProviderReadyPromise();
    const p2 = waitForProviderReady();

    expect(p1).toBe(p2);

    // Cleanup
    resolveProviderReadyIfPending();
  });

  it('resolveProviderReadyIfPending é no-op se não há pending', () => {
    resetProviderReadyPromise();
    // Não deve lançar
    expect(() => resolveProviderReadyIfPending()).not.toThrow();
  });

  it('resolveProviderReadyIfPending resolve e limpa o resolver', async () => {
    ensureProviderReadyPromise();

    resolveProviderReadyIfPending();
    await expect(waitForProviderReady()).resolves.toBeUndefined();

    // Chamar de novo é no-op (resolver já foi limpo)
    expect(() => resolveProviderReadyIfPending()).not.toThrow();
  });

  it('resetProviderReadyPromise limpa promise e resolver', async () => {
    ensureProviderReadyPromise();
    resetProviderReadyPromise();

    // Após reset, waitForProviderReady resolve imediatamente (não há promise)
    await expect(waitForProviderReady()).resolves.toBeUndefined();
  });
});

// ─── Loading Sessions Flag ───────────────────────────────────────

describe('isLoadingSessions / setIsLoadingSessions', () => {
  afterEach(() => {
    setIsLoadingSessions(false);
  });

  it('retorna false por padrão', () => {
    expect(isLoadingSessions()).toBe(false);
  });

  it('retorna true após setIsLoadingSessions(true)', () => {
    setIsLoadingSessions(true);
    expect(isLoadingSessions()).toBe(true);
  });

  it('retorna false após setIsLoadingSessions(false)', () => {
    setIsLoadingSessions(true);
    setIsLoadingSessions(false);
    expect(isLoadingSessions()).toBe(false);
  });
});

// ─── Initial Tab Resolved Flag ───────────────────────────────────

describe('isInitialTabResolved / setInitialTabResolved', () => {
  afterEach(() => {
    setInitialTabResolved(false);
  });

  it('retorna false por padrão', () => {
    expect(isInitialTabResolved()).toBe(false);
  });

  it('retorna true após setInitialTabResolved(true)', () => {
    setInitialTabResolved(true);
    expect(isInitialTabResolved()).toBe(true);
  });

  it('retorna false após setInitialTabResolved(false)', () => {
    setInitialTabResolved(true);
    setInitialTabResolved(false);
    expect(isInitialTabResolved()).toBe(false);
  });
});

// ─── pruneOldMessages ────────────────────────────────────────────

describe('pruneOldMessages', () => {
  it('retorna mensagens inalteradas quando abaixo do limite', () => {
    const msgs = Array.from({ length: 10 }, (_, i) => makeMsg(`m${i}`));
    const result = pruneOldMessages(msgs);

    expect(result.pruned).toBe(false);
    expect(result.messages).toBe(msgs); // mesma referência
  });

  it('retorna mensagens inalteradas quando exatamente no limite', () => {
    const msgs = Array.from({ length: MAX_MESSAGES_IN_MEMORY }, (_, i) => makeMsg(`m${i}`));
    const result = pruneOldMessages(msgs);

    expect(result.pruned).toBe(false);
    expect(result.messages).toBe(msgs);
  });

  it('prune mensagens mais antigas quando excede o limite', () => {
    const total = MAX_MESSAGES_IN_MEMORY + 50;
    const msgs = Array.from({ length: total }, (_, i) => makeMsg(`m${i}`));
    const result = pruneOldMessages(msgs);

    expect(result.pruned).toBe(true);
    expect(result.messages.length).toBe(MAX_MESSAGES_IN_MEMORY);
    // Deve manter as mais recentes
    expect(result.messages[0].id).toBe(`m${50}`);
    expect(result.messages[result.messages.length - 1].id).toBe(`m${total - 1}`);
  });
});
