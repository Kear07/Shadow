import { describe, it, expect, beforeEach } from 'vitest';
import { classifySSEEvent, useDebugStore } from '@/store/debugStore';
import { useSettingsStore } from '@/store/settingsStore';

// ─── push() gate via enableDebugPanel ─────────────────────────────────

describe('debugStore.push — gate via settingsStore.enableDebugPanel', () => {
  beforeEach(() => {
    useDebugStore.setState({ events: [], nextId: 1 });
  });

  it('push() adiciona evento quando enableDebugPanel está ativo', () => {
    useSettingsStore.setState({ enableDebugPanel: true });
    useDebugStore.getState().push('sse', 'test.event', 'teste');
    expect(useDebugStore.getState().events).toHaveLength(1);
    expect(useDebugStore.getState().events[0].summary).toBe('teste');
  });

  it('push() continua funcionando sem gate direto (gate fica no call site)', () => {
    // O debugStore.push() em si não checa enableDebugPanel —
    // o gate fica em event-handlers.ts. O push() sempre adiciona se chamado.
    useSettingsStore.setState({ enableDebugPanel: false });
    useDebugStore.getState().push('sse', 'test.event', 'teste');
    expect(useDebugStore.getState().events).toHaveLength(1);
  });

  it('push() faz dedup de eventos duplicados dentro de 100ms', () => {
    useDebugStore.getState().push('sse', 'same.type', 'same summary');
    useDebugStore.getState().push('sse', 'same.type', 'same summary');
    expect(useDebugStore.getState().events).toHaveLength(1);
  });

  it('push() respeita MAX_EVENTS (500) com trim', () => {
    for (let i = 0; i < 510; i++) {
      useDebugStore.getState().push('sse', `event.${i}`, `Evento ${i}`);
    }
    expect(useDebugStore.getState().events.length).toBeLessThanOrEqual(500);
  });
});

describe('classifySSEEvent', () => {
  // ─── message.part.updated — text ────────────────────────────────────
  it('classifies text delta', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'text' },
      delta: 'Hello world',
    });
    expect(result.kind).toBe('stream');
    expect(result.summary).toContain('text:');
    expect(result.summary).toContain('Hello world');
  });

  it('truncates long text delta at 80 chars', () => {
    const longDelta = 'x'.repeat(100);
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'text' },
      delta: longDelta,
    });
    expect(result.kind).toBe('stream');
    expect(result.summary).toContain('…');
    expect(result.summary.length).toBeLessThan(100);
  });

  it('handles empty text delta', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'text' },
      delta: '',
    });
    expect(result.summary).toContain('(empty delta)');
  });

  it('handles missing delta for text', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'text' },
    });
    expect(result.summary).toContain('(empty delta)');
  });

  // ─── message.part.updated — reasoning ───────────────────────────────
  it('classifies reasoning delta', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'reasoning' },
      delta: 'Thinking about...',
    });
    expect(result.kind).toBe('stream');
    expect(result.summary).toContain('reasoning:');
    expect(result.summary).toContain('Thinking about...');
  });

  it('truncates long reasoning delta', () => {
    const longDelta = 'r'.repeat(100);
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'reasoning' },
      delta: longDelta,
    });
    expect(result.summary).toContain('…');
  });

  it('handles empty reasoning delta', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'reasoning' },
      delta: '',
    });
    expect(result.summary).toContain('(empty delta)');
  });

  // ─── message.part.updated — tool ────────────────────────────────────
  it('classifies tool part', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'tool', toolName: 'bash', state: 'running' },
    });
    expect(result.kind).toBe('tool');
    expect(result.summary).toContain('bash');
    expect(result.summary).toContain('running');
  });

  it('shows tool error in summary', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'tool', toolName: 'grep', state: 'error', error: 'not found' },
    });
    expect(result.kind).toBe('tool');
    expect(result.summary).toContain('ERROR');
    expect(result.summary).toContain('not found');
  });

  it('uses fallback ? for missing tool fields', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'tool' },
    });
    expect(result.kind).toBe('tool');
    expect(result.summary).toContain('?');
  });

  it('uses part.tool as fallback name', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'tool', tool: 'read', status: 'done' },
    });
    expect(result.summary).toContain('read');
    expect(result.summary).toContain('done');
  });

  // ─── message.part.updated — step-start ──────────────────────────────
  it('classifies step-start', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'step-start' },
    });
    expect(result.kind).toBe('lifecycle');
    expect(result.summary).toContain('step-start');
  });

  // ─── message.part.updated — step-finish ─────────────────────────────
  it('classifies step-finish with reason', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'step-finish', reason: 'end_turn' },
    });
    expect(result.kind).toBe('lifecycle');
    expect(result.summary).toContain('end_turn');
  });

  it('classifies step-finish with finishReason fallback', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'step-finish', finishReason: 'tool_use' },
    });
    expect(result.summary).toContain('tool_use');
  });

  it('classifies step-finish with unknown reason', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'step-finish' },
    });
    expect(result.summary).toContain('?');
  });

  // ─── message.part.updated — subtask ─────────────────────────────────
  it('classifies subtask', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'subtask', title: 'Running tests' },
    });
    expect(result.kind).toBe('lifecycle');
    expect(result.summary).toContain('Running tests');
  });

  it('classifies subtask with missing title', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'subtask' },
    });
    expect(result.summary).toContain('?');
  });

  // ─── message.part.updated — file ────────────────────────────────────
  it('classifies file part', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'file', path: '/src/index.ts' },
    });
    expect(result.kind).toBe('info');
    expect(result.summary).toContain('/src/index.ts');
  });

  it('classifies file part missing path', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'file' },
    });
    expect(result.summary).toContain('?');
  });

  // ─── message.part.updated — unknown part type ───────────────────────
  it('classifies unknown part type as sse', () => {
    const result = classifySSEEvent('message.part.updated', {
      part: { type: 'something_new' },
    });
    expect(result.kind).toBe('sse');
    expect(result.summary).toContain('something_new');
  });

  // ─── message.part.updated — no part ─────────────────────────────────
  it('handles missing part in message.part.updated', () => {
    const result = classifySSEEvent('message.part.updated', {});
    expect(result.kind).toBe('sse');
    expect(result.summary).toContain('no part');
  });

  // ─── message.updated ────────────────────────────────────────────────
  it('classifies message.updated with error', () => {
    const result = classifySSEEvent('message.updated', {
      info: { error: 'context overflow' },
    });
    expect(result.kind).toBe('error');
    expect(result.summary).toContain('context overflow');
  });

  it('classifies message.updated with finish reason', () => {
    const result = classifySSEEvent('message.updated', {
      info: { finish: 'end_turn' },
    });
    expect(result.kind).toBe('info');
    expect(result.summary).toContain('end_turn');
  });

  it('classifies message.updated with finishReason fallback', () => {
    const result = classifySSEEvent('message.updated', {
      info: { finishReason: 'stop' },
    });
    expect(result.summary).toContain('stop');
  });

  it('classifies message.updated with no info', () => {
    const result = classifySSEEvent('message.updated', {});
    expect(result.kind).toBe('info');
    expect(result.summary).toContain('n/a');
  });

  // ─── Session lifecycle ──────────────────────────────────────────────
  it('classifies session.busy', () => {
    const result = classifySSEEvent('session.busy', {});
    expect(result.kind).toBe('lifecycle');
    expect(result.summary).toContain('busy');
  });

  it('classifies session.idle', () => {
    const result = classifySSEEvent('session.idle', {});
    expect(result.kind).toBe('lifecycle');
    expect(result.summary).toContain('idle');
  });

  it('classifies session.created with title', () => {
    const result = classifySSEEvent('session.created', {
      info: { title: 'New Chat' },
    });
    expect(result.kind).toBe('lifecycle');
    expect(result.summary).toContain('New Chat');
  });

  it('classifies session.created with id fallback', () => {
    const result = classifySSEEvent('session.created', {
      info: { id: 'abc-123' },
    });
    expect(result.summary).toContain('abc-123');
  });

  it('classifies session.created with no info', () => {
    const result = classifySSEEvent('session.created', {});
    expect(result.summary).toContain('?');
  });

  it('classifies session.compacted', () => {
    const result = classifySSEEvent('session.compacted', {
      originalTokens: 10000,
      newTokens: 5000,
    });
    expect(result.kind).toBe('lifecycle');
    expect(result.summary).toContain('10000');
    expect(result.summary).toContain('5000');
  });

  it('classifies session.compacted with missing tokens', () => {
    const result = classifySSEEvent('session.compacted', {});
    expect(result.summary).toContain('?');
  });

  it('classifies session.context', () => {
    const result = classifySSEEvent('session.context', {
      estimatedTokens: 8000,
      contextLimit: 128000,
    });
    expect(result.kind).toBe('info');
    expect(result.summary).toContain('8000');
    expect(result.summary).toContain('128000');
  });

  // ─── Errors ─────────────────────────────────────────────────────────
  it('classifies "error" type', () => {
    const result = classifySSEEvent('error', { error: 'something broke' });
    expect(result.kind).toBe('error');
    expect(result.summary).toContain('something broke');
  });

  it('classifies "session.error" type', () => {
    const result = classifySSEEvent('session.error', { error: 'timeout' });
    expect(result.kind).toBe('error');
    expect(result.summary).toContain('timeout');
  });

  it('uses JSON.stringify when no error field on error type', () => {
    const result = classifySSEEvent('error', { code: 500 });
    expect(result.kind).toBe('error');
    expect(result.summary).toContain('500');
  });

  // ─── Permission / Question ──────────────────────────────────────────
  it('classifies permission.asked', () => {
    const result = classifySSEEvent('permission.asked', {});
    expect(result.kind).toBe('info');
    expect(result.summary).toContain('permission asked');
  });

  it('classifies question.asked', () => {
    const result = classifySSEEvent('question.asked', {});
    expect(result.kind).toBe('info');
    expect(result.summary).toContain('question asked');
  });

  it('classifies question.replied', () => {
    const result = classifySSEEvent('question.replied', {});
    expect(result.kind).toBe('info');
    expect(result.summary).toBe('question.replied');
  });

  it('classifies question.rejected', () => {
    const result = classifySSEEvent('question.rejected', {});
    expect(result.kind).toBe('info');
    expect(result.summary).toBe('question.rejected');
  });

  // ─── Plans ──────────────────────────────────────────────────────────
  it('classifies plan.created', () => {
    const result = classifySSEEvent('plan.created', {});
    expect(result).toEqual({ kind: 'info', summary: 'plan.created' });
  });

  it('classifies plan.updated', () => {
    const result = classifySSEEvent('plan.updated', {});
    expect(result).toEqual({ kind: 'info', summary: 'plan.updated' });
  });

  it('classifies plan.deleted', () => {
    const result = classifySSEEvent('plan.deleted', {});
    expect(result).toEqual({ kind: 'info', summary: 'plan.deleted' });
  });

  // ─── Todolist ───────────────────────────────────────────────────────────
  it('classifies todo.updated', () => {
    const result = classifySSEEvent('todo.updated', {});
    expect(result.kind).toBe('info');
    expect(result.summary).toBe('todo updated');
  });

  // ─── Feature Flags ──────────────────────────────────────────────────
  it('classifies flags.updated with flag count (object payload)', () => {
    const result = classifySSEEvent('flags.updated', {
      flags: {
        enable_mcp: { value: 'true', variant: 'REMOTE' },
        max_tokens: { value: '4096', variant: 'REMOTE' },
      },
    });
    expect(result.kind).toBe('info');
    expect(result.summary).toBe('flags updated (2 flags)');
  });

  it('classifies flags.updated with empty flags object', () => {
    const result = classifySSEEvent('flags.updated', { flags: {} });
    expect(result.kind).toBe('info');
    expect(result.summary).toBe('flags updated (0 flags)');
  });

  it('classifies flags.updated with missing flags field', () => {
    const result = classifySSEEvent('flags.updated', {});
    expect(result.kind).toBe('info');
    expect(result.summary).toBe('flags updated (? flags)');
  });

  // ─── Debug ──────────────────────────────────────────────────────────
  it('classifies debug.http', () => {
    const result = classifySSEEvent('debug.http', {});
    expect(result.kind).toBe('sse');
    expect(result.summary).toContain('debug.http');
  });

  it('classifies debug.tool_error', () => {
    const result = classifySSEEvent('debug.tool_error', {
      tool: 'bash',
      error: 'exit code 1',
      argsLen: 42,
      argsTail: 'echo hello',
    });
    expect(result.kind).toBe('error');
    expect(result.summary).toContain('🔴 TOOL ERROR');
    expect(result.summary).toContain('bash');
    expect(result.summary).toContain('exit code 1');
    expect(result.summary).toContain('argsLen=42');
    expect(result.summary).toContain('echo hello');
  });

  it('debug.tool_error truncates long argsTail', () => {
    const longTail = 'a'.repeat(100);
    const result = classifySSEEvent('debug.tool_error', {
      tool: 'write',
      error: 'fail',
      argsLen: 200,
      argsTail: longTail,
    });
    expect(result.summary).toContain('…');
  });

  it('debug.tool_error handles missing fields', () => {
    const result = classifySSEEvent('debug.tool_error', {});
    expect(result.kind).toBe('error');
    expect(result.summary).toContain('?');
    expect(result.summary).toContain('unknown error');
  });

  it('debug.tool_error handles empty argsTail', () => {
    const result = classifySSEEvent('debug.tool_error', {
      tool: 'read',
      error: 'fail',
      argsLen: 10,
      argsTail: '',
    });
    // Empty argsTail should not add "args:" suffix
    expect(result.summary).not.toContain('args:');
  });

  // ─── Unknown / default ─────────────────────────────────────────────
  it('classifies unknown event type as sse', () => {
    const result = classifySSEEvent('something.new', {});
    expect(result.kind).toBe('sse');
    expect(result.summary).toBe('something.new');
  });

  it('classifies another unknown type', () => {
    const result = classifySSEEvent('custom.event', { data: true });
    expect(result.kind).toBe('sse');
    expect(result.summary).toBe('custom.event');
  });
});

describe('classifySSEEvent — SDK provider events', () => {
  it('classifica debug.provider_route com route sdk', () => {
    const result = classifySSEEvent('debug.provider_route', {
      route: 'sdk',
      providerID: 'copilot-sdk',
      modelID: 'claude-opus-4.6',
      providerName: 'GitHub Copilot (SDK)',
      variant: 'high',
    });
    expect(result.kind).toBe('lifecycle');
    expect(result.summary).toContain('🔌');
    expect(result.summary).toContain('sdk');
    expect(result.summary).toContain('copilot-sdk');
    expect(result.summary).toContain('[high]');
  });

  it('classifica debug.provider_route com route http', () => {
    const result = classifySSEEvent('debug.provider_route', {
      route: 'http',
      providerID: 'github-copilot',
      modelID: 'gpt-4o',
      providerName: 'GitHub Copilot',
    });
    expect(result.kind).toBe('lifecycle');
    expect(result.summary).toContain('🌐');
    expect(result.summary).toContain('http');
  });

  it('classifica debug.provider_route com route hubai', () => {
    const result = classifySSEEvent('debug.provider_route', {
      route: 'hubai',
      providerID: 'hubai',
      modelID: 'agent-1',
      providerName: 'HubAI',
    });
    expect(result.summary).toContain('🌐');
  });

  it('message.updated inclui providerID', () => {
    const result = classifySSEEvent('message.updated', {
      info: { finish: 'stop', providerId: 'copilot-sdk' },
    });
    expect(result.summary).toContain('[copilot-sdk]');
  });

  it('message.updated sem providerId não mostra tag', () => {
    const result = classifySSEEvent('message.updated', {
      info: { finish: 'stop' },
    });
    expect(result.summary).not.toContain('[');
  });
});
