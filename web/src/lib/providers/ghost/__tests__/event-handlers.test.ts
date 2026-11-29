/**
 * Testes do handleSSEEvent — roteamento de eventos SSE (foco no caso mcp.status).
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { ChildSessionInfo } from '@shadow/shared';

// ─── Mocks dos stores ──────────────────────────────────────────────

const mockHandleStatusEvent = vi.fn();

vi.mock('@/store/mcpStore', () => ({
  useMCPStore: {
    getState: () => ({ handleStatusEvent: mockHandleStatusEvent }),
  },
}));

vi.mock('@/store/plansStore', () => ({
  usePlansStore: { getState: () => ({ fetchPlans: vi.fn() }) },
}));

vi.mock('@/store/skillsStore', () => ({
  useSkillsStore: { getState: () => ({ fetchSkills: vi.fn() }) },
}));

vi.mock('@/store/connectionStore', () => ({
  useConnectionStore: { getState: () => ({ onHeartbeat: vi.fn() }) },
}));

vi.mock('@/store/debugStore', () => ({
  useDebugStore: { getState: () => ({ push: vi.fn() }) },
  classifySSEEvent: () => ({ kind: 'info' as const, summary: 'test' }),
}));

import { handleSSEEvent } from '../event-handlers';
import { StreamingState } from '../streaming-state';
import type { GhostProviderConfig, SSEEvent } from '../types';

// ─── Setup ─────────────────────────────────────────────────────────

const config: GhostProviderConfig = {
  baseUrl: 'http://127.0.0.1:4070',
  directory: '.',
  model: { providerID: 'github-copilot', modelID: 'claude-sonnet-4.6' },
};

const getHeaders = () => ({ 'x-test': 'true' });

let state: StreamingState;

beforeEach(() => {
  vi.clearAllMocks();
  state = new StreamingState();
});

// ─── Tests ─────────────────────────────────────────────────────────

describe('handleSSEEvent — mcp.status', () => {
  it('chama handleStatusEvent quando payload tem key válida', () => {
    const event: SSEEvent = {
      type: 'mcp.status',
      properties: {
        key: 'my-mcp',
        status: 'connected',
        tools: 5,
      },
    };

    handleSSEEvent(event, state, config, getHeaders);

    expect(mockHandleStatusEvent).toHaveBeenCalledOnce();
    expect(mockHandleStatusEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'my-mcp',
        status: 'connected',
        tools: 5,
      }),
    );
  });

  it('repassa auth_url e error para handleStatusEvent', () => {
    const event: SSEEvent = {
      type: 'mcp.status',
      properties: {
        key: 'oauth-mcp',
        status: 'auth_required',
        error: 'token expired',
        auth_url: 'https://auth.example.com/authorize',
      },
    };

    handleSSEEvent(event, state, config, getHeaders);

    expect(mockHandleStatusEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'oauth-mcp',
        status: 'auth_required',
        error: 'token expired',
        auth_url: 'https://auth.example.com/authorize',
      }),
    );
  });

  it('não chama handleStatusEvent quando key está ausente', () => {
    const event: SSEEvent = {
      type: 'mcp.status',
      properties: { status: 'connected' },
    };

    handleSSEEvent(event, state, config, getHeaders);

    expect(mockHandleStatusEvent).not.toHaveBeenCalled();
  });

  it('não chama handleStatusEvent quando properties é objeto vazio', () => {
    const event: SSEEvent = {
      type: 'mcp.status',
      properties: {},
    };

    handleSSEEvent(event, state, config, getHeaders);

    expect(mockHandleStatusEvent).not.toHaveBeenCalled();
  });
});

// ─── Helpers ───────────────────────────────────────────────────────

function fireEvent(type: string, properties: Record<string, unknown>, st: StreamingState) {
  const event: SSEEvent = { type, properties };
  handleSSEEvent(event, st, config, getHeaders);
}

// ─── session.created with agent fields ─────────────────────────────

describe('handleSSEEvent — session.created with agent fields', () => {
  it('should propagate agent fields from session.created event', () => {
    let captured: ChildSessionInfo | undefined;
    state.globalCallbacks = {
      onChildSessionCreated: (info) => { captured = info; },
    };

    fireEvent('session.created', {
      info: {
        id: 'child-1',
        parentID: 'parent-1',
        title: 'Find files',
        toolCallId: 'toolu_abc',
        agentId: 'agent-x',
        agentName: 'Code Master',
        agentEmoji: '🧑‍💻',
        agentAvatar: 'https://example.com/avatar.png',
      },
    }, state);

    expect(captured).toBeDefined();
    expect(captured!.sessionId).toBe('child-1');
    expect(captured!.parentSessionId).toBe('parent-1');
    expect(captured!.description).toBe('Find files');
    expect(captured!.agentId).toBe('agent-x');
    expect(captured!.agentName).toBe('Code Master');
    expect(captured!.agentEmoji).toBe('🧑‍💻');
    expect(captured!.agentAvatar).toBe('https://example.com/avatar.png');
    expect(captured!.toolCallId).toBe('toolu_abc');
    expect(captured!.status).toBe('running');
  });

  it('should not include agent fields when agentId is absent', () => {
    let captured: ChildSessionInfo | undefined;
    state.globalCallbacks = {
      onChildSessionCreated: (info) => { captured = info; },
    };

    fireEvent('session.created', {
      info: {
        id: 'child-2',
        parentID: 'parent-1',
        title: 'Default task',
      },
    }, state);

    expect(captured).toBeDefined();
    expect(captured!.agentId).toBeUndefined();
    expect(captured!.agentName).toBeUndefined();
    expect(captured!.toolCallId).toBeUndefined();
  });

  it('should not include toolCallId when absent', () => {
    let captured: ChildSessionInfo | undefined;
    state.globalCallbacks = {
      onChildSessionCreated: (info) => { captured = info; },
    };

    fireEvent('session.created', {
      info: {
        id: 'child-3',
        parentID: 'parent-1',
        title: 'Task',
        agentId: 'agent-1',
        agentName: 'Test',
        agentEmoji: '🔧',
        agentAvatar: '',
      },
    }, state);

    expect(captured).toBeDefined();
    expect(captured!.agentId).toBe('agent-1');
    expect(captured!.toolCallId).toBeUndefined();
  });

  it('should use pending subtask info when available', () => {
    state.pendingSubtasks.set('parent-1', {
      description: 'Explore codebase',
      agent: 'explore',
      parentMessageId: 'msg-1',
    });

    let captured: ChildSessionInfo | undefined;
    state.globalCallbacks = {
      onChildSessionCreated: (info) => { captured = info; },
    };

    fireEvent('session.created', {
      info: {
        id: 'child-4',
        parentID: 'parent-1',
        title: 'Server title',
        agentId: 'agent-2',
        agentName: 'Explorer',
        agentEmoji: '🔍',
        agentAvatar: '',
        toolCallId: 'call-xyz',
      },
    }, state);

    expect(captured).toBeDefined();
    expect(captured!.description).toBe('Explore codebase');
    expect(captured!.agent).toBe('explore');
    expect(captured!.agentId).toBe('agent-2');
    expect(captured!.toolCallId).toBe('call-xyz');
    // Pending subtask should be consumed
    expect(state.pendingSubtasks.has('parent-1')).toBe(false);
  });

  it('should track child session IDs', () => {
    state.globalCallbacks = {};

    fireEvent('session.created', {
      info: {
        id: 'child-5',
        parentID: 'parent-1',
        title: 'Task',
      },
    }, state);

    expect(state.trackedChildSessionIds.has('child-5')).toBe(true);
    expect(state.childSessionCounts.get('child-5')).toEqual({ messageCount: 0, toolCount: 0 });
  });

  it('should ignore session.created with missing info', () => {
    const callback = vi.fn();
    state.globalCallbacks = { onChildSessionCreated: callback };

    fireEvent('session.created', {}, state);

    expect(callback).not.toHaveBeenCalled();
  });

  it('should ignore session.created without parentID', () => {
    const callback = vi.fn();
    state.globalCallbacks = { onChildSessionCreated: callback };

    fireEvent('session.created', {
      info: { id: 'child-6', title: 'Root session' },
    }, state);

    expect(callback).not.toHaveBeenCalled();
  });

  it('should default description to "Sub-agent" when title is empty (no pending)', () => {
    let captured: ChildSessionInfo | undefined;
    state.globalCallbacks = {
      onChildSessionCreated: (info) => { captured = info; },
    };

    fireEvent('session.created', {
      info: {
        id: 'child-7',
        parentID: 'parent-1',
        title: '',
      },
    }, state);

    expect(captured).toBeDefined();
    expect(captured!.description).toBe('Sub-agent');
  });
});
