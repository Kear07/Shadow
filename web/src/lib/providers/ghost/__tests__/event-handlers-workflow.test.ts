/**
 * Testes do handleSSEEvent — workflow events + session.quota/summary + flags refreshModels.
 * Cobre as linhas adicionadas na PR feat-agent-workflow.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

// ─── Mocks dos stores ──────────────────────────────────────────────

const mockWorkflowStore = {
  onWorkflowStarted: vi.fn(),
  onStepStarted: vi.fn(),
  onStepCompleted: vi.fn(),
  onStepFailed: vi.fn(),
  onStepRetried: vi.fn(),
  onStepBack: vi.fn(),
  onWorkflowCompleted: vi.fn(),
  onWorkflowFailed: vi.fn(),
  onWorkflowCancelled: vi.fn(),
};

vi.mock('@/features/workflow/workflowStore', () => ({
  useWorkflowStore: { getState: () => mockWorkflowStore },
}));

const mockRefreshModels = vi.fn(() => Promise.resolve());
vi.mock('@/store/providerStore', () => ({
  getActiveBridge: vi.fn(() => ({
    models: { refreshModels: mockRefreshModels },
  })),
}));

vi.mock('@/store/mcpStore', () => ({
  useMCPStore: { getState: () => ({ handleStatusEvent: vi.fn() }) },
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
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: { getState: () => ({ enableDebugPanel: false, soundEnabled: false }) },
}));
vi.mock('@/store/chatStore', () => ({
  useChatStore: { getState: () => ({
    activeSessionId: null,
    updateMessage: vi.fn(),
    setStreamingContent: vi.fn(),
    clearStreamingContent: vi.fn(),
    addMessage: vi.fn(),
    updateSessionStatus: vi.fn(),
    deleteMessage: vi.fn(),
  }) },
}));
vi.mock('@/store/chat/helpers', () => ({
  setSuppressLoadMessages: vi.fn(),
  sendDesktopNotification: vi.fn(),
}));
vi.mock('@/lib/sounds', () => ({ playSound: vi.fn() }));
vi.mock('@/store/ghostConfigStore', () => ({
  useGhostConfigStore: { getState: () => ({ refreshConfig: vi.fn() }) },
}));
vi.mock('@/store/flagsStore', () => ({
  useFlagsStore: { getState: () => ({ handleFlagsEvent: vi.fn() }) },
}));
vi.mock('@/features/sso/store/ssoStore', () => ({
  useSSOStore: { getState: () => ({ setFromSSE: vi.fn() }) },
}));
vi.mock('@/features/nitroapps-builder/store/selected-agent', () => ({
  getSelectedAgentId: () => null,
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

function fireEvent(type: string, properties: Record<string, unknown> = {}) {
  const event: SSEEvent = { type, properties };
  handleSSEEvent(event, state, config, getHeaders);
}

beforeEach(() => {
  vi.clearAllMocks();
  state = new StreamingState();
});

// ─── Workflow Events ───────────────────────────────────────────────

describe('workflow SSE events', () => {
  it('workflow.started chama onWorkflowStarted com props', () => {
    const props = { runId: 'r1', workflowId: 'wf1', workflowName: 'Test', task: 'Do it' };
    fireEvent('workflow.started', props);
    expect(mockWorkflowStore.onWorkflowStarted).toHaveBeenCalledWith(props);
  });

  it('workflow.step.started chama onStepStarted', () => {
    const props = { runId: 'r1', stepIndex: 0, sessionId: 's1', agentId: 'a1', label: 'Planner' };
    fireEvent('workflow.step.started', props);
    expect(mockWorkflowStore.onStepStarted).toHaveBeenCalledWith(props);
  });

  it('workflow.step.completed chama onStepCompleted', () => {
    fireEvent('workflow.step.completed', { runId: 'r1', stepIndex: 0 });
    expect(mockWorkflowStore.onStepCompleted).toHaveBeenCalledWith({ runId: 'r1', stepIndex: 0 });
  });

  it('workflow.step.failed chama onStepFailed', () => {
    fireEvent('workflow.step.failed', { runId: 'r1', stepIndex: 1, error: 'boom' });
    expect(mockWorkflowStore.onStepFailed).toHaveBeenCalledWith({ runId: 'r1', stepIndex: 1, error: 'boom' });
  });

  it('workflow.step.retried chama onStepRetried', () => {
    fireEvent('workflow.step.retried', { runId: 'r1', stepIndex: 0, iteration: 2, reason: 'bad output' });
    expect(mockWorkflowStore.onStepRetried).toHaveBeenCalledWith({ runId: 'r1', stepIndex: 0, iteration: 2, reason: 'bad output' });
  });

  it('workflow.step.back chama onStepBack', () => {
    fireEvent('workflow.step.back', { runId: 'r1', fromStep: 2, toStep: 0, reason: 'redo' });
    expect(mockWorkflowStore.onStepBack).toHaveBeenCalledWith({ runId: 'r1', fromStep: 2, toStep: 0, reason: 'redo' });
  });

  it('workflow.completed chama onWorkflowCompleted', () => {
    fireEvent('workflow.completed', { runId: 'r1' });
    expect(mockWorkflowStore.onWorkflowCompleted).toHaveBeenCalledWith({ runId: 'r1' });
  });

  it('workflow.failed chama onWorkflowFailed', () => {
    fireEvent('workflow.failed', { runId: 'r1', error: 'fatal' });
    expect(mockWorkflowStore.onWorkflowFailed).toHaveBeenCalledWith({ runId: 'r1', error: 'fatal' });
  });

  it('workflow.cancelled chama onWorkflowCancelled', () => {
    fireEvent('workflow.cancelled', { runId: 'r1' });
    expect(mockWorkflowStore.onWorkflowCancelled).toHaveBeenCalledWith({ runId: 'r1' });
  });
});

// ─── Flags + refreshModels ─────────────────────────────────────────

describe('flags.updated com refreshModels', () => {
  it('chama refreshModels do bridge ativo quando flags atualizam', () => {
    fireEvent('flags.updated', { shadow_is_enable_workflow: 'true' });
    expect(mockRefreshModels).toHaveBeenCalled();
  });
});
