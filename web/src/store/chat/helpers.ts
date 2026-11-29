/**
 * Pure helpers and module-level mutable state for the chat store.
 *
 * All functions here are pure or operate on module-level caches.
 * They do NOT import from chatStore (no circular deps).
 */

import type { ChatMessage } from "@shadow/shared";
import { getActiveBridge } from "../providerStore";
import { useSettingsStore } from "../settingsStore";
import type { ChatState } from "./types";

// ─── Message Window Pruning ──────────────────────────────────────

/**
 * Maximum number of messages kept in memory.
 * When exceeded after new messages arrive, the oldest are discarded
 * and `hasMoreMessages` is set to true so they can be re-fetched.
 */
export const MAX_MESSAGES_IN_MEMORY = 200;

/**
 * Prunes old messages from the beginning of the array when it exceeds
 * MAX_MESSAGES_IN_MEMORY.  Returns the pruned array and whether pruning
 * occurred (so the caller can set hasMoreMessages accordingly).
 */
export function pruneOldMessages(messages: ChatMessage[]): { messages: ChatMessage[]; pruned: boolean } {
  if (messages.length <= MAX_MESSAGES_IN_MEMORY) {
    return { messages, pruned: false };
  }
  return {
    messages: messages.slice(messages.length - MAX_MESSAGES_IN_MEMORY),
    pruned: true,
  };
}

// ─── Helpers de Notificação e Som ─────────────────────────────────

/**
 * Envia uma notificação desktop via browser Notification API.
 * Só envia se a permissão já foi concedida.
 */
export function sendDesktopNotification(
  title: string,
  body: string,
  tag?: string,
  onClick?: () => void,
): void {
  try {
    if (typeof Notification === 'undefined') return;
    if (Notification.permission !== 'granted') return;

    const n = new Notification(title, {
      body,
      icon: '/favicon.ico',
      silent: true, // O som é gerenciado separadamente
      // `tag` deduplica: mesma tag = substitui a anterior ao invés de empilhar
      ...(tag ? { tag } : {}),
    });

    if (onClick) {
      n.onclick = () => {
        window.focus();
        onClick();
        n.close();
      };
    }
  } catch {
    // Notificações não suportadas — ignorar silenciosamente
  }
}

// ─── Provider Directory Sync ─────────────────────────────────────

/**
 * Sincroniza o diretório de trabalho no provider (GhostProvider.config.directory).
 * DEVE ser chamado sempre que state.workingDirectory mudar.
 */
export function syncProviderDirectory(dir: string | null): void {
  try {
    const bridge = getActiveBridge();
    bridge?.ai?.updateDirectory?.(dir);
  } catch {
    // Provider não inicializado — ok
  }
}

// ─── Model Validation ────────────────────────────────────────────

/**
 * Valida se o selectedModel atual é válido para os providers autenticados.
 * Se não for, atualiza para o modelo default disponível.
 */
export function validateAndFixSelectedModel(): void {
  const bridge = getActiveBridge();
  if (!bridge) return;

  const availableModels = bridge.models.getAll();

  // Aguardar modelos carregarem antes de validar
  if (availableModels.length === 0) return;

  const currentModel = useSettingsStore.getState().selectedModel;
  const isValid = currentModel && availableModels.some((m) => m.id === currentModel);

  const defaultModel = bridge.models.getDefault();

  if (!isValid) {
    if (defaultModel) {
      console.log(`[chatStore] Modelo "${currentModel || '(vazio)'}" inválido, usando "${defaultModel.id}"`);
      useSettingsStore.getState().setSelectedModel(defaultModel.id);
    } else {
      console.log(`[chatStore] Modelo "${currentModel || '(vazio)'}" inválido, usando "${availableModels[0].id}"`);
      useSettingsStore.getState().setSelectedModel(availableModels[0].id);
    }
  }
}

// ─── Suppress LoadMessages (per-session) ─────────────────────────

/**
 * Controla se o loadMessages deve ser suprimido, POR SESSÃO.
 * Quando isStreaming é true e loadMessages é chamado pelo idle,
 * devemos evitar sobrescrever o estado de streaming.
 */
const suppressLoadMessagesMap: Record<string, boolean> = {};

export function isSuppressLoadMessages(sessionId: string | null): boolean {
  return sessionId ? (suppressLoadMessagesMap[sessionId] ?? false) : false;
}

export function setSuppressLoadMessages(sessionId: string | null, value: boolean): void {
  if (!sessionId) return;
  if (value) {
    suppressLoadMessagesMap[sessionId] = true;
  } else {
    delete suppressLoadMessagesMap[sessionId];
  }
}

export function clearAllSuppressLoadMessages(): void {
  for (const key of Object.keys(suppressLoadMessagesMap)) {
    delete suppressLoadMessagesMap[key];
  }
}

// ─── Client-Side Data Cache ──────────────────────────────────────

/**
 * Cache module-level de dados client-side por sessão.
 * Reservado para campos client-only que não existem no servidor.
 */
export const clientSideDataCache = new Map<string, Map<string, Partial<ChatMessage>>>();

/** Sets client-side data for a session in the cache */
export function setClientSideCache(sessionId: string, data: Map<string, Partial<ChatMessage>>) {
  clientSideDataCache.set(sessionId, data);
}

/** Removes client-side data for a session from the cache */
export function deleteClientSideCache(sessionId: string) {
  clientSideDataCache.delete(sessionId);
}

/** Aplica dados client-side do cache nas mensagens vindas da API */
export function mergeClientSideData(sessionId: string, messages: ChatMessage[]): ChatMessage[] {
  const cache = clientSideDataCache.get(sessionId);
  if (!cache || cache.size === 0) return messages;
  return messages.map((m) => {
    const cd = cache.get(m.id);
    return cd ? { ...m, ...cd } : m;
  });
}

/**
 * Re-injects childSessionId into toolSteps from server (client-only field).
 */
function mergeToolStepChildIds(
  toolSteps: import("@shadow/shared").ToolStep[],
  childIds: Map<string, string>,
): import("@shadow/shared").ToolStep[] {
  return toolSteps.map((step) => {
    const childId = childIds.get(step.id);
    return childId && !step.childSessionId ? { ...step, childSessionId: childId } : step;
  });
}

/**
 * Merge client-side-only fields (errorDetail, errorCategory, childSessionId
 * on toolSteps) from the current store state into newly fetched messages.
 * Used by paginated loadMessages.
 */
export function mergeClientSideDataFromState(state: ChatState, messages: ChatMessage[]): ChatMessage[] {
  const { clientData, stepChildIds } = collectClientFields(state.messages);
  if (clientData.size === 0 && stepChildIds.size === 0) return messages;

  return messages.map((m) => {
    const cd = clientData.get(m.id);
    const childIds = stepChildIds.get(m.id);
    let merged = cd ? { ...m, ...cd } : m;
    if (childIds && merged.toolSteps?.length) {
      merged = { ...merged, toolSteps: mergeToolStepChildIds(merged.toolSteps, childIds) };
    }
    return merged;
  });
}

/** Collect client-only fields from messages for re-hydration after server fetch. */
function collectClientFields(messages: ChatMessage[]) {
  type ClientFields = Pick<ChatMessage, 'errorDetail' | 'errorCategory'>;
  const clientData = new Map<string, ClientFields>();
  const stepChildIds = new Map<string, Map<string, string>>();

  for (const m of messages) {
    if (m.errorDetail || m.errorCategory) {
      clientData.set(m.id, { errorDetail: m.errorDetail, errorCategory: m.errorCategory });
    }
    if (!m.toolSteps?.length) continue;
    const stepMap = new Map<string, string>();
    for (const step of m.toolSteps) {
      if (step.childSessionId) stepMap.set(step.id, step.childSessionId);
    }
    if (stepMap.size > 0) stepChildIds.set(m.id, stepMap);
  }

  return { clientData, stepChildIds };
}

// ─── Loading Sessions Flag ───────────────────────────────────────

/** Flag para evitar múltiplas chamadas simultâneas de loadSessions */
let _isLoadingSessions = false;
export function isLoadingSessions(): boolean { return _isLoadingSessions; }
export function setIsLoadingSessions(v: boolean): void { _isLoadingSessions = v; }

/** Flag para calcular a tab inicial apenas na primeira carga */
let _initialTabResolved = false;
export function isInitialTabResolved(): boolean { return _initialTabResolved; }
export function setInitialTabResolved(v: boolean): void { _initialTabResolved = v; }

// ─── Provider Ready Promise ──────────────────────────────────────

/** Promise que resolve quando initializeProvider() completa */
let providerReadyPromise: Promise<void> | null = null;
let resolveProviderReady: (() => void) | null = null;

export function waitForProviderReady(): Promise<void> {
  if (!providerReadyPromise) return Promise.resolve();
  return providerReadyPromise;
}

export function ensureProviderReadyPromise(): void {
  if (!providerReadyPromise) {
    providerReadyPromise = new Promise<void>((resolve) => {
      resolveProviderReady = resolve;
    });
  }
}

export function resolveProviderReadyIfPending(): void {
  if (resolveProviderReady) {
    resolveProviderReady();
    resolveProviderReady = null;
  }
}

export function resetProviderReadyPromise(): void {
  providerReadyPromise = null;
  resolveProviderReady = null;
}
