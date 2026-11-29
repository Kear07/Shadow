/**
 * Testes de abort-compact-actions — abortCurrentSession e compactSession.
 *
 * Testa as factory functions que criam as actions do chatStore:
 * - createAbortCurrentSession: aborta streaming, finaliza mensagem parcial,
 *   limpa perguntas, marca tool steps como completed
 * - createCompactSession: compacta sessão via provider, marca mensagens
 *
 * Mocks: ensureBridgeAI (provider), settingsStore, session-helpers.
 *
 * Cenários cobertos:
 * - Abort sem sessão ativa → noop
 * - Abort com streaming: finaliza mensagem com "interrompida pelo usuário"
 * - Abort preserva conteúdo parcial do streamingMessage
 * - Abort finaliza tool steps "running" → "completed"
 * - Abort limpa pendingQuestions e questionsMap
 * - Abort mode abort-all limpa queue antes do await
 * - Compact sem sessão ativa → false
 * - Compact sem suporte no provider → false
 * - Compact com sucesso marca mensagens como compacted
 * - Compact usa modelo da sessão quando disponível
 * - Compact com erro retorna false
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mocks ──

const mockAbortSession = vi.fn().mockResolvedValue(undefined);
const mockCompactSession = vi.fn().mockResolvedValue(true);

vi.mock('@/store/providerStore', () => ({
  ensureBridgeAI: () => ({
    abortSession: mockAbortSession,
    compactSession: mockCompactSession,
  }),
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: {
    getState: () => ({ selectedModel: 'anthropic/claude-4-sonnet' }),
  },
}));

vi.mock('@/lib/session-helpers', () => ({
  getSessionDirectory: (id: string) =>
    id === 'session-with-dir'
      ? { workingDirectory: '/home/user/project' }
      : null,
  getSessionDisabledMcpServers: vi.fn(() => []),
  setSessionDisabledMcpServers: vi.fn(),
  toggleSessionMcpServer: vi.fn(),
  removeSessionDirectory: vi.fn(),
  removeSessionDisabledMcpServers: vi.fn(),
  removeSessionDisabledSkills: vi.fn(),
  removeSessionThinkingBudget: vi.fn(),
  PENDING_SESSION_KEY: '__pending__',
  getSessionContextUsage: vi.fn(() => null),
}));

vi.mock('../helpers', () => ({
  setSuppressLoadMessages: vi.fn(),
  sendDesktopNotification: vi.fn(),
}));

// Mocks adicionais para streaming-actions (necessários para importar `inflight`)
vi.mock('@/lib/chat-actions', () => ({
  processAndStripActions: vi.fn((msg: string) => Promise.resolve(msg)),
}));

vi.mock('@/lib/sounds', () => ({
  playSound: vi.fn(),
}));

vi.mock('@/lib/constants', () => ({
  getAvailableModels: vi.fn(() => []),
}));

vi.mock('@/lib/telemetry', () => ({
  trackLog: vi.fn(),
  trackMetric: vi.fn(),
}));

vi.mock('../system-prompt', () => ({
  buildSystemPrompt: vi.fn().mockResolvedValue('SYSTEM_PROMPT'),
}));

import type { ChatSet, ChatGet } from '../types';

import {
  createAbortCurrentSession,
  createCompactSession,
} from '@/store/chat/abort-compact-actions';
import { inflight } from '@/store/chat/streaming-actions';

// ── Helpers ──

/**
 * Cria mocks de set/get que simulam o Zustand real.
 * set aceita updater function OU partial object (como ChatSet real).
 */
function createStoreMocks(initial: Record<string, unknown>) {
  let state = { ...initial };
  const set = vi.fn((updater: ((s: Record<string, unknown>) => Partial<Record<string, unknown>>) | Partial<Record<string, unknown>>) => {
    const patch = typeof updater === 'function' ? updater(state) : updater;
    state = { ...state, ...patch };
  });
  const get = vi.fn(() => state);
  return {
    set: set as unknown as ChatSet,
    get: get as unknown as ChatGet,
    getState: () => state,
    setState: (s: Partial<Record<string, unknown>>) => { state = { ...state, ...s }; },
  };
}

describe('createAbortCurrentSession', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    inflight.clear();
  });

  it('deve retornar sem fazer nada quando activeSessionId é null', async () => {
    const { set, get } = createStoreMocks({ activeSessionId: null });

    const abort = createAbortCurrentSession(set, get);
    await abort();

    expect(mockAbortSession).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it('deve chamar provider.abortSession com sessionId', async () => {
    const { set, get } = createStoreMocks({
      activeSessionId: 'session-1',
      clearSessionQueue: vi.fn(),
      streamingMessage: null,
      messages: [],
      questionsMap: {},
      isStreaming: true,
      pendingCount: 0,
      pendingQuestions: [],
    });

    const abort = createAbortCurrentSession(set, get);
    await abort();

    expect(mockAbortSession).toHaveBeenCalledWith('session-1');
  });

  it('deve limpar isStreaming, streamingMessage, pendingCount e pendingQuestions', async () => {
    const { set, get, getState } = createStoreMocks({
      activeSessionId: 'session-1',
      clearSessionQueue: vi.fn(),
      streamingMessage: null,
      messages: [],
      questionsMap: { 'session-1': [{ id: 'q1' }] },
      isStreaming: true,
      pendingCount: 3,
      pendingQuestions: [{ id: 'q1' }],
    });

    const abort = createAbortCurrentSession(set, get);
    await abort();

    expect(set).toHaveBeenCalledTimes(1);
    const result = getState();
    expect(result.isStreaming).toBe(false);
    expect(result.streamingMessage).toBeNull();
    expect(result.pendingCount).toBe(0);
    expect(result.pendingQuestions).toEqual([]);
  });

  it('deve finalizar mensagem streaming com "interrompida pelo usuário"', async () => {
    const streamingMsg = {
      id: 'msg-1',
      content: 'resposta parcial',
      toolSteps: [],
      thinkingContent: 'pensando...',
    };
    const { set, get, getState } = createStoreMocks({
      activeSessionId: 'session-1',
      clearSessionQueue: vi.fn(),
      streamingMessage: streamingMsg,
      messages: [
        { id: 'msg-1', content: 'old content', isStreaming: true, toolSteps: [] },
      ],
      questionsMap: {},
      isStreaming: true,
      pendingCount: 0,
      pendingQuestions: [],
    });

    const abort = createAbortCurrentSession(set, get);
    await abort();

    const result = getState();
    const msgs = result.messages as Array<Record<string, unknown>>;
    expect(msgs[0].isStreaming).toBe(false);
    expect(msgs[0].content).toContain('resposta parcial');
    expect(msgs[0].content).toContain('interrompida pelo usuário');
    expect(msgs[0].thinkingContent).toBe('pensando...');
  });

  it('deve finalizar tool steps "running" como "completed"', async () => {
    const streamingMsg = {
      id: 'msg-1',
      content: 'resposta',
      toolSteps: [
        { id: 'step-1', toolName: 'bash', status: 'running', args: {}, startedAt: '2025-01-01T00:00:00Z' },
        { id: 'step-2', toolName: 'read', status: 'completed', args: {}, startedAt: '2025-01-01T00:00:00Z' },
      ],
      thinkingContent: '',
    };
    const { set, get, getState } = createStoreMocks({
      activeSessionId: 'session-1',
      clearSessionQueue: vi.fn(),
      streamingMessage: streamingMsg,
      messages: [
        { id: 'msg-1', content: '', isStreaming: true, toolSteps: streamingMsg.toolSteps },
      ],
      questionsMap: {},
      isStreaming: true,
      pendingCount: 0,
      pendingQuestions: [],
    });

    const abort = createAbortCurrentSession(set, get);
    await abort();

    const result = getState();
    const msgs = result.messages as Array<Record<string, unknown>>;
    const steps = msgs[0].toolSteps as Array<Record<string, unknown>>;
    expect(steps[0].status).toBe('completed');
    expect(steps[0].completedAt).toBeTruthy();
    expect(steps[1].status).toBe('completed');
  });

  it('deve limpar queue ANTES do abort quando mode=abort-all', async () => {
    const clearSessionQueue = vi.fn();
    const callOrder: string[] = [];
    clearSessionQueue.mockImplementation(() => callOrder.push('clearQueue'));
    mockAbortSession.mockImplementation(async () => { callOrder.push('abort'); });

    const { set, get } = createStoreMocks({
      activeSessionId: 'session-1',
      clearSessionQueue,
      streamingMessage: null,
      messages: [],
      questionsMap: {},
      isStreaming: false,
      pendingCount: 0,
      pendingQuestions: [],
    });

    const abort = createAbortCurrentSession(set, get);
    await abort('abort-all');

    expect(clearSessionQueue).toHaveBeenCalledWith('session-1');
    expect(callOrder[0]).toBe('clearQueue');
    expect(callOrder[1]).toBe('abort');
  });

  it('deve limpar pendingQuestion de mensagens não-streaming', async () => {
    const { set, get, getState } = createStoreMocks({
      activeSessionId: 'session-1',
      clearSessionQueue: vi.fn(),
      streamingMessage: null,
      messages: [
        { id: 'msg-1', content: 'resposta', isStreaming: false, pendingQuestion: { id: 'q1' }, toolSteps: [] },
      ],
      questionsMap: {},
      isStreaming: false,
      pendingCount: 0,
      pendingQuestions: [],
    });

    const abort = createAbortCurrentSession(set, get);
    await abort();

    const result = getState();
    // Queue pendingQuestions deve ser limpa, mas message.pendingQuestion
    // não é mais gerenciado (perguntas ficam na queue, não nos messages)
    expect(result.pendingQuestions).toHaveLength(0);
  });

  // ── C4: activeSessionId null + inflight controllers ─────────────

  it('C4: deve abortar todos os controllers inflight quando activeSessionId é null', async () => {
    const controller1 = new AbortController();
    const controller2 = new AbortController();
    inflight.set('send-1', controller1);
    inflight.set('send-2', controller2);

    const { set, get, getState } = createStoreMocks({
      activeSessionId: null,
      messages: [
        { id: 'pending-1', content: '', isStreaming: true, toolSteps: [] },
        { id: 'user-1', content: 'hello', isStreaming: false, toolSteps: [] },
      ],
      isStreaming: true,
      streamingMessage: { id: 'pending-1', content: 'parcial', thinkingContent: '', toolSteps: [] },
      pendingCount: 1,
      pendingQuestions: [{ id: 'q1' }],
    });

    const abort = createAbortCurrentSession(set, get);
    await abort();

    // Controllers devem ter sido abortados
    expect(controller1.signal.aborted).toBe(true);
    expect(controller2.signal.aborted).toBe(true);

    // Inflight map deve estar vazio
    expect(inflight.size).toBe(0);

    // provider.abortSession NÃO deve ser chamado (sem sessionId)
    expect(mockAbortSession).not.toHaveBeenCalled();

    // UI state deve ser limpo
    const result = getState();
    expect(result.isStreaming).toBe(false);
    expect(result.streamingMessage).toBeNull();
    expect(result.pendingCount).toBe(0);
    expect(result.pendingQuestions).toEqual([]);

    // Mensagens streaming devem ser filtradas
    const msgs = result.messages as Array<Record<string, unknown>>;
    expect(msgs).toHaveLength(1);
    expect(msgs[0].id).toBe('user-1');
  });

  it('C4: deve retornar sem set() quando activeSessionId é null e inflight está vazio', async () => {
    // Garantir que inflight está limpo
    inflight.clear();

    const { set, get } = createStoreMocks({ activeSessionId: null });
    const abort = createAbortCurrentSession(set, get);
    await abort();

    expect(mockAbortSession).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it('C4: deve limpar inflight com um único controller', async () => {
    const controller = new AbortController();
    inflight.set('send-solo', controller);

    const { set, get, getState } = createStoreMocks({
      activeSessionId: null,
      messages: [],
      isStreaming: false,
      streamingMessage: null,
      pendingCount: 0,
      pendingQuestions: [],
    });

    const abort = createAbortCurrentSession(set, get);
    await abort();

    expect(controller.signal.aborted).toBe(true);
    expect(inflight.size).toBe(0);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('NÃO deve falhar se provider.abortSession rejeitar', async () => {
    mockAbortSession.mockRejectedValueOnce(new Error('network error'));
    const { set, get } = createStoreMocks({
      activeSessionId: 'session-1',
      clearSessionQueue: vi.fn(),
      streamingMessage: null,
      messages: [],
      questionsMap: {},
      isStreaming: false,
      pendingCount: 0,
      pendingQuestions: [],
    });

    const abort = createAbortCurrentSession(set, get);
    // Não deve lançar
    await expect(abort()).resolves.toBeUndefined();
    // set ainda deve ser chamado (cleanup local mesmo com erro remoto)
    expect(set).toHaveBeenCalled();
  });
});

describe('createCompactSession', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCompactSession.mockResolvedValue(true);
  });

  it('deve retornar false quando não há sessão ativa e sessionId não fornecido', async () => {
    const { set, get } = createStoreMocks({ activeSessionId: null });

    const compact = createCompactSession(set, get);
    const result = await compact();

    expect(result).toBe(false);
    expect(mockCompactSession).not.toHaveBeenCalled();
  });

  it('deve chamar provider.compactSession com sessionId, model e directory', async () => {
    const { set, get } = createStoreMocks({
      activeSessionId: 'session-with-dir',
      sessionsMap: new Map(),
      workingDirectory: '/fallback',
    });

    const compact = createCompactSession(set, get);
    await compact();

    expect(mockCompactSession).toHaveBeenCalledWith(
      'session-with-dir',
      { providerID: 'anthropic', modelID: 'claude-4-sonnet' },
      '/home/user/project',
    );
  });

  it('deve usar modelo da sessão quando disponível', async () => {
    const sessionsMap = new Map();
    sessionsMap.set('session-1', { providerID: 'copilot', modelID: 'gpt-5' });

    const { set, get } = createStoreMocks({
      activeSessionId: 'session-1',
      sessionsMap,
      workingDirectory: null,
    });

    const compact = createCompactSession(set, get);
    await compact();

    expect(mockCompactSession).toHaveBeenCalledWith(
      'session-1',
      { providerID: 'copilot', modelID: 'gpt-5' },
      undefined,
    );
  });

  it('deve marcar mensagens como compacted quando sucesso e é sessão ativa', async () => {
    const { set, get, getState } = createStoreMocks({
      activeSessionId: 'session-1',
      sessionsMap: new Map(),
      workingDirectory: null,
      messages: [
        { id: 'msg-1', content: 'hello', compacted: false },
        { id: 'msg-2', content: 'world', compacted: false },
      ],
    });

    const compact = createCompactSession(set, get);
    const result = await compact();

    expect(result).toBe(true);
    expect(set).toHaveBeenCalledTimes(1);
    const state = getState();
    const msgs = state.messages as Array<Record<string, unknown>>;
    expect(msgs[0].compacted).toBe(true);
    expect(msgs[1].compacted).toBe(true);
  });

  it('deve retornar false quando provider.compactSession retorna false', async () => {
    mockCompactSession.mockResolvedValueOnce(false);

    const { set, get } = createStoreMocks({
      activeSessionId: 'session-1',
      sessionsMap: new Map(),
      workingDirectory: null,
      messages: [],
    });

    const compact = createCompactSession(set, get);
    const result = await compact();

    expect(result).toBe(false);
  });

  it('deve retornar false e não lançar quando provider rejeitar', async () => {
    mockCompactSession.mockRejectedValueOnce(new Error('server error'));

    const { set, get } = createStoreMocks({
      activeSessionId: 'session-1',
      sessionsMap: new Map(),
      workingDirectory: null,
      messages: [],
    });

    const compact = createCompactSession(set, get);
    const result = await compact();

    expect(result).toBe(false);
  });

  it('deve aceitar sessionId explícito diferente do activeSessionId', async () => {
    const { set, get } = createStoreMocks({
      activeSessionId: 'session-1',
      sessionsMap: new Map(),
      workingDirectory: null,
      messages: [],
    });

    const compact = createCompactSession(set, get);
    await compact('session-other');

    expect(mockCompactSession).toHaveBeenCalledWith(
      'session-other',
      expect.any(Object),
      undefined,
    );
    // NÃO deve chamar set (sessão alvo != ativa)
    expect(set).not.toHaveBeenCalled();
  });
});
