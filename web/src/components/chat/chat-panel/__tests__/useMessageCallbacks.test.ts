/**
 * @vitest-environment happy-dom
 *
 * Testes do hook useMessageCallbacks:
 * - handleReply / handleClearReply
 * - handleBookmark (toggle)
 * - handleRegenerate (busca último user msg)
 * - handleDeleteMessage (com/sem activeSessionId)
 * - handleSendMessage (com/sem attachments)
 * - handleAuthRetry (busca último user msg antes do erro)
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';

// ── vi.hoisted: mutable state available inside vi.mock factories ──────
const { mockStoreState } = vi.hoisted(() => {
  const mockStoreState = {
    messages: [] as Array<{
      id: string;
      role: 'user' | 'assistant';
      content: string;
      bookmarked?: boolean;
    }>,
    activeSessionId: 'session-1' as string | null,
    setReplyingTo: vi.fn(),
    sendMessage: vi.fn(),
    updateMessage: vi.fn(),
    deleteMessage: vi.fn(),
  };

  return { mockStoreState };
});

// ── Chat store mock (selector-based) ──────────────────────────────────
vi.mock('@/store/chatStore', () => {
  const useChatStore = (selector: (s: typeof mockStoreState) => unknown) =>
    selector(mockStoreState);
  useChatStore.getState = () => mockStoreState;
  return { useChatStore };
});

// ── Import after mocks ────────────────────────────────────────────────
import { useMessageCallbacks } from '../useMessageCallbacks';

// ── Helpers ───────────────────────────────────────────────────────────

function resetMocks() {
  mockStoreState.messages = [];
  mockStoreState.activeSessionId = 'session-1';
  mockStoreState.setReplyingTo = vi.fn();
  mockStoreState.sendMessage = vi.fn();
  mockStoreState.updateMessage = vi.fn();
  mockStoreState.deleteMessage = vi.fn();
}

// ── Tests ─────────────────────────────────────────────────────────────

describe('useMessageCallbacks', () => {
  beforeEach(() => {
    resetMocks();
    vi.clearAllMocks();
  });

  // ═══════════════════════════════════════════════════════════════════
  // handleReply
  // ═══════════════════════════════════════════════════════════════════

  describe('handleReply', () => {
    it('deve chamar setReplyingTo com a referência', () => {
      const { result } = renderHook(() => useMessageCallbacks());

      const ref = { messageId: 'msg-1', content: 'Olá!', role: 'user' as const };

      act(() => {
        result.current.handleReply(ref);
      });

      expect(mockStoreState.setReplyingTo).toHaveBeenCalledWith(ref);
      expect(mockStoreState.setReplyingTo).toHaveBeenCalledTimes(1);
    });

    it('handleClearReply deve chamar setReplyingTo(null)', () => {
      const { result } = renderHook(() => useMessageCallbacks());

      act(() => {
        result.current.handleClearReply();
      });

      expect(mockStoreState.setReplyingTo).toHaveBeenCalledWith(null);
      expect(mockStoreState.setReplyingTo).toHaveBeenCalledTimes(1);
    });
  });

  // ═══════════════════════════════════════════════════════════════════
  // handleBookmark
  // ═══════════════════════════════════════════════════════════════════

  describe('handleBookmark', () => {
    it('deve toggle bookmarked de false para true', () => {
      mockStoreState.messages = [
        { id: 'msg-1', role: 'assistant', content: 'Resposta', bookmarked: false },
      ];

      const { result } = renderHook(() => useMessageCallbacks());

      act(() => {
        result.current.handleBookmark('msg-1');
      });

      expect(mockStoreState.updateMessage).toHaveBeenCalledWith('msg-1', { bookmarked: true });
    });

    it('deve toggle bookmarked de true para false', () => {
      mockStoreState.messages = [
        { id: 'msg-1', role: 'assistant', content: 'Resposta', bookmarked: true },
      ];

      const { result } = renderHook(() => useMessageCallbacks());

      act(() => {
        result.current.handleBookmark('msg-1');
      });

      expect(mockStoreState.updateMessage).toHaveBeenCalledWith('msg-1', { bookmarked: false });
    });

    it('deve fazer noop quando messageId não encontrado', () => {
      mockStoreState.messages = [
        { id: 'msg-1', role: 'assistant', content: 'Resposta', bookmarked: false },
      ];

      const { result } = renderHook(() => useMessageCallbacks());

      act(() => {
        result.current.handleBookmark('msg-inexistente');
      });

      expect(mockStoreState.updateMessage).not.toHaveBeenCalled();
    });
  });

  // ═══════════════════════════════════════════════════════════════════
  // handleRegenerate
  // ═══════════════════════════════════════════════════════════════════

  describe('handleRegenerate', () => {
    it('deve enviar conteúdo da última mensagem user anterior ao messageId', () => {
      mockStoreState.messages = [
        { id: 'msg-1', role: 'user', content: 'Pergunta original' },
        { id: 'msg-2', role: 'assistant', content: 'Resposta ruim' },
      ];

      const { result } = renderHook(() => useMessageCallbacks());

      act(() => {
        result.current.handleRegenerate('msg-2');
      });

      expect(mockStoreState.sendMessage).toHaveBeenCalledWith('Pergunta original');
      expect(mockStoreState.sendMessage).toHaveBeenCalledTimes(1);
    });

    it('deve fazer noop quando messageId não encontrado', () => {
      mockStoreState.messages = [
        { id: 'msg-1', role: 'user', content: 'Pergunta' },
        { id: 'msg-2', role: 'assistant', content: 'Resposta' },
      ];

      const { result } = renderHook(() => useMessageCallbacks());

      act(() => {
        result.current.handleRegenerate('msg-inexistente');
      });

      expect(mockStoreState.sendMessage).not.toHaveBeenCalled();
    });

    it('deve fazer noop quando não há user message antes do messageId', () => {
      mockStoreState.messages = [
        { id: 'msg-1', role: 'assistant', content: 'Resposta sem pergunta' },
      ];

      const { result } = renderHook(() => useMessageCallbacks());

      act(() => {
        result.current.handleRegenerate('msg-1');
      });

      expect(mockStoreState.sendMessage).not.toHaveBeenCalled();
    });

    it('deve encontrar a user message mais próxima, não a primeira', () => {
      mockStoreState.messages = [
        { id: 'msg-1', role: 'user', content: 'Primeira pergunta' },
        { id: 'msg-2', role: 'assistant', content: 'Primeira resposta' },
        { id: 'msg-3', role: 'user', content: 'Segunda pergunta' },
        { id: 'msg-4', role: 'assistant', content: 'Segunda resposta' },
      ];

      const { result } = renderHook(() => useMessageCallbacks());

      act(() => {
        result.current.handleRegenerate('msg-4');
      });

      expect(mockStoreState.sendMessage).toHaveBeenCalledWith('Segunda pergunta');
    });
  });

  // ═══════════════════════════════════════════════════════════════════
  // handleDeleteMessage
  // ═══════════════════════════════════════════════════════════════════

  describe('handleDeleteMessage', () => {
    it('deve chamar deleteMessage com activeSessionId e messageId', () => {
      mockStoreState.activeSessionId = 'session-42';

      const { result } = renderHook(() => useMessageCallbacks());

      act(() => {
        result.current.handleDeleteMessage('msg-1');
      });

      expect(mockStoreState.deleteMessage).toHaveBeenCalledWith('session-42', 'msg-1');
      expect(mockStoreState.deleteMessage).toHaveBeenCalledTimes(1);
    });

    it('deve fazer noop quando activeSessionId é null', () => {
      mockStoreState.activeSessionId = null;

      const { result } = renderHook(() => useMessageCallbacks());

      act(() => {
        result.current.handleDeleteMessage('msg-1');
      });

      expect(mockStoreState.deleteMessage).not.toHaveBeenCalled();
    });
  });

  // ═══════════════════════════════════════════════════════════════════
  // handleSendMessage
  // ═══════════════════════════════════════════════════════════════════

  describe('handleSendMessage', () => {
    it('deve chamar sendMessage com content', () => {
      const { result } = renderHook(() => useMessageCallbacks());

      act(() => {
        result.current.handleSendMessage('Olá mundo');
      });

      expect(mockStoreState.sendMessage).toHaveBeenCalledWith('Olá mundo', undefined);
    });

    it('deve chamar sendMessage com content e attachments', () => {
      const { result } = renderHook(() => useMessageCallbacks());

      const attachments = [
        { id: 'file-1', name: 'foto.png', size: 1024, type: 'image/png' },
        { id: 'file-2', name: 'doc.pdf', size: 2048, type: 'application/pdf' },
      ];

      act(() => {
        result.current.handleSendMessage('Veja os arquivos', attachments);
      });

      expect(mockStoreState.sendMessage).toHaveBeenCalledWith('Veja os arquivos', attachments);
    });
  });

  // ═══════════════════════════════════════════════════════════════════
  // handleAuthRetry
  // ═══════════════════════════════════════════════════════════════════

  describe('handleAuthRetry', () => {
    it('deve enviar conteúdo da última mensagem user anterior ao erro', () => {
      mockStoreState.messages = [
        { id: 'msg-1', role: 'user', content: 'Me ajuda com X' },
        { id: 'msg-2', role: 'assistant', content: 'Erro de autenticação' },
      ];

      const { result } = renderHook(() => useMessageCallbacks());

      act(() => {
        result.current.handleAuthRetry('msg-2');
      });

      expect(mockStoreState.sendMessage).toHaveBeenCalledWith('Me ajuda com X');
      expect(mockStoreState.sendMessage).toHaveBeenCalledTimes(1);
    });

    it('deve fazer noop quando messageId não encontrado', () => {
      mockStoreState.messages = [
        { id: 'msg-1', role: 'user', content: 'Pergunta' },
      ];

      const { result } = renderHook(() => useMessageCallbacks());

      act(() => {
        result.current.handleAuthRetry('msg-fantasma');
      });

      expect(mockStoreState.sendMessage).not.toHaveBeenCalled();
    });

    it('deve fazer noop quando não há user message antes do erro', () => {
      mockStoreState.messages = [
        { id: 'msg-1', role: 'assistant', content: 'Erro de auth sem pergunta prévia' },
      ];

      const { result } = renderHook(() => useMessageCallbacks());

      act(() => {
        result.current.handleAuthRetry('msg-1');
      });

      expect(mockStoreState.sendMessage).not.toHaveBeenCalled();
    });

    it('deve encontrar a user message mais próxima antes do erro', () => {
      mockStoreState.messages = [
        { id: 'msg-1', role: 'user', content: 'Primeira' },
        { id: 'msg-2', role: 'assistant', content: 'OK' },
        { id: 'msg-3', role: 'user', content: 'Segunda' },
        { id: 'msg-4', role: 'assistant', content: 'Erro auth' },
      ];

      const { result } = renderHook(() => useMessageCallbacks());

      act(() => {
        result.current.handleAuthRetry('msg-4');
      });

      expect(mockStoreState.sendMessage).toHaveBeenCalledWith('Segunda');
    });
  });

  // ═══════════════════════════════════════════════════════════════════
  // Estabilidade de referências
  // ═══════════════════════════════════════════════════════════════════

  describe('estabilidade', () => {
    it('deve retornar funções estáveis entre re-renders (mesma referência)', () => {
      const { result, rerender } = renderHook(() => useMessageCallbacks());

      const first = {
        handleReply: result.current.handleReply,
        handleClearReply: result.current.handleClearReply,
        handleBookmark: result.current.handleBookmark,
        handleRegenerate: result.current.handleRegenerate,
        handleDeleteMessage: result.current.handleDeleteMessage,
        handleSendMessage: result.current.handleSendMessage,
        handleAuthRetry: result.current.handleAuthRetry,
      };

      rerender();

      expect(result.current.handleReply).toBe(first.handleReply);
      expect(result.current.handleClearReply).toBe(first.handleClearReply);
      expect(result.current.handleBookmark).toBe(first.handleBookmark);
      expect(result.current.handleRegenerate).toBe(first.handleRegenerate);
      expect(result.current.handleDeleteMessage).toBe(first.handleDeleteMessage);
      expect(result.current.handleSendMessage).toBe(first.handleSendMessage);
      expect(result.current.handleAuthRetry).toBe(first.handleAuthRetry);
    });
  });
});
