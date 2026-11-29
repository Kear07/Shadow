/**
 * Chat Store — Estado central do chat LocalAgent.
 *
 * Gerencia mensagens, streaming, sessões e integração com o AIProvider.
 * O provider é agnóstico (Ghost, Claude Code, etc.) via interface AIProvider.
 *
 * ────────────────────────────────────────────────────────────────────
 * THIN COMPOSER — This file wires together modules from ./chat/.
 * All business logic lives in dedicated modules:
 *
 *   types.ts              — ChatState interface, internal types, constants
 *   helpers.ts            — Pure helpers, module-level caches, mutable flags
 *   system-prompt.ts      — buildSystemPrompt
 *   callbacks.ts          — registerGlobalCallbacks (SSE events)
 *   session-actions.ts    — Session CRUD, child navigation, sidebar, working dir
 *   question-actions.ts   — Question/todolist actions
 *   streaming-actions.ts  — sendMessage + all streaming callbacks
 *   message-loading.ts    — loadMessages, loadOlderMessages
 *   queue-actions.ts      — Message queue (enqueue, dequeue, process)
 *   abort-compact-actions.ts — abortCurrentSession, compactSession
 *   provider-lifecycle.ts — initializeProvider, destroyProvider
 * ────────────────────────────────────────────────────────────────────
 */

import { create } from "zustand";
import type { ChatMessage } from "@shadow/shared";
import { setSessionInputMode as persistSessionInputMode } from "@/lib/session-helpers";

// Re-export public types & constants consumed by external files
export type { QueuedMessage } from "./chat/types";
export { EMPTY_QUEUE, PENDING_QUEUE_KEY } from "./chat/types";
export type { ChatState } from "./chat/types";
import type { ChatState, SystemNotification } from "./chat/types";
import { EMPTY_SESSIONS_MAP, rebuildSessionsMap } from "./chat/types";
import { syncProviderDirectory } from "./chat/helpers";
import { removeSessionDirectory, removeSessionDisabledMcpServers, removeSessionDisabledSkills, removeSessionThinkingBudget, PENDING_SESSION_KEY } from "@/lib/session-helpers";

// Import action creators from modules
import {
  createLoadSessions,
  createSwitchSession,
  createCreateNewSession,
  createRestoreLastSession,
  createCreateSessionWithModel,
  createCreateAgentSession,
  createUpdateSessionModel,
  createDeleteSession,
  createDeleteMessage,
  createForkSession,
  createRegisterChildSession,
  createUpdateChildSession,
  createNavigateToChild,
  createNavigateBack,
  createSetWorkingDirectory,
  saveOutgoingSessionState,
} from "./chat/session-actions";


import {
  createAddPendingQuestion,
  createRemovePendingQuestion,
  createAnswerQuestion,
  createRejectQuestion,
  createCleanupStaleQuestions,
} from "./chat/question-actions";

import {
  createAddPendingDelegate,
  createRemovePendingDelegate,
  createAcceptDelegate,
  createInlineDelegate,
  createDiscardDelegate,
  createCleanupStaleDelegates,
} from "./chat/delegate-actions";

import { createSendMessage } from "./chat/streaming-actions";
import { createLoadMessages, createLoadOlderMessages } from "./chat/message-loading";

import {
  createEnqueueMessage,
  createClearSessionQueue,
  createRemoveFromQueue,
  createGetActiveSessionQueue,
  createProcessNextInQueue,
} from "./chat/queue-actions";

import { createAbortCurrentSession, createCompactSession } from "./chat/abort-compact-actions";
import { createInitializeProvider, createDestroyProvider } from "./chat/provider-lifecycle";
import { validateAndFixSelectedModel } from "./chat/helpers";

// ─── Store ────────────────────────────────────────────────────────

export const useChatStore = create<ChatState>((set, get) => ({
  // ─── Initial State ─────────────────────────────────────────────
  messages: [],
  pendingCount: 0,
  isLoading: false,
  isStreaming: false,
  streamingMessage: null,
  systemNotifications: [],
  activeSessionId: null,
  providerReady: false,
  providerError: null,
  sessions: [],
  sessionsMap: EMPTY_SESSIONS_MAP,
  // Pagination
  hasMoreMessages: false,
  nextCursor: null,
  isLoadingOlder: false,
  totalMessages: 0,
  sidebarOpen: true,
  sidebarTab: 'agents' as const,
  creatingAgent: false,
  viewingAgentId: null,
  settingsOpen: false,
  settingsTab: 'general',
  replyingTo: null,
  pendingQuestions: [],
  pendingDelegates: [],
  sessionTodos: [],
  busySessionIds: [],
  unreadSessionIds: [],
  questionSessionIds: [],
  errorSessionIds: [],
  retryInfo: null,
  // Per-session maps
  todosMap: {},
  questionsMap: {},
  childSessionsMap: {},
  workingDirectory: null,
  gitBranch: null,
  isWorktree: false,
  contextUsage: null,
  quotaUsage: null,
  sessionSummary: null,
  lastSentModel: null,
  currentDraft: '',
  sessionInputMode: 'build' as const,
  // Child session navigation
  childSessions: {},
  viewingChildSessionId: null,
  childViewMessages: [],
  childViewStreaming: null,
  childViewLoading: false,
  parentSessionTitle: '',
  // Message Queue
  messageQueues: {},

  // ─── Inline Simple Actions ─────────────────────────────────────
  // Trivial setters that don't justify their own module file.

  setMessages: (messages) => set({ messages }),

  setCurrentDraft: (draft) => set({ currentDraft: draft }),

  setSessionInputMode: (mode) => {
    set({ sessionInputMode: mode });
    const sessionId = get().activeSessionId;
    if (sessionId) {
      persistSessionInputMode(sessionId, mode);
    }
  },

  addMessage: (message) =>
    set((state) => {
      // Se é mensagem system, adicionar como notificação
      if (message.role === "system") {
        const notification: SystemNotification = {
          id: message.id,
          content: message.content,
          createdAt: message.timestamp,
        };
        setTimeout(() => {
          useChatStore.getState().dismissNotification(notification.id);
        }, 8000);
        return {
          systemNotifications: [...state.systemNotifications, notification].slice(-5),
        };
      }

      // Evitar duplicatas por ID
      if (state.messages.some((m) => m.id === message.id)) return state;

      // Se é mensagem do usuario vinda do server (ID real, não temp),
      // substituir a mensagem otimista temp com o mesmo conteúdo
      if (message.role === "user" && !message.id.startsWith("temp-")) {
        const tempIdx = state.messages.findIndex(
          (m) => m.id.startsWith("temp-") && m.role === "user" && m.content === message.content,
        );
        if (tempIdx !== -1) {
          const updated = [...state.messages];
          updated[tempIdx] = message;
          return { messages: updated };
        }
      }

      return { messages: [...state.messages, message] };
    }),

  updateMessage: (id, updates) =>
    set((state) => ({
      messages: state.messages.map((m) => (m.id === id ? { ...m, ...updates } : m)),
    })),

  clearMessages: () => {
    set({
      messages: [],
      pendingCount: 0,
      streamingMessage: null,
      systemNotifications: [],
      isStreaming: false,
      activeSessionId: null,
    });
  },

  setPendingCount: (count) => {
    set({ pendingCount: Math.max(0, count) });
  },

  // ─── Notificações do Sistema ────────────────────────────────────

  addSystemNotification: (notification) => {
    set((state) => ({
      systemNotifications: [...state.systemNotifications, notification].slice(-5),
    }));
    setTimeout(() => {
      useChatStore.getState().dismissNotification(notification.id);
    }, 8000);
  },

  dismissNotification: (id) => {
    set((state) => ({
      systemNotifications: state.systemNotifications.filter((n) => n.id !== id),
    }));
  },

  // ─── Sidebar & UI ──────────────────────────────────────────────

  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setSidebarTab: (tab) => set({ sidebarTab: tab }),
  showAgentHome: () => {
    // Persist outgoing session state (directory, draft, inputMode, thinking)
    // before clearing — ensures it can be restored on switchSession.
    saveOutgoingSessionState(get);
    // Clean up any pending per-session state from pre-session interactions
    removeSessionDirectory(PENDING_SESSION_KEY);
    removeSessionDisabledMcpServers(PENDING_SESSION_KEY);
    removeSessionDisabledSkills(PENDING_SESSION_KEY);
    removeSessionThinkingBudget(PENDING_SESSION_KEY);
    set({
      viewingAgentId: null,
      activeSessionId: null,
      messages: [],
      creatingAgent: false,
      sidebarTab: 'agents',
      // Reset streaming/loading to prevent stale "Pensando..." when navigating home mid-stream
      isStreaming: false,
      streamingMessage: null,
      pendingCount: 0,
      isLoading: false,
      // Reset directory to prevent previous session's directory from leaking
      workingDirectory: null,
      gitBranch: null,
      isWorktree: false,
    });
    syncProviderDirectory(null);
  },
  setViewingAgent: (agentId) => {
    if (agentId) {
      // Persist outgoing session state before clearing
      saveOutgoingSessionState(get);
      // Clean up any pending per-session state from pre-session interactions
      removeSessionDirectory(PENDING_SESSION_KEY);
      removeSessionDisabledMcpServers(PENDING_SESSION_KEY);
      removeSessionDisabledSkills(PENDING_SESSION_KEY);
      removeSessionThinkingBudget(PENDING_SESSION_KEY);
      // Reset streaming/pending state to prevent stale "Pensando..." from a previous session
      set({
        viewingAgentId: agentId,
        activeSessionId: null,
        messages: [],
        creatingAgent: false,
        isStreaming: false,
        streamingMessage: null,
        pendingCount: 0,
        isLoading: false,
        // Reset directory to prevent previous session's directory from leaking
        workingDirectory: null,
        gitBranch: null,
        isWorktree: false,
      });
      syncProviderDirectory(null);
    } else {
      // Clearing viewing agent — also reset streaming/loading to prevent "Pensando..." leak
      set({
        viewingAgentId: null,
        isStreaming: false,
        streamingMessage: null,
        pendingCount: 0,
        isLoading: false,
      });
    }
  },
  openSettings: (tab) => set({ settingsOpen: true, settingsTab: tab ?? 'general' }),
  closeSettings: () => set({ settingsOpen: false }),
  setReplyingTo: (ref) => set({ replyingTo: ref }),
  setCreatingAgent: (creating) => set({
    creatingAgent: creating,
    // When entering creation mode, clear session state so the form renders
    // (ChatPanel condition: creatingAgent && messages.length === 0)
    // When leaving creation mode, reset streaming/loading to prevent "Pensando..." leak
    ...(!creating ? { isStreaming: false, streamingMessage: null, pendingCount: 0, isLoading: false } : {}),
  }),

  markSessionRead: (sessionId) => {
    set((s) => ({
      unreadSessionIds: s.unreadSessionIds.filter((id) => id !== sessionId),
    }));
  },

  setContextUsage: (info) => set({ contextUsage: info }),
  setQuotaUsage: (info) => set({ quotaUsage: info }),
  setSessionSummary: (summary) => set({ sessionSummary: summary }),
  revalidateSelectedModel: () => validateAndFixSelectedModel(),

  setSessionTodos: (todos) => set({ sessionTodos: todos }),

  // ─── Delegated Actions (from modules) ──────────────────────────

  // Session management
  loadSessions: createLoadSessions(set, get),
  switchSession: createSwitchSession(set, get),
  createNewSession: createCreateNewSession(set, get),
  restoreLastSession: createRestoreLastSession(set, get),
  createSessionWithModel: createCreateSessionWithModel(set, get),
  createAgentSession: createCreateAgentSession(set, get),
  updateSessionModel: createUpdateSessionModel(set, get),
  deleteSession: createDeleteSession(set, get),
  deleteMessage: createDeleteMessage(set, get),
  forkSession: createForkSession(set, get),

  // Child session navigation
  registerChildSession: createRegisterChildSession(set, get),
  updateChildSession: createUpdateChildSession(set, get),
  navigateToChild: createNavigateToChild(set, get),
  navigateBack: createNavigateBack(set, get),

  // Working directory
  setWorkingDirectory: createSetWorkingDirectory(set, get),

  // Questions & Todos
  addPendingQuestion: createAddPendingQuestion(set, get),
  removePendingQuestion: createRemovePendingQuestion(set, get),
  answerQuestion: createAnswerQuestion(set, get),
  rejectQuestion: createRejectQuestion(set, get),
  cleanupStaleQuestions: createCleanupStaleQuestions(set, get),

  // Delegate
  addPendingDelegate: createAddPendingDelegate(set, get),
  removePendingDelegate: createRemovePendingDelegate(set, get),
  acceptDelegate: createAcceptDelegate(set, get),
  inlineDelegate: createInlineDelegate(set, get),
  discardDelegate: createDiscardDelegate(set, get),
  cleanupStaleDelegates: createCleanupStaleDelegates(set, get),

  // Streaming (sendMessage)
  sendMessage: createSendMessage(set, get),

  // Message loading
  loadMessages: createLoadMessages(set, get),
  loadOlderMessages: createLoadOlderMessages(set, get),

  // Message queue
  enqueueMessage: createEnqueueMessage(set, get),
  clearSessionQueue: createClearSessionQueue(set, get),
  removeFromQueue: createRemoveFromQueue(set, get),
  getActiveSessionQueue: createGetActiveSessionQueue(set, get),
  processNextInQueue: createProcessNextInQueue(set, get),

  // Abort & Compact
  abortCurrentSession: createAbortCurrentSession(set, get),
  compactSession: createCompactSession(set, get),

  // Provider lifecycle
  initializeProvider: createInitializeProvider(set, get),
  destroyProvider: createDestroyProvider(set, get),
}));

// ─── Message Pruning ──────────────────────────────────────────────
// Pruning is now handled inside loadMessages() after server data is
// merged, instead of via a subscriber on isStreaming transitions.
// The old subscriber caused scroll jumps because it mutated the
// messages array between the streaming commit and the loadMessages()
// call, creating 3 rapid state changes that confused Virtuoso's
// firstItemIndex calculation.
//
// Pruning inside loadMessages() ensures a single atomic state update:
// server data → merge → prune → set. No intermediate states.
