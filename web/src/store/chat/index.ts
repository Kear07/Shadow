/**
 * Chat store modules barrel.
 *
 * Re-exports all module action creators, types, and helpers
 * used by the chatStore.ts thin composer.
 */

// Types & constants
export type { ChatState, ChatSet, ChatGet, StreamingMessage, SystemNotification, QueuedMessage } from "./types";
export { EMPTY_QUEUE, PENDING_QUEUE_KEY } from "./types";

// Helpers
export {
  pruneOldMessages,
  sendDesktopNotification,
  syncProviderDirectory,
  validateAndFixSelectedModel,
  isSuppressLoadMessages,
  setSuppressLoadMessages,
  clearAllSuppressLoadMessages,
  mergeClientSideDataFromState,
  isLoadingSessions,
  setIsLoadingSessions,
  isInitialTabResolved,
  setInitialTabResolved,
  waitForProviderReady,
  ensureProviderReadyPromise,
  resolveProviderReadyIfPending,
  resetProviderReadyPromise,
} from "./helpers";

// System prompt
export { buildSystemPrompt } from "./system-prompt";

// Callbacks
export { registerGlobalCallbacks } from "./callbacks";

// Action creators — Session management
export {
  createLoadSessions,
  createSwitchSession,
  createCreateNewSession,
  createRestoreLastSession,
  createCreateSessionWithModel,
  createCreateAgentSession,
  createUpdateSessionModel,
  createDeleteSession,
  createDeleteMessage,
  createRegisterChildSession,
  createUpdateChildSession,
  createNavigateToChild,
  createNavigateBack,
  createSetWorkingDirectory,
  saveOutgoingSessionState,
} from "./session-actions";

// Action creators — Questions & Todos
export {
  createAddPendingQuestion,
  createRemovePendingQuestion,
  createAnswerQuestion,
  createRejectQuestion,
  createCleanupStaleQuestions,
  QUESTION_TIMEOUT_MS,
  QUESTION_TTL_MS,
} from "./question-actions";

// Action creators — Delegate
export {
  createAddPendingDelegate,
  createRemovePendingDelegate,
  createAcceptDelegate,
  createInlineDelegate,
  createDiscardDelegate,
  createCleanupStaleDelegates,
  DELEGATE_TIMEOUT_MS,
  DELEGATE_TTL_MS,
} from "./delegate-actions";

// Action creators — Streaming (sendMessage)
export { createSendMessage } from "./streaming-actions";

// Action creators — Message loading
export { createLoadMessages, createLoadOlderMessages } from "./message-loading";

// Action creators — Message queue
export {
  createEnqueueMessage,
  createClearSessionQueue,
  createRemoveFromQueue,
  createGetActiveSessionQueue,
  createProcessNextInQueue,
} from "./queue-actions";

// Action creators — Abort & Compact
export { createAbortCurrentSession, createCompactSession } from "./abort-compact-actions";

// Action creators — Provider lifecycle
export { createInitializeProvider, createDestroyProvider } from "./provider-lifecycle";
