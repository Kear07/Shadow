/**
 * SSE event handlers — dispatches each ghost-server event type to a dedicated handler.
 *
 * Pure routing logic + state mutation via StreamingState.
 * No HTTP calls, no SSE connection management — just event processing.
 */

import type {
  QuestionRequest,
  DelegateProposal,
  TodoItem,
  ChildSessionInfo,
  PlanMeta,
  ToolStep,
  AIStreamCallbacks,
  ChatMessage,
} from "@shadow/shared";
import { usePlansStore } from "@/store/plansStore";
import { useSkillsStore } from "@/store/skillsStore";
import { useFlagsStore } from "@/store/flagsStore";
import type { FlagsSnapshot } from "@/store/flagsStore";
import { useConnectionStore } from "@/store/connectionStore";
import { useMCPStore, type MCPStatusEvent } from "@/store/mcpStore";
import { useDebugStore, classifySSEEvent } from "@/store/debugStore";
import { useChatStore } from "@/store/chatStore";
import { setSuppressLoadMessages, sendDesktopNotification } from "@/store/chat/helpers";
import { playSound } from "@/lib/sounds";
import { useSettingsStore } from "@/store/settingsStore";
import { useGhostConfigStore } from "@/store/ghostConfigStore";
import { useSSOStore } from "@/features/sso/store/ssoStore";
import { useWorkflowStore } from "@/features/workflow/workflowStore";
import { useBackupStore } from "@/store/backupStore";
import { getActiveBridge } from "@/store/providerStore";
import type { SSOStatusResponse } from "@/features/sso/types";
import type { StreamingState } from "./streaming-state";
import { convertToolPart } from "./converters";
import type {
  SSEEvent,
  MessageInfo,
  AssistantMessageInfo,
  Part,
  TextPart,
  ReasoningPart,
  ToolPart,
  GhostProviderConfig,
} from "./types";

// ─── Main dispatcher ─────────────────────────────────────────────────

/**
 * Event handler signature for handlers that take (eventProps, state).
 */
type StateHandler = (
  eventProps: Record<string, unknown>,
  state: StreamingState,
) => void;

/**
 * Lookup map for SSE events handled with the standard (props, state) signature.
 * Extracted from the switch to keep the main dispatcher under the sonarjs/max-switch-cases limit.
 */
const STATE_HANDLERS: Record<string, StateHandler> = {
  "message.updated": handleMessageUpdated,
  "message.part.delta": handlePartDelta,
  "message.part.updated": handlePartUpdated,
  "session.busy": handleSessionBusy,
  "session.idle": handleSessionIdle,
  "session.status": handleSessionStatus,
  "error": handleSessionError,
  "session.error": handleSessionError,
  "session.retrying": handleSessionRetrying,
  "session.compacted": handleSessionCompacted,
  "session.context": handleSessionContext,
  "session.quota": handleSessionQuota,
  "session.summary": handleSessionSummary,
  "question.asked": handleQuestionAsked,
  "delegate.proposed": handleDelegateProposed,
  "question.replied": handleQuestionResolved,
  "question.rejected": handleQuestionResolved,
  "todo.updated": handleTodoUpdated,
  "session.created": handleSessionCreated,
  "active.sessions": handleActiveSessions,
};

/**
 * Process a single SSE event from ghost-server.
 *
 * @param event  The parsed SSE event
 * @param state  Mutable streaming state
 * @param config Provider config (for baseUrl in permission auto-approve)
 * @param getHeaders Helper to build request headers
 */
export function handleSSEEvent(
  event: SSEEvent,
  state: StreamingState,
  config: GhostProviderConfig,
  getHeaders: (directory?: string) => Record<string, string>,
): void {
  const eventType = event.type;
  const eventProps = event.properties;

  // Alimenta o debug panel — no-op quando desabilitado (economiza CPU em produção)
  if (useSettingsStore.getState().enableDebugPanel) {
    const { kind, summary } = classifySSEEvent(eventType, eventProps);
    useDebugStore.getState().push(kind, eventType, summary, eventProps);
  }

  // Fast path: standard (props, state) handlers
  const stateHandler = STATE_HANDLERS[eventType];
  if (stateHandler) {
    stateHandler(eventProps, state);
  } else {
    // Handlers with non-standard signatures or inline logic
    handleSpecialEvent(eventType, eventProps, config, getHeaders, state);
  }

  // Aplica size guards periodicamente pra prevenir leaks unbounded.
  // A cada 100 eventos é suficiente — enforceGuards é O(n) sobre os maps mas
  // em condições normais os maps têm < 50 entries e o custo é negligível.
  handleSSEEventCount++;
  if (handleSSEEventCount % 100 === 0) {
    state.enforceGuards();
  }
}

/**
 * Handles SSE events with non-standard signatures (need config, getHeaders, eventType, or inline logic).
 */
function handleSpecialEvent(
  eventType: string,
  eventProps: Record<string, unknown>,
  config: GhostProviderConfig,
  getHeaders: (directory?: string) => Record<string, string>,
  state: StreamingState,
): void {
  switch (eventType) {
    case "permission.asked":
      handlePermissionAsked(eventProps, config, getHeaders);
      break;
    case "delegate.accepted":
      handleDelegateAccepted(eventProps);
      break;
    case "plan.created":
    case "plan.updated":
    case "plan.deleted":
      handlePlanEvent(eventType, eventProps);
      break;
    case "mcp.status":
      // Real-time push from ghost-server when an MCP server's status changes
      if (eventProps && typeof eventProps === "object" && "key" in eventProps) {
        useMCPStore.getState().handleStatusEvent(
          eventProps as unknown as MCPStatusEvent,
        );
      }
      break;
    case "skill.reloaded":
      void useSkillsStore.getState().fetchSkills();
      break;
    case "flags.updated":
      useFlagsStore.getState().handleFlagsEvent(eventProps as unknown as FlagsSnapshot);
      {
        const bridge = getActiveBridge();
        if (bridge && 'refreshModels' in bridge.models) {
          void (bridge.models as { refreshModels: () => Promise<void> }).refreshModels();
        }
      }
      break;
    case "heartbeat":
      useConnectionStore.getState().onHeartbeat();
      break;
    case "heartbeat.started":
      globalThis.dispatchEvent(new Event("heartbeat-started"));
      break;
    case "heartbeat.completed":
    case "heartbeat.skipped":
      globalThis.dispatchEvent(new Event("heartbeat-refresh"));
      break;
    case "heartbeat.alert":
      handleHeartbeatAlert(eventProps);
      break;
    case "heartbeat.auto-disabled":
      globalThis.dispatchEvent(new Event("heartbeat-refresh"));
      void useGhostConfigStore.getState().loadFromDisk();
      break;
    case "sso.status_changed":
      useSSOStore.getState().setFromSSE(eventProps as unknown as SSOStatusResponse);
      break;

    // ── backup events ──
    case "backup.progress":
      useBackupStore.getState().handleProgressEvent(eventProps as { phase: string; progress: number; message: string });
      break;
    case "backup.restored":
      useBackupStore.getState().handleRestoredEvent();
      break;

    // ── workflow events ──
    case "workflow.started":
      useWorkflowStore.getState().onWorkflowStarted(eventProps as { runId: string; workflowId: string; workflowName: string; task: string });
      break;
    case "workflow.step.started":
      useWorkflowStore.getState().onStepStarted(eventProps as { runId: string; stepIndex: number; sessionId: string; agentId?: string; label: string });
      break;
    case "workflow.step.completed":
      useWorkflowStore.getState().onStepCompleted(eventProps as { runId: string; stepIndex: number });
      break;
    case "workflow.step.failed":
      useWorkflowStore.getState().onStepFailed(eventProps as { runId: string; stepIndex: number; error: string });
      break;
    case "workflow.step.retried":
      useWorkflowStore.getState().onStepRetried(eventProps as { runId: string; stepIndex: number; iteration?: number; reason?: string });
      break;
    case "workflow.step.back":
      useWorkflowStore.getState().onStepBack(eventProps as { runId: string; fromStep: number; toStep: number; reason?: string });
      break;
    case "workflow.completed":
      useWorkflowStore.getState().onWorkflowCompleted(eventProps as { runId: string });
      break;
    case "workflow.failed":
      useWorkflowStore.getState().onWorkflowFailed(eventProps as { runId: string; error?: string });
      break;
    case "workflow.cancelled":
      useWorkflowStore.getState().onWorkflowCancelled(eventProps as { runId: string });
      break;

    default:
      break;
  }
}

/** Contador de eventos processados — usado pra throttle dos size guards */
let handleSSEEventCount = 0;

// ─── Message events ──────────────────────────────────────────────────

/** Clean up accumulators for a message */
function cleanupAccumulators(state: StreamingState, messageId: string): void {
  state.textAccumulators.delete(messageId);
  state.thinkingAccumulators.delete(messageId);
}

function handleMessageUpdated(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const info = eventProps.info as MessageInfo | undefined;
  if (!info) return;

  // Track user messageIds to ignore their deltas
  if (info.role === "user") {
    if (state.userMessageIds.size > 200) state.userMessageIds.clear();
    state.userMessageIds.add(info.id);
    return;
  }

  if (info.role !== "assistant") return;

  const assistantMsg = info as AssistantMessageInfo;
  const sessionId = assistantMsg.sessionID;

  // Tracked child session — update message counter
  if (state.trackedChildSessionIds.has(sessionId) && assistantMsg.finish) {
    const counts = state.childSessionCounts.get(sessionId) || { messageCount: 0, toolCount: 0 };
    counts.messageCount += 1;
    state.childSessionCounts.set(sessionId, counts);
    state.globalCallbacks.onChildSessionUpdate?.(sessionId, {
      messageCount: counts.messageCount,
      lastActivity: new Date().toISOString(),
    });
    return;
  }

  // Update activeMessageIds to point to the latest assistant message
  const previousMessageId = state.activeMessageIds.get(sessionId);
  state.activeMessageIds.set(sessionId, assistantMsg.id);

  // Clean accumulators for previous message if messageId changed
  if (previousMessageId && previousMessageId !== assistantMsg.id) {
    cleanupAccumulators(state, previousMessageId);
  }

  // Check if assistant finished — fire onTextDone immediately
  if (assistantMsg.finish) {
    const callbacks = state.activeCallbacks.get(sessionId);
    callbacks?.onTextDone?.(assistantMsg.id, state.textAccumulators.get(assistantMsg.id) || "");
    cleanupAccumulators(state, assistantMsg.id);
  }

  // Check for errors
  if (assistantMsg.error) {
    const callbacks = state.activeCallbacks.get(sessionId);
    const err = assistantMsg.error;
    callbacks?.onError?.(assistantMsg.id, err.data?.message || err.name || "Erro desconhecido");
    // NÃO deletar activeCallbacks aqui — session.idle sempre vem após session.error
    // e precisa dos callbacks pra disparar processNextInQueue via onStatusChange("idle").
    // cleanupSession() no handleSessionIdle cuida da limpeza completa.
    cleanupAccumulators(state, assistantMsg.id);
  }
}

/** Route a delta to text or reasoning accumulator */
function routeDelta(
  messageId: string,
  delta: string,
  isReasoning: boolean,
  state: StreamingState,
  callbacks: Partial<AIStreamCallbacks>,
): void {
  const accumulator = isReasoning ? state.thinkingAccumulators : state.textAccumulators;
  const callback = isReasoning ? callbacks.onThinkingDelta : callbacks.onTextDelta;
  accumulator.set(messageId, (accumulator.get(messageId) || "") + delta);
  callback?.(messageId, delta);
}

function handlePartDelta(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const sessionId = eventProps.sessionID as string | undefined;
  const messageId = eventProps.messageID as string | undefined;
  const delta = eventProps.delta as string | undefined;
  const field = eventProps.field as string | undefined;
  const partID = eventProps.partID as string | undefined;

  if (!sessionId || !messageId || !delta) return;
  if (state.userMessageIds.has(messageId)) return;

  // Ensure we have a tracked assistant for this session
  const trackedAssistantId = state.activeMessageIds.get(sessionId);
  if (!trackedAssistantId || messageId !== trackedAssistantId) {
    if (!state.activeCallbacks.has(sessionId)) return;
    state.activeMessageIds.set(sessionId, messageId);
  }

  const callbacks = state.activeCallbacks.get(sessionId);
  if (!callbacks) return;

  const partType = partID ? state.partTypes.get(partID) : undefined;
  const isReasoning = partType === "reasoning" || field === "reasoning";

  if (!isReasoning && field && field !== "text") return;

  routeDelta(messageId, delta, isReasoning, state, callbacks);
}

/** Parse tool args from input for descriptive labels (e.g. "Lendo arquivo X") */
function parseToolArgs(input: unknown): Record<string, unknown> | undefined {
  if (!input) return undefined;
  try {
    return typeof input === 'string' ? JSON.parse(input) : input as Record<string, unknown>;
  } catch { return undefined; }
}

/** Handle a tool part update for a tracked child session */
function handleChildToolPart(
  sessionId: string,
  toolPart: ToolPart,
  state: StreamingState,
): void {
  const toolStatus = toolPart.state?.status;
  const isCompleted = toolStatus === "completed" || toolStatus === "error";
  const lastToolArgs = parseToolArgs(toolPart.state?.input);

  if (isCompleted) {
    const counts = state.childSessionCounts.get(sessionId) || { messageCount: 0, toolCount: 0 };
    counts.toolCount += 1;
    state.childSessionCounts.set(sessionId, counts);

    const tools = state.childCompletedTools.get(sessionId) || [];
    tools.push({
      name: toolPart.tool,
      args: lastToolArgs,
      status: toolStatus,
    });
    state.childCompletedTools.set(sessionId, tools);

    state.globalCallbacks.onChildSessionUpdate?.(sessionId, {
      toolCount: counts.toolCount,
      lastActivity: new Date().toISOString(),
      lastToolName: toolPart.tool,
      lastToolStatus: toolStatus,
      lastToolArgs,
      completedTools: [...tools],
    });
  } else if (toolStatus === "running") {
    state.globalCallbacks.onChildSessionUpdate?.(sessionId, {
      lastActivity: new Date().toISOString(),
      lastToolName: toolPart.tool,
      lastToolStatus: "running",
      lastToolArgs,
    });
  }
}

/** Reconcile missing text/reasoning deltas from a part.updated snapshot */
function reconcileAccumulator(
  partText: string | undefined,
  messageId: string,
  accumulators: Map<string, string>,
  onDelta: ((messageId: string, delta: string) => void) | undefined,
): void {
  if (!partText) return;
  const accumulated = accumulators.get(messageId) || "";
  if (partText.length <= accumulated.length) return;
  const missingDelta = partText.slice(accumulated.length);
  accumulators.set(messageId, partText);
  if (missingDelta && onDelta) {
    onDelta(messageId, missingDelta);
  }
}

/** Route a parent-session part to the appropriate callback */
function routeParentPart(
  part: Part,
  messageId: string,
  callbacks: Partial<AIStreamCallbacks>,
  state: StreamingState,
): void {
  if (part.type === "text") {
    reconcileAccumulator((part as TextPart).text, messageId, state.textAccumulators, callbacks.onTextDelta);
  } else if (part.type === "reasoning") {
    reconcileAccumulator((part as ReasoningPart).text, messageId, state.thinkingAccumulators, callbacks.onThinkingDelta);
  } else if (part.type === "tool") {
    const toolStep = convertToolPart(part as ToolPart);
    const isRunning = toolStep.status === "running";
    if (isRunning && callbacks.onToolStart) {
      callbacks.onToolStart(messageId, toolStep);
    } else if (!isRunning && callbacks.onToolUpdate) {
      callbacks.onToolUpdate(messageId, toolStep);
    }
  }
}

function handlePartUpdated(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const part = eventProps.part as Part | undefined;
  if (!part) return;

  const sessionId = part.sessionID;
  const messageId = part.messageID;

  // Subtask part (sub-agent spawned by Task tool)
  if (part.type === "subtask") {
    const subtaskPart = part as unknown as { type: "subtask"; description: string; agent: string; sessionID: string; messageID: string };
    state.pendingSubtasks.set(subtaskPart.sessionID, {
      description: subtaskPart.description || "",
      agent: subtaskPart.agent || "general",
      parentMessageId: subtaskPart.messageID,
    });
    return;
  }

  // Tracked child session — tool counter
  if (state.trackedChildSessionIds.has(sessionId) && part.type === "tool") {
    handleChildToolPart(sessionId, part as ToolPart, state);
    return;
  }

  // Normal processing for parent sessions
  if (state.userMessageIds.has(messageId)) return;

  const trackedId = state.activeMessageIds.get(sessionId);
  if (!trackedId || messageId !== trackedId) {
    if (!state.activeCallbacks.has(sessionId)) return;
    state.activeMessageIds.set(sessionId, messageId);
  }

  const callbacks = state.activeCallbacks.get(sessionId);
  if (!callbacks) return;

  // Register part type for future delta routing
  if (part.type === "text" || part.type === "reasoning") {
    if (state.partTypes.size > 500) {
      state.partTypes.clear();
    }
    state.partTypes.set(part.id, part.type);
  }

  routeParentPart(part, messageId, callbacks, state);
}

// ─── Session lifecycle events ────────────────────────────────────────

function handleSessionBusy(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const sessionId = eventProps.sessionID as string | undefined;
  if (!sessionId) return;

  if (state.trackedChildSessionIds.has(sessionId)) {
    if (state.globalCallbacks.onChildSessionUpdate) {
      state.globalCallbacks.onChildSessionUpdate(sessionId, {
        status: "running",
        lastActivity: new Date().toISOString(),
      });
    }
    return;
  }

  const callbacks = state.activeCallbacks.get(sessionId);
  if (callbacks?.onStatusChange) {
    callbacks.onStatusChange(sessionId, "busy");
  }

  if (state.globalCallbacks.onSessionBusyChange) {
    state.globalCallbacks.onSessionBusyChange(sessionId, true);
  }
}

function handleSessionIdle(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const sessionId = eventProps.sessionID as string | undefined;
  if (!sessionId) return;

  // Notify new content — session finished processing
  if (state.globalCallbacks.onSessionNewContent) {
    state.globalCallbacks.onSessionNewContent(sessionId);
  }

  if (state.trackedChildSessionIds.has(sessionId)) {
    if (state.globalCallbacks.onChildSessionUpdate) {
      state.globalCallbacks.onChildSessionUpdate(sessionId, {
        status: "idle",
        lastActivity: new Date().toISOString(),
        completedAt: Date.now(),
      });
    }
    // Clean up busySessionIds — session.busy may have arrived before session.created
    if (state.globalCallbacks.onSessionBusyChange) {
      state.globalCallbacks.onSessionBusyChange(sessionId, false);
    }
    return;
  }

  const callbacks = state.activeCallbacks.get(sessionId);
  if (callbacks?.onStatusChange) {
    callbacks.onStatusChange(sessionId, "idle");
  }

  if (state.globalCallbacks.onSessionBusyChange) {
    state.globalCallbacks.onSessionBusyChange(sessionId, false);
  }

  // Direct fallback: when isStreaming was set via reconnect reconciliation
  // (handleActiveSessions → useChatStore.setState) and no sendMessage is
  // driving it, onStatusChange won't exist to clear it. We must do the
  // full idle cleanup that streaming-actions.ts normally does.
  if (!callbacks?.onStatusChange) {
    const store = useChatStore.getState();
    console.log(`[SSE] session.idle (reconnect path): sessionId=${sessionId.substring(0, 8)}, activeSessionId=${store.activeSessionId?.substring(0, 8)}, isStreaming=${store.isStreaming}`);
    if (store.activeSessionId === sessionId) {
      // Full cleanup: mirror what onStatusChange("idle") does in streaming-actions.ts
      useChatStore.setState((s) => ({
        isStreaming: false,
        streamingMessage: null,
        pendingCount: 0,
        retryInfo: null,
        // Finalize any messages still marked as streaming
        messages: s.messages.map((m) =>
          m.isStreaming
            ? {
                ...m,
                isStreaming: false,
                toolSteps: m.toolSteps?.map((step) =>
                  step.status === "running"
                    ? { ...step, status: "completed" as const, completedAt: new Date().toISOString() }
                    : step,
                ),
              }
            : m,
        ),
      }));
      // Clear the suppress flag that restoreLastSession sets when the session is busy.
      // Without this, loadMessages() silently returns because isSuppressLoadMessages() is true.
      setSuppressLoadMessages(sessionId, false);
      // Reload messages from server to get the final committed state
      store.loadMessages().catch(() => {});
    }
    // Ensure busySessionIds cleanup even without callback
    useChatStore.setState((s) => ({
      busySessionIds: s.busySessionIds.filter((id) => id !== sessionId),
    }));
  }

  // When session goes idle, clean up all state immediately.
  // Safe because idle guarantees no more pending deltas.
  state.cleanupSession(sessionId);
}

function handleSessionStatus(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const sessionId = eventProps.sessionID as string | undefined;
  const status = eventProps.status as { type: "idle" | "busy" | "retry" } | undefined;
  if (!sessionId || !status) return;

  if (state.trackedChildSessionIds.has(sessionId)) {
    const childStatus: ChildSessionInfo["status"] =
      status.type === "busy" ? "running" : "idle";
    if (state.globalCallbacks.onChildSessionUpdate) {
      const update: Partial<ChildSessionInfo> = {
        status: childStatus,
        lastActivity: new Date().toISOString(),
      };
      if (childStatus === "idle") {
        update.completedAt = Date.now();
      }
      state.globalCallbacks.onChildSessionUpdate(sessionId, update);
    }
    if (childStatus === "idle" && state.globalCallbacks.onSessionBusyChange) {
      state.globalCallbacks.onSessionBusyChange(sessionId, false);
    }
    return;
  }

  const callbacks = state.activeCallbacks.get(sessionId);
  if (callbacks?.onStatusChange) {
    callbacks.onStatusChange(sessionId, status.type);
  }

  if (state.globalCallbacks.onSessionBusyChange) {
    state.globalCallbacks.onSessionBusyChange(sessionId, status.type === "busy");
  }

  if (status.type === "idle") {
    state.cleanupSession(sessionId);
  }
}

function handleSessionError(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const sessionId = eventProps.sessionID as string | undefined;
  if (!sessionId) return;

  // Tracked child sessions — update status to error
  if (state.trackedChildSessionIds.has(sessionId)) {
    if (state.globalCallbacks.onChildSessionUpdate) {
      state.globalCallbacks.onChildSessionUpdate(sessionId, {
        status: "error",
        lastActivity: new Date().toISOString(),
        completedAt: Date.now(),
      });
    }
    if (state.globalCallbacks.onSessionBusyChange) {
      state.globalCallbacks.onSessionBusyChange(sessionId, false);
    }
    return;
  }

  const callbacks = state.activeCallbacks.get(sessionId);
  const messageId = state.activeMessageIds.get(sessionId) || sessionId;
  if (callbacks?.onError) {
    const rawError = eventProps.error;
    const errorCategory = (eventProps.errorCategory as string) || undefined;
    let errorMsg = "Erro na sessão";
    if (typeof rawError === "string") {
      errorMsg = rawError;
    } else if (rawError && typeof rawError === "object") {
      const errObj = rawError as { name?: string; data?: { message?: string }; message?: string };
      errorMsg = errObj.data?.message || errObj.message || errObj.name || errorMsg;
    }
    callbacks.onError(messageId, errorMsg, errorCategory);
  }
  // NÃO deletar activeCallbacks aqui — session.idle sempre vem após session.error
  // (garantido pelo ghost-server) e precisa dos callbacks pra disparar processNextInQueue
  // via onStatusChange("idle"). cleanupSession() no handleSessionIdle cuida da limpeza.
  state.textAccumulators.delete(messageId);
  state.thinkingAccumulators.delete(messageId);
}

function handleSessionRetrying(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const sessionId = eventProps.sessionID as string | undefined;
  if (!sessionId) return;

  const callbacks = state.activeCallbacks.get(sessionId);
  if (callbacks?.onRetrying) {
    callbacks.onRetrying(
      eventProps.attempt as number,
      eventProps.maxAttempts as number,
      (eventProps.reason as string) || "",
    );
  }
}

// ─── Compaction & context events ─────────────────────────────────────

function handleSessionCompacted(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const sessionId = eventProps.sessionID as string | undefined;
  const newTokens = eventProps.newTokens as number | undefined;
  const contextLimit = eventProps.contextLimit as number | undefined;
  if (sessionId) {
    console.log(`[GhostProvider] Sessão ${sessionId} compactada (newTokens=${newTokens}, contextLimit=${contextLimit})`);
    if (newTokens != null && state.globalCallbacks.onContextUsage) {
      if (!contextLimit) {
        console.warn("[GhostProvider] session.compacted sem contextLimit — usando fallback. Verifique versão do ghost-server.");
      }
      const limit = contextLimit || 128000;
      state.globalCallbacks.onContextUsage(sessionId, {
        estimatedTokens: newTokens,
        contextLimit: limit,
        usage: Math.round((newTokens / limit) * 1000) / 1000,
        messageCount: 2, // after compaction: system + summary
      });
    }
  }
}

function handleSessionContext(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const sessionId = eventProps.sessionID as string | undefined;
  const estimatedTokens = eventProps.estimatedTokens as number | undefined;
  const contextLimit = eventProps.contextLimit as number | undefined;
  const usage = eventProps.usage as number | undefined;
  const messageCount = eventProps.messageCount as number | undefined;
  const breakdown = eventProps.breakdown as { conversation: number; system: number; toolDefs: number } | undefined;
  const model = eventProps.model as string | undefined;

  if (!sessionId || estimatedTokens == null || !state.globalCallbacks.onContextUsage) return;

  // SDK data sends contextLimit=0 and usage=0 — compute from model default or use raw tokens
  const hasRealLimit = contextLimit != null && contextLimit > 0;
  const limit = hasRealLimit ? contextLimit : 200000; // fallback for SDK sessions
  const usagePct = hasRealLimit && usage != null ? usage : Math.round((estimatedTokens / limit) * 1000) / 1000;

  state.globalCallbacks.onContextUsage(sessionId, {
    estimatedTokens,
    contextLimit: limit,
    usage: usagePct,
    messageCount: messageCount || 0,
    ...(breakdown ? { breakdown } : {}),
    ...(model ? { model } : {}),
  });
}

function handleSessionQuota(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const sessionId = eventProps.sessionID as string | undefined;
  const usedRequests = eventProps.usedRequests as number | undefined;
  const remainingPct = eventProps.remainingPct as number | undefined;
  const resetDate = eventProps.resetDate as string | undefined;
  const isUnlimited = eventProps.isUnlimited as boolean | undefined;

  if (!sessionId || !state.globalCallbacks.onQuotaUsage) return;

  state.globalCallbacks.onQuotaUsage(sessionId, {
    usedRequests: usedRequests ?? 0,
    remainingPct: remainingPct ?? 100,
    resetDate: resetDate ?? '',
    isUnlimited: isUnlimited ?? false,
  });
}

function handleSessionSummary(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const sessionId = eventProps.sessionID as string | undefined;
  if (!sessionId || !state.globalCallbacks.onSessionSummary) return;

  const models = eventProps.models as Record<string, {
    requests: number;
    cost: number;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  }> | undefined;

  const codeChanges = eventProps.codeChanges as {
    filesModified: string[];
    linesAdded: number;
    linesRemoved: number;
  } | null | undefined;

  state.globalCallbacks.onSessionSummary(sessionId, {
    shutdownType: (eventProps.shutdownType as string) ?? "routine",
    totalAPIDurationMs: (eventProps.totalAPIDurationMs as number) ?? 0,
    totalPremiumRequests: (eventProps.totalPremiumRequests as number) ?? 0,
    models: models ?? {},
    codeChanges: codeChanges ?? null,
  });
}

// ─── Permission, question, todolist events ───────────────────────────────

function handlePermissionAsked(
  eventProps: Record<string, unknown>,
  config: GhostProviderConfig,
  getHeaders: (directory?: string) => Record<string, string>,
): void {
  const reqId = (eventProps as { requestID?: string }).requestID;
  const permSessionId = (eventProps as { sessionID?: string }).sessionID;
  const permTool = (eventProps as { tool?: string }).tool;
  if (reqId && permSessionId) {
    console.log(
      `[GhostProvider] Auto-aprovando permissão para "${permTool}" (req=${reqId})`,
    );
    fetch(
      `${config.baseUrl}/session/${permSessionId}/permissions/${reqId}`,
      {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({ answers: [] }),
      },
    ).catch((err) =>
      console.error("[GhostProvider] Erro ao auto-aprovar permissão:", err),
    );
  }
}

function handleQuestionAsked(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const question = eventProps as unknown as QuestionRequest;
  if (question?.id && state.globalCallbacks.onQuestionAsked) {
    state.globalCallbacks.onQuestionAsked(question);
  }
}

function handleDelegateProposed(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const proposal = eventProps as unknown as DelegateProposal;
  if (proposal?.id && state.globalCallbacks.onDelegateProposed) {
    state.globalCallbacks.onDelegateProposed(proposal);
  }
}

/**
 * When a delegation is accepted, an independent session was created in the target agent.
 * Reload the session list so it appears in the sidebar immediately.
 */
function handleDelegateAccepted(
  eventProps: Record<string, unknown>,
): void {
  const sessionID = (eventProps as { sessionID?: string }).sessionID;
  if (!sessionID) return;

  // Reload sessions so the new agent session shows up in the sidebar
  void useChatStore.getState().loadSessions();
}

function handleQuestionResolved(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const requestId = (eventProps as { requestID?: string }).requestID;
  if (requestId && state.globalCallbacks.onQuestionResolved) {
    state.globalCallbacks.onQuestionResolved(requestId);
  }
}

function handleTodoUpdated(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const sessionId = eventProps.sessionID as string | undefined;
  const todos = eventProps.todos as TodoItem[] | undefined;
  if (sessionId && todos && state.globalCallbacks.onTodoUpdated) {
    state.globalCallbacks.onTodoUpdated(sessionId, todos);
  }
}

// ─── Child session events ────────────────────────────────────────────

function handleSessionCreated(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const sessionInfo = eventProps.info as {
    id: string;
    parentID?: string;
    title?: string;
    toolCallId?: string;
    agentId?: string;
    agentName?: string;
    agentEmoji?: string;
    agentAvatar?: string;
    agent?: { id: string; name: string; emoji: string; role: string; avatar?: string };
  } | undefined;
  if (!sessionInfo) return;

  const childSessionId = sessionInfo.id;
  const parentSessionId = sessionInfo.parentID;
  if (!parentSessionId) return;

  // Agent identity from the SSE event (set when sub-agent has a persona).
  // Supports both flat fields (subagent-persona) and nested agent object (invoke tool).
  const agentInfo = sessionInfo.agent?.name ? sessionInfo.agent : undefined;
  const agentFields = sessionInfo.agentId
    ? { agentId: sessionInfo.agentId, agentName: sessionInfo.agentName, agentEmoji: sessionInfo.agentEmoji, agentAvatar: sessionInfo.agentAvatar }
    : {};

  // Tool call linkage — allows the frontend to map ToolStep → ChildSession directly.
  const toolCallField = sessionInfo.toolCallId ? { toolCallId: sessionInfo.toolCallId } : {};

  const pending = state.pendingSubtasks.get(parentSessionId);
  if (!pending) {
    const minimalInfo: ChildSessionInfo = {
      sessionId: childSessionId,
      parentSessionId,
      description: sessionInfo.title || "Sub-agent",
      agent: agentInfo ? "invoke" : "general",
      status: "running",
      messageCount: 0,
      toolCount: 0,
      lastActivity: new Date().toISOString(),
      ...agentFields,
      ...toolCallField,
      agentInfo,
    };
    state.trackedChildSessionIds.add(childSessionId);
    state.childSessionCounts.set(childSessionId, { messageCount: 0, toolCount: 0 });
    state.childCompletedTools.set(childSessionId, []);
    if (state.globalCallbacks.onChildSessionCreated) {
      state.globalCallbacks.onChildSessionCreated(minimalInfo);
    }
    return;
  }

  state.pendingSubtasks.delete(parentSessionId);

  const childInfo: ChildSessionInfo = {
    sessionId: childSessionId,
    parentSessionId,
    description: pending.description || "Sub-agent",
    agent: agentInfo ? "invoke" : (pending.agent || "general"),
    status: "running",
    messageCount: 0,
    toolCount: 0,
    lastActivity: new Date().toISOString(),
    ...agentFields,
    ...toolCallField,
    agentInfo,
  };

  state.trackedChildSessionIds.add(childSessionId);
  state.childSessionCounts.set(childSessionId, { messageCount: 0, toolCount: 0 });
  state.childCompletedTools.set(childSessionId, []);

  if (state.globalCallbacks.onChildSessionCreated) {
    state.globalCallbacks.onChildSessionCreated(childInfo);
  }
}

// ─── Callbacks de reconexão ─────────────────────────────────────────

/**
 * Helper: insere ou atualiza um ToolStep no array pelo ID.
 */
function upsertStep(steps: ToolStep[], step: ToolStep): ToolStep[] {
  const idx = steps.findIndex((es) => es.id === step.id);
  return idx >= 0
    ? steps.map((es, i) => (i === idx ? step : es))
    : [...steps, step];
}

/**
 * Cria e registra activeCallbacks para uma sessão detectada como busy
 * após refresh de página. Isso permite que eventos SSE de text/tool/thinking
 * atualizem o streamingMessage do chatStore em tempo real.
 *
 * Sem isso, eventos SSE são silenciosamente descartados porque handlePartDelta
 * e handlePartUpdated exigem activeCallbacks para rotear eventos para a store.
 */
export function registerReconnectCallbacks(
  sessionId: string,
  state: StreamingState,
): void {
  // Não sobrescrever callbacks existentes (ex: de um sendMessage em andamento)
  if (state.activeCallbacks.has(sessionId)) return;

  // ── rAF batching for reconnect deltas ──
  // Same pattern as streaming-actions.ts: accumulate text/thinking deltas
  // in buffers and flush once per frame instead of setState per token.
  let textDeltaBuffer = "";
  let thinkingDeltaBuffer = "";
  let lastDeltaMessageId = "";
  let deltaRafId: number | null = null;

  const flushReconnectDeltas = () => {
    deltaRafId = null;
    const textBatch = textDeltaBuffer;
    const thinkingBatch = thinkingDeltaBuffer;
    const msgId = lastDeltaMessageId;
    textDeltaBuffer = "";
    thinkingDeltaBuffer = "";

    if (!textBatch && !thinkingBatch) return;

    useChatStore.setState((s) => {
      const sm = s.streamingMessage;

      if (sm?.id === msgId) {
        return {
          isStreaming: true,
          streamingMessage: {
            ...sm,
            content: textBatch ? sm.content + textBatch : sm.content,
            thinkingContent: thinkingBatch ? sm.thinkingContent + thinkingBatch : sm.thinkingContent,
          },
        };
      }

      // Novo messageId — commit anterior e começar novo
      if (sm) {
        const committed = s.messages.map((m) =>
          m.id === sm.id
            ? { ...m, content: sm.content || m.content, thinkingContent: sm.thinkingContent || m.thinkingContent || undefined, toolSteps: sm.toolSteps.length > 0 ? sm.toolSteps : m.toolSteps, isStreaming: false }
            : m,
        );
        const newMsg: ChatMessage = {
          id: msgId, role: "assistant", content: "", timestamp: new Date().toISOString(), isStreaming: true,
        };
        return {
          messages: [...committed, newMsg],
          isStreaming: true,
          streamingMessage: { id: msgId, content: textBatch, thinkingContent: thinkingBatch, toolSteps: [] },
        };
      }

      // Sem streamingMessage — criar
      const newMsg: ChatMessage = {
        id: msgId, role: "assistant", content: "", timestamp: new Date().toISOString(), isStreaming: true,
      };
      return {
        messages: [...s.messages, newMsg],
        isStreaming: true,
        streamingMessage: { id: msgId, content: textBatch, thinkingContent: thinkingBatch, toolSteps: [] },
      };
    });
  };

  const scheduleReconnectFlush = () => {
    if (deltaRafId === null) {
      deltaRafId = requestAnimationFrame(flushReconnectDeltas);
    }
  };

  const callbacks: Partial<AIStreamCallbacks> = {
    onTextDelta: (_messageId: string, delta: string) => {
      const store = useChatStore.getState();
      if (store.activeSessionId !== sessionId) return;
      lastDeltaMessageId = _messageId;
      textDeltaBuffer += delta;
      scheduleReconnectFlush();
    },

    onThinkingDelta: (_messageId: string, delta: string) => {
      const store = useChatStore.getState();
      if (store.activeSessionId !== sessionId) return;
      lastDeltaMessageId = _messageId;
      thinkingDeltaBuffer += delta;
      scheduleReconnectFlush();
    },

    onTextDone: (messageId: string, fullText: string) => {
      // Flush pending rAF deltas synchronously before committing — prevents
      // stale deltas from re-opening streaming state after commit.
      if (deltaRafId !== null) {
        cancelAnimationFrame(deltaRafId);
        deltaRafId = null;
      }
      flushReconnectDeltas();

      const store = useChatStore.getState();
      if (store.activeSessionId !== sessionId) return;

      useChatStore.setState((s) => {
        const sm = s.streamingMessage;
        const hasMsg = s.messages.some((m) => m.id === messageId);
        if (!hasMsg) return s;

        return {
          messages: s.messages.map((m) => {
            if (m.id === messageId) {
              return {
                ...m,
                content: fullText || sm?.content || m.content,
                thinkingContent: sm?.thinkingContent || m.thinkingContent || undefined,
                toolSteps: (sm?.toolSteps && sm.toolSteps.length > 0) ? sm.toolSteps : m.toolSteps,
                isStreaming: false,
              };
            }
            return m;
          }),
          streamingMessage: null,
          pendingCount: Math.max(0, s.pendingCount - 1),
        };
      });
    },

    onToolStart: (messageId: string, step: ToolStep) => {
      const store = useChatStore.getState();
      if (store.activeSessionId !== sessionId) return;

      useChatStore.setState((s) => {
        const sm = s.streamingMessage;

        if (sm && sm.id === messageId) {
          return {
            isStreaming: true,
            streamingMessage: { ...sm, toolSteps: upsertStep(sm.toolSteps, step) },
          };
        }

        // Novo messageId — commitar antigo e iniciar novo
        if (sm) {
          const committed = s.messages.map((m) =>
            m.id === sm.id
              ? {
                  ...m,
                  content: sm.content || m.content,
                  thinkingContent: sm.thinkingContent || m.thinkingContent || undefined,
                  toolSteps: sm.toolSteps.length > 0 ? sm.toolSteps : m.toolSteps,
                  isStreaming: false,
                }
              : m,
          );
          const newMsg: ChatMessage = {
            id: messageId,
            role: "assistant",
            content: "",
            timestamp: new Date().toISOString(),
            isStreaming: true,
          };
          return {
            messages: [...committed, newMsg],
            isStreaming: true,
            streamingMessage: { id: messageId, content: "", thinkingContent: "", toolSteps: [step] },
          };
        }

        // Sem streamingMessage
        const newMsg: ChatMessage = {
          id: messageId,
          role: "assistant",
          content: "",
          timestamp: new Date().toISOString(),
          isStreaming: true,
        };
        return {
          messages: [...s.messages, newMsg],
          isStreaming: true,
          streamingMessage: { id: messageId, content: "", thinkingContent: "", toolSteps: [step] },
        };
      });
    },

    onToolUpdate: (messageId: string, step: ToolStep) => {
      const store = useChatStore.getState();
      if (store.activeSessionId !== sessionId) return;

      useChatStore.setState((s) => {
        const sm = s.streamingMessage;
        if (sm && sm.id === messageId) {
          return {
            isStreaming: true,
            streamingMessage: { ...sm, toolSteps: upsertStep(sm.toolSteps, step) },
          };
        }
        return s;
      });
    },

    onStatusChange: (_sid: string, status: "idle" | "busy" | "retry") => {
      if (status === "busy") {
        useChatStore.setState({ retryInfo: null });
        return;
      }
      if (status === "idle") {
        // Flush pending rAF deltas before idle cleanup.
        if (deltaRafId !== null) {
          cancelAnimationFrame(deltaRafId);
          deltaRafId = null;
        }
        flushReconnectDeltas();

        setSuppressLoadMessages(sessionId, false);

        const store = useChatStore.getState();
        if (store.activeSessionId !== sessionId) return;

        // Commitar estado final do streaming
        useChatStore.setState((s) => {
          const sm = s.streamingMessage;
          return {
            isStreaming: false,
            streamingMessage: null,
            pendingCount: 0,
            retryInfo: null,
            messages: s.messages.map((m) => {
              if (sm && m.id === sm.id && m.isStreaming) {
                const finalizedSteps = (sm.toolSteps.length > 0 ? sm.toolSteps : m.toolSteps)?.map(
                  (step) =>
                    step.status === "running"
                      ? { ...step, status: "completed" as const, completedAt: new Date().toISOString() }
                      : step,
                );
                return {
                  ...m,
                  content: sm.content || m.content,
                  thinkingContent: sm.thinkingContent || m.thinkingContent || undefined,
                  isStreaming: false,
                  toolSteps: finalizedSteps,
                };
              }
              if (!m.isStreaming) return m;
              const finalizedSteps = m.toolSteps?.map((step) =>
                step.status === "running"
                  ? { ...step, status: "completed" as const, completedAt: new Date().toISOString() }
                  : step,
              );
              return { ...m, isStreaming: false, toolSteps: finalizedSteps };
            }),
          };
        });

        // Safety net: when the parent session goes idle, force all child sessions
        // that are still "running" to "idle". This handles cases where the child
        // session.idle SSE arrived before session.created was processed (race condition),
        // or the child session events were lost (SDK provider, network issues).
        useChatStore.setState((s) => {
          const parentChilds = s.childSessionsMap?.[sessionId];
          if (!parentChilds || Object.keys(parentChilds).length === 0) return s;
          let changed = false;
          const updated = { ...parentChilds };
          for (const [childId, child] of Object.entries(updated)) {
            if (child.status === "running") {
              updated[childId] = { ...child, status: "idle", completedAt: Date.now(), lastActivity: new Date().toISOString() };
              changed = true;
            }
          }
          if (!changed) return s;
          const updatedChildSessions = { ...s.childSessions };
          for (const [childId, child] of Object.entries(updated)) {
            updatedChildSessions[childId] = child;
          }
          return {
            childSessions: updatedChildSessions,
            childSessionsMap: { ...s.childSessionsMap, [sessionId]: updated },
          };
        });

        // Remover de busySessionIds
        useChatStore.setState((s) => ({
          busySessionIds: s.busySessionIds.filter((id) => id !== sessionId),
        }));

        playSound("receive");

        // Recarregar mensagens do servidor e limpar callbacks
        store
          .loadMessages()
          .catch((err) => console.warn("[SSE reconnect] Erro no loadMessages pós-idle:", err));

        // Limpar callbacks de reconexão — sessão encerrou
        state.activeCallbacks.delete(sessionId);
      }
    },

    onError: (messageId: string, error: string, errorCategory?: string) => {
      // Flush pending rAF deltas before error handling.
      if (deltaRafId !== null) {
        cancelAnimationFrame(deltaRafId);
        deltaRafId = null;
      }
      textDeltaBuffer = "";
      thinkingDeltaBuffer = "";

      // Rastrear erro para indicador de status da sidebar
      useChatStore.setState((s) => ({
        errorSessionIds: (s.errorSessionIds ?? []).includes(sessionId)
          ? s.errorSessionIds
          : [...(s.errorSessionIds ?? []), sessionId],
      }));

      const store = useChatStore.getState();
      if (store.activeSessionId !== sessionId) return;

      setSuppressLoadMessages(sessionId, false);
      useChatStore.setState((s) => {
        const sm = s.streamingMessage;
        const partialContent = sm?.content || "";
        return {
          isStreaming: false,
          streamingMessage: null,
          pendingCount: 0,
          retryInfo: null,
          messages: s.messages.map((m) => {
            if (m.id === messageId || m.id === sm?.id) {
              return {
                ...m,
                content: partialContent,
                isStreaming: false,
                errorDetail: error,
                errorCategory: errorCategory || "model_error",
              };
            }
            return m;
          }),
        };
      });

      // Limpeza
      state.activeCallbacks.delete(sessionId);
    },

    onRetrying: (attempt: number, maxAttempts: number, reason: string) => {
      const store = useChatStore.getState();
      if (store.activeSessionId !== sessionId) return;
      useChatStore.setState({ retryInfo: { attempt, maxAttempts, reason } });
    },
  };

  state.activeCallbacks.set(sessionId, callbacks);
  console.log(`[SSE] Callbacks de reconexão registrados para sessão ${sessionId.substring(0, 8)}`);
}

// ─── Reconciliação de sessões ativas ─────────────────────────────────

/**
 * Trata o evento "active.sessions" enviado pelo hub SSE ao conectar.
 * Reconcilia os busySessionIds do frontend com o estado real do engine —
 * marca sessões como busy/idle com base no que está realmente ativo no servidor.
 * Isso é crítico para refresh de página no Electron: sem isso, todos os
 * indicadores mostram idle mesmo que o engine esteja processando.
 */
function handleActiveSessions(
  eventProps: Record<string, unknown>,
  state: StreamingState,
): void {
  const sessionIds = eventProps.sessionIds as string[] | undefined;
  if (!sessionIds) return;

  // Marcar todas as sessões ativas como busy (via callback se disponível, senão direto)
  for (const sessionId of sessionIds) {
    if (state.globalCallbacks.onSessionBusyChange) {
      state.globalCallbacks.onSessionBusyChange(sessionId, true);
    }
    // Registrar callbacks de reconexão para que eventos SSE de text/tool/thinking
    // sejam processados em tempo real (sem isso, eventos são silenciosamente
    // descartados porque handlePartDelta/handlePartUpdated exigem activeCallbacks).
    registerReconnectCallbacks(sessionId, state);
  }

  // Reconciliar estado de streaming direto via chatStore — NÃO pode depender de
  // globalCallbacks porque active.sessions dispara ao conectar SSE, que pode
  // acontecer ANTES de registerGlobalCallbacks() ser chamado (race condition
  // no refresh de página: SSE conecta durante bridge.initialize(), callbacks
  // registrados após initializeBridge() resolver).
  const chatState = useChatStore.getState();
  const { busySessionIds } = chatState;

  // Reconciliar busySessionIds: adicionar sessões ativas e remover sessões
  // que estavam marcadas como busy mas não aparecem mais na lista do servidor
  // (evita indicadores de busy obsoletos após reconexão).
  const activeSet = new Set(sessionIds);
  useChatStore.setState((s) => {
    const kept = s.busySessionIds.filter((id) => activeSet.has(id));
    for (const sessionId of sessionIds) {
      if (!kept.includes(sessionId)) {
        kept.push(sessionId);
      }
    }
    return { busySessionIds: kept };
  });

  // Notificar via callback as sessões que deixaram de ser busy
  // (limpeza de indicadores visuais quando globalCallbacks já está disponível)
  for (const id of busySessionIds) {
    if (!activeSet.has(id) && state.globalCallbacks.onSessionBusyChange) {
      state.globalCallbacks.onSessionBusyChange(id, false);
    }
  }

  // Restaurar isStreaming — com delay porque activeSessionId pode não estar definido ainda
  // (restoreLastSession aguarda waitForProviderReady antes de defini-lo).
  // Retry com delay crescente — 10 tentativas × 500ms = 5s (cobre rede lenta e restore demorado).
  const MAX_RECONCILE_ATTEMPTS = 10;
  const reconcileIsStreaming = (attempt: number) => {
    const { activeSessionId, isStreaming } = useChatStore.getState();
    if (activeSessionId && sessionIds.includes(activeSessionId) && !isStreaming) {
      useChatStore.setState({ isStreaming: true });
      console.log(`[SSE] active.sessions: restored isStreaming for ${activeSessionId} (attempt ${attempt})`);
    } else if (!activeSessionId && attempt < MAX_RECONCILE_ATTEMPTS) {
      // activeSessionId ainda não definido — retry após curto delay
      setTimeout(() => reconcileIsStreaming(attempt + 1), 500);
    }
  };
  reconcileIsStreaming(1);

  console.log(`[SSE] active.sessions reconciliado: ${sessionIds.length} sessão(ões) busy`);
}

// ─── Plan events ─────────────────────────────────────────────────────

function handlePlanEvent(
  eventType: string,
  eventProps: Record<string, unknown>,
): void {
  if (eventProps && typeof eventProps === "object" && "id" in eventProps) {
    usePlansStore.getState().handlePlanEvent(eventType, eventProps as unknown as PlanMeta);
  }
}

// ─── Heartbeat events ────────────────────────────────────────────────

function handleHeartbeatAlert(eventProps: Record<string, unknown>): void {
  const ts = (eventProps.timestamp as number) || Date.now();
  const message = (eventProps.message as string) || "Heartbeat detectou algo que precisa de atenção.";

  // OS desktop notification — `tag` deduplicates at the OS level: if multiple
  // SSE clients somehow deliver the same event, the OS replaces the notification
  // instead of stacking duplicates.  The real fix for duplicate SSE connections
  // is the global AbortController in GhostProvider.startSSEListener().
  sendDesktopNotification(
    "🔔 Heartbeat Alert",
    message.slice(0, 200),
    `heartbeat-alert-${ts}`,
    () => {
      // Click on notification → open sidebar on Heartbeat tab
      useChatStore.setState({ sidebarOpen: true, sidebarTab: "notifications" });
    },
  );

  // Refresh sidebar data so NotificationsTabContent picks up the new alert
  globalThis.dispatchEvent(new Event("heartbeat-refresh"));
}
