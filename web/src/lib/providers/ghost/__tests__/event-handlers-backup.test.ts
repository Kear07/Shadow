/**
 * Testes para handleSSEEvent — cobertura dos handlers de backup:
 * backup.progress e backup.restored.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Mocks dos stores ──────────────────────────────────────────────

const mockHandleProgressEvent = vi.fn()
const mockHandleRestoredEvent = vi.fn()

vi.mock('@/store/backupStore', () => ({
  useBackupStore: {
    getState: () => ({
      handleProgressEvent: mockHandleProgressEvent,
      handleRestoredEvent: mockHandleRestoredEvent,
    }),
  },
}))

vi.mock('@/store/plansStore', () => ({
  usePlansStore: { getState: () => ({ handlePlanEvent: vi.fn() }) },
}))
vi.mock('@/store/skillsStore', () => ({
  useSkillsStore: { getState: () => ({ fetchSkills: vi.fn() }) },
}))
vi.mock('@/store/flagsStore', () => ({
  useFlagsStore: { getState: () => ({ handleFlagsEvent: vi.fn() }) },
}))
vi.mock('@/store/connectionStore', () => ({
  useConnectionStore: { getState: () => ({ onHeartbeat: vi.fn() }) },
}))
vi.mock('@/store/debugStore', () => ({
  useDebugStore: { getState: () => ({ push: vi.fn() }) },
  classifySSEEvent: () => ({ kind: 'info' as const, summary: 'test' }),
}))
vi.mock('@/store/mcpStore', () => ({
  useMCPStore: { getState: () => ({ handleStatusEvent: vi.fn() }) },
}))
vi.mock('@/store/chatStore', () => ({
  useChatStore: {
    getState: () => ({
      busySessionIds: [],
      activeSessionId: null,
      isStreaming: false,
      loadMessages: vi.fn().mockResolvedValue(undefined),
      loadSessions: vi.fn().mockResolvedValue(undefined),
    }),
    setState: vi.fn(),
    subscribe: vi.fn(),
  },
}))
vi.mock('@/store/chat/helpers', () => ({
  setSuppressLoadMessages: vi.fn(),
  sendDesktopNotification: vi.fn(),
}))
vi.mock('@/lib/sounds', () => ({
  playSound: vi.fn(),
}))
vi.mock('@/store/ghostConfigStore', () => ({
  useGhostConfigStore: { getState: () => ({ loadFromDisk: vi.fn() }) },
}))
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: { getState: () => ({ enableDebugPanel: false }) },
}))
vi.mock('@/features/sso/store/ssoStore', () => ({
  useSSOStore: { getState: () => ({ setFromSSE: vi.fn() }) },
}))
vi.mock('@/features/workflow/workflowStore', () => ({
  useWorkflowStore: {
    getState: () => ({
      onWorkflowStarted: vi.fn(),
      onStepStarted: vi.fn(),
      onStepCompleted: vi.fn(),
      onStepFailed: vi.fn(),
      onStepRetried: vi.fn(),
      onStepBack: vi.fn(),
      onWorkflowCompleted: vi.fn(),
      onWorkflowFailed: vi.fn(),
      onWorkflowCancelled: vi.fn(),
    }),
  },
}))
vi.mock('@/store/providerStore', () => ({
  getActiveBridge: () => null,
}))

import { handleSSEEvent } from '../event-handlers'
import { StreamingState } from '../streaming-state'
import type { GhostProviderConfig, SSEEvent } from '../types'

// ── Setup ─────────────────────────────────────────────────────────

const config: GhostProviderConfig = {
  baseUrl: 'http://127.0.0.1:4070',
  directory: '.',
  model: { providerID: 'github-copilot', modelID: 'claude-sonnet-4.6' },
}

const getHeaders = () => ({ 'x-test': 'true' })

let state: StreamingState

beforeEach(() => {
  vi.clearAllMocks()
  state = new StreamingState()
})

// ── Tests ─────────────────────────────────────────────────────────

describe('handleSSEEvent — backup.progress', () => {
  it('chama handleProgressEvent com dados do evento', () => {
    const event: SSEEvent = {
      type: 'backup.progress',
      properties: {
        phase: 'uploading',
        progress: 0.5,
        message: 'Enviando dados...',
      },
    }

    handleSSEEvent(event, state, config, getHeaders)

    expect(mockHandleProgressEvent).toHaveBeenCalledOnce()
    expect(mockHandleProgressEvent).toHaveBeenCalledWith({
      phase: 'uploading',
      progress: 0.5,
      message: 'Enviando dados...',
    })
  })

  it('repassa fase done corretamente', () => {
    const event: SSEEvent = {
      type: 'backup.progress',
      properties: {
        phase: 'done',
        progress: 1,
        message: 'Backup concluído',
      },
    }

    handleSSEEvent(event, state, config, getHeaders)

    expect(mockHandleProgressEvent).toHaveBeenCalledWith(
      expect.objectContaining({ phase: 'done', progress: 1 }),
    )
  })
})

describe('handleSSEEvent — backup.restored', () => {
  it('chama handleRestoredEvent', () => {
    const event: SSEEvent = {
      type: 'backup.restored',
      properties: {},
    }

    handleSSEEvent(event, state, config, getHeaders)

    expect(mockHandleRestoredEvent).toHaveBeenCalledOnce()
  })
})
