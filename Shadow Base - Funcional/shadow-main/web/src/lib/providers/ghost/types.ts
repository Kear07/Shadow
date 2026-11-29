/**
 * Internal types for the Wolf SSE provider.
 *
 * These mirror the ghost-server wire format. They are NOT shared types —
 * conversion to @shadow/shared types happens in converters.ts.
 */

import type { AIModelConfig, AIStreamCallbacks } from "@shadow/shared";

// ─── Wire types (ghost-server → SSE) ──────────────────────────────────

export interface MessageInfo {
  id: string;
  sessionID: string;
  role: "user" | "assistant";
  time: { created: number };
  finish?: string;
  agent?: string;
  agentId?: string;
  agentName?: string;
  agentEmoji?: string;
  summary?: boolean;
  error?: { name?: string; data?: { message?: string } };
  // Per-message metadata
  modelId?: string;
  providerId?: string;
  durationMs?: number;
  ttftMs?: number;
  interTokenLatencyMs?: number;
  workingDirectory?: string;
  tokens?: {
    input: number;
    output: number;
    reasoning: number;
    total?: number;
    cache?: { read: number; write: number };
  };
  cost?: number;
}

export interface AssistantMessageInfo extends MessageInfo {
  role: "assistant";
}

export interface TextPart {
  id: string;
  type: "text";
  sessionID: string;
  messageID: string;
  text: string;
}

export interface ReasoningPart {
  id: string;
  type: "reasoning";
  sessionID: string;
  messageID: string;
  text?: string;
}

export interface ToolPart {
  id: string;
  type: "tool";
  sessionID: string;
  messageID: string;
  tool: string;
  /** LLM's tool_call_id — used to link ToolStep → ChildSession */
  toolCallId?: string;
  state?: {
    status: "pending" | "running" | "completed" | "error";
    input?: string;
    output?: string;
    error?: string;
    time?: { start?: number; end?: number };
  };
}

export interface FilePart {
  id: string;
  type: "file";
  sessionID: string;
  messageID: string;
  mime: string;
  filename?: string;
  url: string;
}

export type Part =
  | TextPart
  | ReasoningPart
  | ToolPart
  | FilePart
  | { id: string; type: string; sessionID: string; messageID: string; [key: string]: unknown };

export interface MessageEntry {
  info: MessageInfo;
  parts: Part[];
}

export interface SSEEvent {
  type: string;
  properties: Record<string, unknown>;
}

// ─── Provider config ─────────────────────────────────────────────────

export interface GhostProviderConfig {
  /** Base URL of ghost-server (e.g. http://127.0.0.1:4080) */
  baseUrl: string;
  /** Working directory scope for ghost-server */
  directory: string;
  /** Default model to use */
  model: AIModelConfig;

  // ─── Hooks de tempo (injeção de dependência para testes) ────────
  /** Scheduler para delays — padrão: setTimeout real. Retorna handle de cancelamento. */
  schedule?: (callback: () => void, delayMs: number) => unknown;
  /** Clock — padrão: Date.now(). Usado para calcular uptime do SSE. */
  now?: () => number;
}

export const DEFAULT_CONFIG: GhostProviderConfig = {
  baseUrl: "http://127.0.0.1:4080",
  directory: ".",
  model: {
    providerID: "github-copilot",
    modelID: "claude-opus-4.6",
  },
};

// ─── Callback subset used by globalCallbacks ─────────────────────────

export type GlobalCallbackKeys =
  | "onQuestionAsked"
  | "onQuestionResolved"
  | "onDelegateProposed"
  | "onTodoUpdated"
  | "onSessionBusyChange"
  | "onSessionNewContent"
  | "onChildSessionCreated"
  | "onChildSessionUpdate"
  | "onContextUsage"
  | "onQuotaUsage"
  | "onSessionSummary";

export type GlobalCallbacks = Partial<Pick<AIStreamCallbacks, GlobalCallbackKeys>>;

// ─── Model registry minimal interface (avoids circular import) ───────

export interface ModelRegistryLike {
  getAll(): Array<{ id: string; supportsThinking?: boolean }>;
}
