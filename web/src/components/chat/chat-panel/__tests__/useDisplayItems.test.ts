/**
 * @vitest-environment happy-dom
 *
 * Testes do hook useDisplayItems:
 * - visibleMessages: filtragem (system, streaming, vazio, duplicata)
 * - displayItems: agrupamento tool-only, merge de toolSteps, streaming sentinel
 * - compactionDividerIndex: posição do divider entre compactados/não-compactados
 * - lastTodoMessageId: última mensagem com todowrite step
 * - toolCallCount: contagem total de tool calls
 * - lastUserMessage: conteúdo da última mensagem do user
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

// ── Mutable mock state ──
const mockStoreState = vi.hoisted(() => ({
  messages: [] as any[],
  isStreaming: false,
}));

const mockHasTodoWriteStep = vi.hoisted(() => vi.fn((_steps?: any) => false));

// ── Mocks ──
vi.mock('@/store/chatStore', () => ({
  useChatStore: (selector: any) => selector(mockStoreState),
}));

vi.mock('../../ToolDetails', () => ({
  hasTodoWriteStep: (...args: any[]) => mockHasTodoWriteStep(...args),
}));

// ── Import after mocks ──
import { useDisplayItems } from '../useDisplayItems';

// ── Helpers ──
let msgCounter = 0;

function mkMsg(overrides: Partial<{
  id: string;
  role: string;
  content: string;
  timestamp: number;
  isStreaming: boolean;
  toolSteps: any[];
  thinkingContent: string;
  compacted: boolean;
  pendingQuestion: any;
  errorDetail: any;
  bookmarked: boolean;
}> = {}) {
  msgCounter++;
  return {
    id: overrides.id ?? `msg-${msgCounter}`,
    role: overrides.role ?? 'assistant',
    content: overrides.content ?? '',
    timestamp: overrides.timestamp ?? Date.now(),
    isStreaming: overrides.isStreaming ?? false,
    toolSteps: overrides.toolSteps,
    thinkingContent: overrides.thinkingContent,
    compacted: overrides.compacted,
    pendingQuestion: overrides.pendingQuestion,
    errorDetail: overrides.errorDetail,
    bookmarked: overrides.bookmarked,
  };
}

function mkToolStep(overrides: Partial<{
  id: string;
  toolName: string;
  status: string;
  args: any;
  result: any;
}> = {}) {
  msgCounter++;
  return {
    id: overrides.id ?? `step-${msgCounter}`,
    toolName: overrides.toolName ?? 'bash',
    status: overrides.status ?? 'done',
    args: overrides.args,
    result: overrides.result,
  };
}

// ── Setup ──
beforeEach(() => {
  msgCounter = 0;
  mockStoreState.messages = [];
  mockStoreState.isStreaming = false;
  mockHasTodoWriteStep.mockReset();
  mockHasTodoWriteStep.mockReturnValue(false);
});

// ════════════════════════════════════════════
// visibleMessages
// ════════════════════════════════════════════
describe('visibleMessages', () => {
  it('deve retornar lista vazia quando não há mensagens', () => {
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.visibleMessages).toEqual([]);
  });

  it('deve filtrar mensagens com role "system"', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'system', content: 'System prompt' }),
      mkMsg({ role: 'user', content: 'Olá' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.visibleMessages).toHaveLength(1);
    expect(result.current.visibleMessages[0].role).toBe('user');
  });

  it('deve filtrar mensagens com isStreaming=true', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'assistant', content: 'Parcial...', isStreaming: true }),
      mkMsg({ role: 'user', content: 'Pergunta' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.visibleMessages).toHaveLength(1);
    expect(result.current.visibleMessages[0].role).toBe('user');
  });

  it('deve filtrar mensagens com conteúdo vazio (content="" sem toolSteps/thinkingContent)', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'assistant', content: '' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.visibleMessages).toHaveLength(0);
  });

  it('deve manter mensagens com content não-vazio', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'assistant', content: 'Resposta completa' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.visibleMessages).toHaveLength(1);
    expect(result.current.visibleMessages[0].content).toBe('Resposta completa');
  });

  it('deve manter mensagens com toolSteps (mesmo sem content)', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'assistant', content: '', toolSteps: [mkToolStep()] }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.visibleMessages).toHaveLength(1);
  });

  it('deve manter mensagens com thinkingContent (mesmo sem content)', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'assistant', content: '', thinkingContent: 'Pensando...' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.visibleMessages).toHaveLength(1);
  });

  it('deve manter mensagens com errorDetail (mesmo sem content)', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'assistant', content: '', errorDetail: { message: 'Erro' } }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.visibleMessages).toHaveLength(1);
  });

  it('deve deduplicar por ID (manter apenas primeira ocorrência)', () => {
    const sharedId = 'dup-id';
    mockStoreState.messages = [
      mkMsg({ id: sharedId, role: 'user', content: 'Primeira' }),
      mkMsg({ id: sharedId, role: 'user', content: 'Duplicata' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.visibleMessages).toHaveLength(1);
    expect(result.current.visibleMessages[0].content).toBe('Primeira');
  });

  it('deve filtrar mensagem com content só whitespace', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'assistant', content: '   \n\t  ' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.visibleMessages).toHaveLength(0);
  });
});

// ════════════════════════════════════════════
// lastUserMessage
// ════════════════════════════════════════════
describe('lastUserMessage', () => {
  it('deve retornar conteúdo da última mensagem user', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'user', content: 'Primeira pergunta' }),
      mkMsg({ role: 'assistant', content: 'Resposta' }),
      mkMsg({ role: 'user', content: 'Segunda pergunta' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.lastUserMessage).toBe('Segunda pergunta');
  });

  it('deve retornar undefined quando não há mensagens user', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'assistant', content: 'Resposta solo' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.lastUserMessage).toBeUndefined();
  });

  it('deve ignorar mensagens assistant (buscar a user)', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'user', content: 'Pergunta real' }),
      mkMsg({ role: 'assistant', content: 'Resposta 1' }),
      mkMsg({ role: 'assistant', content: 'Resposta 2' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.lastUserMessage).toBe('Pergunta real');
  });
});

// ════════════════════════════════════════════
// displayItems
// ════════════════════════════════════════════
describe('displayItems', () => {
  it('deve criar items tipo "message" para mensagens normais', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'user', content: 'Oi' }),
      mkMsg({ role: 'assistant', content: 'Olá!' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.displayItems).toHaveLength(2);
    expect(result.current.displayItems[0].type).toBe('message');
    expect(result.current.displayItems[1].type).toBe('message');
  });

  it('deve agrupar tool-only assistant messages consecutivas em tool-group', () => {
    const step1 = mkToolStep({ toolName: 'bash' });
    const step2 = mkToolStep({ toolName: 'read' });
    mockStoreState.messages = [
      mkMsg({ role: 'user', content: 'Faz algo' }),
      mkMsg({ role: 'assistant', content: '', toolSteps: [step1] }),
      mkMsg({ role: 'assistant', content: '', toolSteps: [step2] }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    // user msg + tool-group (2 tool-only consecutive)
    expect(result.current.displayItems).toHaveLength(2);
    expect(result.current.displayItems[1].type).toBe('tool-group');
    if (result.current.displayItems[1].type === 'tool-group') {
      expect(result.current.displayItems[1].msgs).toHaveLength(2);
    }
  });

  it('deve criar "message" (não tool-group) para tool-only isolado', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'assistant', content: '', toolSteps: [mkToolStep()] }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.displayItems).toHaveLength(1);
    // Single tool-only flushes as message, not tool-group
    expect(result.current.displayItems[0].type).toBe('message');
  });

  it('deve mergear toolSteps do grupo na próxima assistant com texto', () => {
    const step1 = mkToolStep({ id: 'ts-1', toolName: 'bash' });
    const step2 = mkToolStep({ id: 'ts-2', toolName: 'read' });
    const step3 = mkToolStep({ id: 'ts-3', toolName: 'write' });
    mockStoreState.messages = [
      mkMsg({ role: 'user', content: 'Faz algo' }),
      // tool-only group
      mkMsg({ role: 'assistant', content: '', toolSteps: [step1] }),
      mkMsg({ role: 'assistant', content: '', toolSteps: [step2] }),
      // assistant with text → merges group steps
      mkMsg({ role: 'assistant', content: 'Pronto!', toolSteps: [step3] }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    // user + merged message
    expect(result.current.displayItems).toHaveLength(2);
    const merged = result.current.displayItems[1];
    expect(merged.type).toBe('message');
    if (merged.type === 'message') {
      expect(merged.msg.content).toBe('Pronto!');
      expect(merged.mergedToolSteps).toHaveLength(3);
      expect(merged.mergedToolSteps![0].id).toBe('ts-1');
      expect(merged.mergedToolSteps![1].id).toBe('ts-2');
      expect(merged.mergedToolSteps![2].id).toBe('ts-3');
    }
  });

  it('deve mergear thinkingContent do grupo na próxima assistant com texto', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'user', content: 'Pensa aí' }),
      mkMsg({ role: 'assistant', content: '', toolSteps: [mkToolStep()], thinkingContent: 'Parte 1' }),
      mkMsg({ role: 'assistant', content: '', toolSteps: [mkToolStep()], thinkingContent: 'Parte 2' }),
      mkMsg({ role: 'assistant', content: 'Resultado', thinkingContent: 'Parte 3' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.displayItems).toHaveLength(2);
    const merged = result.current.displayItems[1];
    if (merged.type === 'message') {
      expect(merged.mergedThinking).toBe('Parte 1\n\nParte 2\n\nParte 3');
    }
  });

  it('deve tratar user message após tool-group como flush (não merge)', () => {
    const step1 = mkToolStep();
    const step2 = mkToolStep();
    mockStoreState.messages = [
      mkMsg({ role: 'assistant', content: '', toolSteps: [step1] }),
      mkMsg({ role: 'assistant', content: '', toolSteps: [step2] }),
      mkMsg({ role: 'user', content: 'Interrupção' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    // tool-group (flushed) + user message
    expect(result.current.displayItems).toHaveLength(2);
    expect(result.current.displayItems[0].type).toBe('tool-group');
    expect(result.current.displayItems[1].type).toBe('message');
    if (result.current.displayItems[1].type === 'message') {
      expect(result.current.displayItems[1].msg.content).toBe('Interrupção');
    }
  });

  it('deve adicionar streaming sentinel quando isStreaming=true', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'user', content: 'Oi' }),
    ];
    mockStoreState.isStreaming = true;
    const { result } = renderHook(() => useDisplayItems());
    const last = result.current.displayItems[result.current.displayItems.length - 1];
    expect(last.type).toBe('streaming');
  });

  it('deve NÃO adicionar streaming sentinel quando isStreaming=false', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'user', content: 'Oi' }),
    ];
    mockStoreState.isStreaming = false;
    const { result } = renderHook(() => useDisplayItems());
    for (const item of result.current.displayItems) {
      expect(item.type).not.toBe('streaming');
    }
  });

  it('tool-only com campo legado pendingQuestion É tool-only (campo ignorado — questions derivam de toolSteps)', () => {
    // Após a migração, pendingQuestion no ChatMessage é legado.
    // A classificação tool-only agora usa deriveAnsweredQuestions(toolSteps).
    // Uma msg com pendingQuestion mas sem question steps respondidos → tool-only.
    mockStoreState.messages = [
      mkMsg({
        role: 'assistant',
        content: '',
        toolSteps: [mkToolStep()],
        pendingQuestion: { id: 'q1', text: 'Confirma?' },
      }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.displayItems).toHaveLength(1);
    // Sem question respondida nos toolSteps → classificado como tool-only (message, pois é 1 msg)
    expect(result.current.displayItems[0].type).toBe('message');
  });

  it('tool-only com question respondida NÃO é tool-only (derivado de toolSteps)', () => {
    mockStoreState.messages = [
      mkMsg({
        role: 'assistant',
        content: '',
        toolSteps: [mkToolStep({
          toolName: 'question',
          status: 'completed',
          args: { question: 'OK?', header: 'Confirma' },
          result: 'User answered: [["Sim"]]',
        })],
      }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.displayItems).toHaveLength(1);
    expect(result.current.displayItems[0].type).toBe('message');
  });
});

// ════════════════════════════════════════════
// compactionDividerIndex
// ════════════════════════════════════════════
describe('compactionDividerIndex', () => {
  it('deve retornar -1 quando não há compactados', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'user', content: 'A' }),
      mkMsg({ role: 'assistant', content: 'B' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.compactionDividerIndex).toBe(-1);
  });

  it('deve retornar índice do primeiro não-compactado após compactados', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'user', content: 'A', compacted: true }),
      mkMsg({ role: 'assistant', content: 'B', compacted: true }),
      mkMsg({ role: 'user', content: 'C' }),
      mkMsg({ role: 'assistant', content: 'D' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    // Items: [msg(A,compacted), msg(B,compacted), msg(C), msg(D)]
    // Divider should be at index 2 (first non-compacted after compacted)
    expect(result.current.compactionDividerIndex).toBe(2);
  });

  it('deve retornar -1 quando TODOS são compactados', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'user', content: 'A', compacted: true }),
      mkMsg({ role: 'assistant', content: 'B', compacted: true }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.compactionDividerIndex).toBe(-1);
  });

  it('deve funcionar com tool-group (todos msgs compactados)', () => {
    const step1 = mkToolStep();
    const step2 = mkToolStep();
    mockStoreState.messages = [
      // tool-group compactado (2 tool-only → group)
      mkMsg({ role: 'assistant', content: '', toolSteps: [step1], compacted: true }),
      mkMsg({ role: 'assistant', content: '', toolSteps: [step2], compacted: true }),
      // mensagem normal não-compactada
      mkMsg({ role: 'user', content: 'Depois' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    // Items: [tool-group(compacted), msg(user)]
    // tool-group is compacted (all msgs have compacted=true)
    // Divider at index 1
    expect(result.current.compactionDividerIndex).toBe(1);
  });
});

// ════════════════════════════════════════════
// lastTodoMessageId
// ════════════════════════════════════════════
describe('lastTodoMessageId', () => {
  it('deve retornar null quando não há todowrite steps', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'user', content: 'Oi' }),
      mkMsg({ role: 'assistant', content: 'Olá!' }),
    ];
    mockHasTodoWriteStep.mockReturnValue(false);
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.lastTodoMessageId).toBeNull();
  });

  it('deve retornar ID da última mensagem com todowrite step', () => {
    const step1 = mkToolStep({ toolName: 'todowrite' });
    const step2 = mkToolStep({ toolName: 'bash' });
    const msg1 = mkMsg({ id: 'todo-msg', role: 'assistant', content: 'Feito', toolSteps: [step1] });
    const msg2 = mkMsg({ id: 'other-msg', role: 'assistant', content: 'Outro', toolSteps: [step2] });
    mockStoreState.messages = [
      mkMsg({ role: 'user', content: 'Faz todo' }),
      msg1,
      msg2,
    ];
    // hasTodoWriteStep retorna true só para steps do msg1
    mockHasTodoWriteStep.mockImplementation((steps: any) => {
      if (!steps) return false;
      return steps.some((s: any) => s.toolName === 'todowrite');
    });
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.lastTodoMessageId).toBe('todo-msg');
  });

  it('deve funcionar com tool-group (retorna primeiro msg.id do grupo)', () => {
    const step1 = mkToolStep({ toolName: 'todowrite' });
    const step2 = mkToolStep({ toolName: 'read' });
    const groupMsg1 = mkMsg({ id: 'group-first', role: 'assistant', content: '', toolSteps: [step1] });
    const groupMsg2 = mkMsg({ id: 'group-second', role: 'assistant', content: '', toolSteps: [step2] });
    mockStoreState.messages = [
      mkMsg({ role: 'user', content: 'Faz todo' }),
      groupMsg1,
      groupMsg2,
    ];
    // O hook itera de trás pra frente nos displayItems.
    // O tool-group tem msgs = [groupMsg1, groupMsg2].
    // hasTodoWriteStep é chamado para cada msg do grupo → retorna true pro groupMsg1
    mockHasTodoWriteStep.mockImplementation((steps: any) => {
      if (!steps) return false;
      return steps.some((s: any) => s.toolName === 'todowrite');
    });
    const { result } = renderHook(() => useDisplayItems());
    // Deve retornar o id do primeiro msg do grupo (item.msgs[0].id)
    expect(result.current.lastTodoMessageId).toBe('group-first');
  });
});

// ════════════════════════════════════════════
// toolCallCount
// ════════════════════════════════════════════
describe('toolCallCount', () => {
  it('deve retornar 0 quando não há toolSteps', () => {
    mockStoreState.messages = [
      mkMsg({ role: 'user', content: 'Oi' }),
      mkMsg({ role: 'assistant', content: 'Olá!' }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    expect(result.current.toolCallCount).toBe(0);
  });

  it('deve somar toolSteps de todas as mensagens (inclusive system/filtered)', () => {
    mockStoreState.messages = [
      // system → filtrada do visibleMessages mas toolCallCount conta messages (raw)
      mkMsg({ role: 'system', content: 'System', toolSteps: [mkToolStep(), mkToolStep()] }),
      mkMsg({ role: 'user', content: 'Faz algo' }),
      mkMsg({ role: 'assistant', content: 'Feito', toolSteps: [mkToolStep()] }),
      mkMsg({ role: 'assistant', content: '', toolSteps: [mkToolStep(), mkToolStep(), mkToolStep()] }),
    ];
    const { result } = renderHook(() => useDisplayItems());
    // 2 (system) + 0 (user) + 1 (assistant) + 3 (assistant) = 6
    expect(result.current.toolCallCount).toBe(6);
  });
});
