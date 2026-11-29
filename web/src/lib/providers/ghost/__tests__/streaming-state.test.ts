import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StreamingState } from '../streaming-state';

describe('StreamingState', () => {
  let state: StreamingState;

  beforeEach(() => {
    state = new StreamingState();
  });

  describe('cleanupSession', () => {
    it('deve limpar callbacks, messageIds, accumulators e partTypes', () => {
      const callbacks = { onTextDelta: vi.fn() };
      state.activeCallbacks.set('session-1', callbacks);
      state.activeMessageIds.set('session-1', 'msg-1');
      state.textAccumulators.set('msg-1', 'accumulated text');
      state.thinkingAccumulators.set('msg-1', 'thinking...');
      state.partTypes.set('part-1', 'text');
      state.userMessageIds.add('user-msg-1');

      state.cleanupSession('session-1');

      expect(state.activeCallbacks.has('session-1')).toBe(false);
      expect(state.activeMessageIds.has('session-1')).toBe(false);
      expect(state.textAccumulators.has('msg-1')).toBe(false);
      expect(state.thinkingAccumulators.has('msg-1')).toBe(false);
      expect(state.partTypes.size).toBe(0);
      expect(state.userMessageIds.size).toBe(0);
    });
  });

  describe('clearAll', () => {
    it('deve limpar todas as collections', () => {
      state.activeCallbacks.set('s1', {});
      state.activeMessageIds.set('s1', 'msg');
      state.userMessageIds.add('umsg');
      state.textAccumulators.set('msg', 'text');
      state.thinkingAccumulators.set('msg', 'think');
      state.partTypes.set('p', 'text');
      state.trackedChildSessionIds.add('child');
      state.pendingSubtasks.set('s1', { description: 'd', agent: 'a', parentMessageId: 'pm' });
      state.childSessionCounts.set('child', { messageCount: 1, toolCount: 2 });

      state.clearAll();

      expect(state.activeCallbacks.size).toBe(0);
      expect(state.activeMessageIds.size).toBe(0);
      expect(state.userMessageIds.size).toBe(0);
      expect(state.textAccumulators.size).toBe(0);
      expect(state.thinkingAccumulators.size).toBe(0);
      expect(state.partTypes.size).toBe(0);
      expect(state.trackedChildSessionIds.size).toBe(0);
      expect(state.pendingSubtasks.size).toBe(0);
      expect(state.childSessionCounts.size).toBe(0);
    });
  });

  describe('enforceGuards', () => {
    it('deve evictar entries quando activeCallbacks excede limite', () => {
      // Adicionar 60 callbacks (limite é 50)
      for (let i = 0; i < 60; i++) {
        state.activeCallbacks.set(`session-${i}`, {});
      }
      expect(state.activeCallbacks.size).toBe(60);

      state.enforceGuards();

      expect(state.activeCallbacks.size).toBe(50);
      // As primeiras 10 devem ter sido removidas (FIFO)
      expect(state.activeCallbacks.has('session-0')).toBe(false);
      expect(state.activeCallbacks.has('session-9')).toBe(false);
      // As últimas devem permanecer
      expect(state.activeCallbacks.has('session-59')).toBe(true);
    });

    it('deve evictar entries quando textAccumulators excede limite', () => {
      for (let i = 0; i < 120; i++) {
        state.textAccumulators.set(`msg-${i}`, 'text');
      }

      state.enforceGuards();

      expect(state.textAccumulators.size).toBe(100);
    });

    it('deve evictar entries de Sets (userMessageIds)', () => {
      for (let i = 0; i < 600; i++) {
        state.userMessageIds.add(`msg-${i}`);
      }

      state.enforceGuards();

      expect(state.userMessageIds.size).toBe(500);
    });

    it('não deve alterar nada quando dentro dos limites', () => {
      state.activeCallbacks.set('s1', {});
      state.activeCallbacks.set('s2', {});
      state.textAccumulators.set('m1', 'text');

      state.enforceGuards();

      expect(state.activeCallbacks.size).toBe(2);
      expect(state.textAccumulators.size).toBe(1);
    });
  });
});
