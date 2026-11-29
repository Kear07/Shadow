/**
 * Pure conversion functions: ghost-server wire format → @shadow/shared types.
 *
 * No side effects, no state — easy to test in isolation.
 */

import type { ChatMessage, ToolStep, FileAttachment } from "@shadow/shared";
import type { MessageEntry, TextPart, ReasoningPart, ToolPart, FilePart } from "./types";

/** Regex to strip base64-embedded images from markdown (legacy format) */
const BASE64_IMAGE_RE = /!\[[^\]]*\]\(data:image\/[^;]+;base64,[^)]+\)/g;

/**
 * Convert a raw ToolPart from the wire format into a ChatMessage-ready ToolStep.
 */
export function convertToolPart(toolPart: ToolPart): ToolStep {
  const state = toolPart.state;

  if (!state) {
    return {
      id: toolPart.id,
      toolName: toolPart.tool,
      toolCallId: toolPart.toolCallId,
      status: "running",
      startedAt: new Date().toISOString(),
    };
  }

  let status: "running" | "completed" | "error" = "running";
  if (state.status === "completed") status = "completed";
  else if (state.status === "error") status = "error";

  const { result, error, completedAt } = extractResultAndError(state);
  const startedAt = extractStartedAt(state);
  const metadata = extractMetadata(toolPart, state);

  return {
    id: toolPart.id,
    toolName: toolPart.tool,
    toolCallId: toolPart.toolCallId,
    status,
    args: typeof state.input === "string"
      ? (() => { try { return JSON.parse(state.input); } catch { return { raw: state.input }; } })()
      : (state.input as Record<string, unknown> | undefined),
    result,
    error,
    startedAt,
    completedAt,
    metadata,
  };
}

function extractResultAndError(state: NonNullable<ToolPart['state']>): { result?: string; error?: string; completedAt?: string } {
  if (state.status === "completed") {
    const completedAt = state.time && typeof state.time.end === "number"
      ? new Date(state.time.end).toISOString()
      : undefined;
    return { result: state.output, completedAt };
  }
  if (state.status === "error") {
    const completedAt = state.time && typeof state.time.end === "number"
      ? new Date(state.time.end).toISOString()
      : undefined;
    return { error: state.error, completedAt };
  }
  return {};
}

function extractStartedAt(state: NonNullable<ToolPart['state']>): string {
  try {
    const stateWithTime = state as { time?: { start?: number } };
    if (stateWithTime.time && typeof stateWithTime.time.start === "number" && stateWithTime.time.start > 0) {
      return new Date(stateWithTime.time.start).toISOString();
    }
  } catch {
    // Keep the default
  }
  return new Date().toISOString();
}

function extractMetadata(toolPart: ToolPart, state: NonNullable<ToolPart['state']>): Record<string, unknown> | undefined {
  const partMeta = (toolPart as unknown as { metadata?: Record<string, unknown> }).metadata;
  const stateMeta = (state as unknown as { metadata?: Record<string, unknown> }).metadata;
  if (partMeta || stateMeta) {
    return { ...partMeta, ...stateMeta };
  }
  return undefined;
}

/**
 * Convert a FilePart into a FileAttachment.
 */
function convertFilePart(p: FilePart): FileAttachment {
  const isDataUrl = p.url && p.url.startsWith("data:");
  const isFilePath = p.url && !isDataUrl && p.url.length > 0 && !p.url.startsWith("http");
  return {
    id: p.id,
    name: p.filename ?? "imagem",
    size: 0,
    type: p.mime,
    content: (isDataUrl || isFilePath) ? p.url : undefined,
    previewUrl: isDataUrl ? p.url : undefined,
  };
}

/** Build tokens metadata from raw info. */
function convertTokens(info: MessageEntry["info"]): ChatMessage["tokens"] {
  if (!info.tokens?.total) return undefined;
  const t = info.tokens;
  const hasCache = !!(t.cache?.read || t.cache?.write);
  return {
    input: t.input ?? 0,
    output: t.output ?? 0,
    reasoning: t.reasoning ?? 0,
    total: t.total!,
    cache: hasCache
      ? { read: (t.cache?.read ?? 0), write: (t.cache?.write ?? 0) }
      : undefined,
  };
}

/** Convert a single MessageEntry into a ChatMessage, or null if it should be skipped. */
function convertEntry(entry: MessageEntry): ChatMessage | null {
  const info = entry.info;
  const parts = entry.parts || [];

  // Skip synthetic messages
  if (info.agent === "compaction" || info.agent === "retry") return null;

  const role = info.role as string;
  if (role !== "user" && role !== "assistant") return null;

  const textParts = parts.filter((p): p is TextPart => p.type === "text");
  const content = textParts
    .map((p) => (p.text ?? "").replaceAll(BASE64_IMAGE_RE, "").trim())
    .filter(Boolean)
    .join("");

  const reasoningParts = parts.filter((p): p is ReasoningPart => p.type === "reasoning");
  const thinkingContent = reasoningParts.map((p) => p.text || "").join("");

  const toolParts = parts.filter((p): p is ToolPart => p.type === "tool");
  const toolSteps: ToolStep[] = toolParts.map((p) => convertToolPart(p));

  const fileParts = parts.filter((p): p is FilePart => p.type === "file");
  const attachments: FileAttachment[] | undefined =
    fileParts.length > 0 ? fileParts.map(convertFilePart) : undefined;

  const isPersistedError = role === "assistant" && info.finish === "error" && content.length > 0;

  const hasVisibleContent =
    isPersistedError ||
    content.length > 0 ||
    toolSteps.length > 0 ||
    thinkingContent.length > 0 ||
    (attachments && attachments.length > 0);
  if (!hasVisibleContent) return null;

  return {
    id: info.id,
    role: role,
    content: isPersistedError ? "" : content,
    timestamp: new Date(info.time.created).toISOString(),
    toolSteps: toolSteps.length > 0 ? toolSteps : undefined,
    thinkingContent: thinkingContent || undefined,
    attachments,
    compacted: info.summary ? true : undefined,
    agentId: info.agentId || undefined,
    agentName: info.agentName || undefined,
    agentEmoji: info.agentEmoji || undefined,
    errorDetail: isPersistedError ? content : undefined,
    errorCategory: isPersistedError ? "model_error" : undefined,
    modelId: info.modelId || undefined,
    providerId: info.providerId || undefined,
    durationMs: info.durationMs || undefined,
    ttftMs: info.ttftMs || undefined,
    interTokenLatencyMs: info.interTokenLatencyMs || undefined,
    workingDirectory: info.workingDirectory || undefined,
    tokens: convertTokens(info),
    cost: info.cost || undefined,
  };
}

/**
 * Convert an array of raw MessageEntry from the wire format into ChatMessage[].
 */
export function convertMessages(rawMessages: MessageEntry[]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  for (const entry of rawMessages) {
    const msg = convertEntry(entry);
    if (msg) messages.push(msg);
  }
  return messages;
}
