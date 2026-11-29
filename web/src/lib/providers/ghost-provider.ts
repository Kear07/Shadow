/**
 * Implementação do AIProvider para ghost-server.
 *
 * Conecta a uma instância `ghost-server` local via fetch + SSE.
 * Usa prompt_async + SSE (/event) para streaming em tempo real.
 *
 * Não depende de SDKs externos — comunicação direta via HTTP/SSE.
 *
 * ─── Arquitetura ─────────────────────────────────────────────────
 * Este arquivo é o orquestrador fino. Lógica pesada vive em ghost/:
 *   types.ts          — Tipos wire, config, constantes
 *   streaming-state.ts — Estado mutável para streaming SSE
 *   converters.ts      — Funções de conversão puras (wire → ChatMessage)
 *   event-handlers.ts  — Dispatch de eventos SSE (switch decomposto)
 *   sse-connection.ts  — Conexão SSE via fetch + reconexão + parsing
 */

import type {
  AIProvider,
  AISession,
  AIStreamCallbacks,
  AIModelConfig,
  FileAttachment,
  ChatMessage,
  TodoItem,
} from "@shadow/shared";

import { useConnectionStore } from "@/store/connectionStore";
import { useSettingsStore } from "@/store/settingsStore";
import { trackConnectionEvent } from "@/lib/telemetry";
import type { GhostProviderConfig, GlobalCallbacks, ModelRegistryLike } from "./ghost/types";
import { DEFAULT_CONFIG } from "./ghost/types";
import { StreamingState } from "./ghost/streaming-state";
import { convertMessages } from "./ghost/converters";
import { handleSSEEvent, registerReconnectCallbacks } from "./ghost/event-handlers";
import { startSSEConnection } from "./ghost/sse-connection";
import { useFlagsStore } from "@/store/flagsStore";
import { FLAGS } from "@/lib/flag-keys";
import { getSessionDisabledMcpServers, getSessionDisabledSkills } from "@/lib/session-helpers";

// ─── Helpers ─────────────────────────────────────────────────────

type TextPartInput = { type: "text"; text: string };
type FilePartInput = { type: "file"; mime: string; filename?: string; url: string; filePath?: string; size?: number };

/** Append a single attachment to the parts array, handling inline vs data-url vs path. */
function appendAttachmentPart(
  att: FileAttachment,
  parts: Array<TextPartInput | FilePartInput>,
): void {
  const kind = att.contentKind || (att.content!.startsWith("data:") ? "data-url" : "path");

  if (kind === "inline") {
    const textPart = parts[0];
    if (textPart && textPart.type === "text") {
      textPart.text += `\n\n<file name="${att.name}">\n${att.content}\n</file>`;
    }
    return;
  }

  parts.push({
    type: "file" as const,
    mime: att.type || "application/octet-stream",
    filename: att.name,
    url: kind === "data-url" ? att.content! : "",
    ...(kind === "path" ? { filePath: att.content! } : {}),
    size: att.size,
  });
}

// ─── Provider ────────────────────────────────────────────────────────

export class GhostProvider implements AIProvider {
  readonly name = "ghost";

  private config: GhostProviderConfig;
  private abortController: AbortController | null = null;
  private sseListening = false;
  private sseRetryDelay = 3000;
  /** Último event ID recebido do SSE — usado pra replay no reconnect */
  private lastEventId: string | null = null;
  /** Generation token — incrementa a cada chamada de startSSEListener pra evitar
   *  que o finally de uma chamada antiga agende reconnect após abort forçado. */
  private sseGeneration = 0;

  /** Scheduler injetável — testes passam mock síncrono, produção usa setTimeout. */
  private readonly schedule: (cb: () => void, ms: number) => unknown;
  /** Clock injetável — testes passam mock, produção usa Date.now(). */
  private readonly now: () => number;

  /** Estado de streaming encapsulado — compartilhado com event handlers */
  private readonly state = new StreamingState();

  /** Registry de modelos injetado pelo GhostBridge — evita import circular. */
  private modelRegistry: ModelRegistryLike | null = null;

  constructor(config?: Partial<GhostProviderConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.schedule = this.config.schedule ?? ((cb, ms) => setTimeout(cb, ms));
    this.now = this.config.now ?? (() => Date.now());
  }

  /** Injeta registry de modelos (chamado pelo GhostBridge após construção). */
  setModelRegistry(registry: ModelRegistryLike): void {
    this.modelRegistry = registry;
  }

  /**
   * Registra callbacks globais para eventos que não dependem de sessão ativa.
   * Usado para question.asked, question.replied/rejected, todolist-updated, session activity e child sessions.
   */
  setGlobalCallbacks(callbacks: GlobalCallbacks): void {
    this.state.globalCallbacks = callbacks;
  }

  // ─── Inicialização ────────────────────────────────────────────────

  /**
   * Inicializa o provider com retry e backoff exponencial.
   *
   * @param maxRetries - Número máximo de tentativas (0 = sem retry, padrão 12 = ~60s)
   * @param onRetry - Callback chamado a cada tentativa (para UI atualizar status)
   */
  async initialize(
    maxRetries = 12,
    onRetry?: (attempt: number, maxRetries: number) => void,
  ): Promise<boolean> {
    try {
      const healthy = await this.isHealthy();
      if (healthy) {
        console.log(`[GhostProvider] Conectado a ${this.config.baseUrl}`);
        this.setupNetworkListeners();
        void this.startSSEListener();
        this.bootstrapFlags();
        return true;
      }

      if (maxRetries <= 0) {
        console.warn("[GhostProvider] Ghost server não acessível (sem retry)");
        return false;
      }

      console.log(`[GhostProvider] Ghost server não acessível, iniciando retry (max ${maxRetries})...`);
      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        const delay = Math.min(1000 * Math.pow(2, attempt - 1), 5000);
        if (onRetry) onRetry(attempt, maxRetries);
        console.log(`[GhostProvider] Tentativa ${attempt}/${maxRetries} em ${delay}ms...`);
        await new Promise((r) => this.schedule(r as () => void, delay));

        const ok = await this.isHealthy();
        if (ok) {
          console.log(`[GhostProvider] Conectado após ${attempt} tentativa(s)`);
          this.setupNetworkListeners();
          void this.startSSEListener();
          this.bootstrapFlags();
          return true;
        }
      }

      console.warn(`[GhostProvider] Não conectou após ${maxRetries} tentativas`);
      trackConnectionEvent("ghost_unreachable", { retries: String(maxRetries) });
      return false;
    } catch (error) {
      console.error("[GhostProvider] Falha ao inicializar:", error);
      return false;
    }
  }

  async isHealthy(): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${this.config.baseUrl}/healthz`, {
        method: "GET",
        signal: controller.signal,
      });
      clearTimeout(timeout);
      return res.ok;
    } catch {
      return false;
    }
  }

  // ─── API de Sessão ────────────────────────────────────────────────

  async createSession(title?: string, directory?: string, model?: { providerID: string; modelID: string }, agentConfig?: string): Promise<AISession> {
    try {
      const url = directory
        ? `${this.config.baseUrl}/session?directory=${encodeURIComponent(directory)}`
        : `${this.config.baseUrl}/session`;

      const res = await fetch(url, {
        method: "POST",
        headers: this.getHeaders(directory),
        body: JSON.stringify({
          title: title || "Chat Shadow",
          ...(model?.providerID ? { providerID: model.providerID } : {}),
          ...(model?.modelID ? { modelID: model.modelID } : {}),
          ...(agentConfig ? { agentConfig } : {}),
        }),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      }

      const session = await res.json();
      if (!session) {
        throw new Error("Ghost server retornou resposta vazia ao criar sessão");
      }
      return {
        id: session.id,
        title: session.title,
        createdAt: session.time.created,
        providerID: session.providerID || undefined,
        modelID: session.modelID || undefined,
        agentConfig: session.agentConfig || undefined,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error("[GhostProvider] Erro ao criar sessão:", msg);
      throw new Error(`Falha ao criar sessão: ${msg}`);
    }
  }

  /** Build message parts from content + attachments */
  private buildMessageParts(
    content: string,
    attachments?: FileAttachment[],
  ): Array<{ type: "text"; text: string } | { type: "file"; mime: string; filename?: string; url: string; filePath?: string; size?: number }> {
    type TextPartInput = { type: "text"; text: string };
    type FilePartInput = { type: "file"; mime: string; filename?: string; url: string; filePath?: string; size?: number };
    const parts: Array<TextPartInput | FilePartInput> = [{ type: "text", text: content }];

    if (!attachments || attachments.length === 0) return parts;

    for (const att of attachments) {
      if (!att.content) continue;
      appendAttachmentPart(att, parts);
    }

    return parts;
  }

  async sendMessage(
    sessionId: string,
    content: string,
    systemPrompt?: string,
    callbacks?: Partial<AIStreamCallbacks>,
    model?: AIModelConfig,
    directory?: string,
    attachments?: FileAttachment[],
    agent?: string,
  ): Promise<void> {
    if (callbacks) {
      this.state.activeCallbacks.set(sessionId, callbacks);
    }

    const effectiveModel = model || this.config.model;
    const parts = this.buildMessageParts(content, attachments);

    try {
      const url = directory
        ? `${this.config.baseUrl}/session/${sessionId}/prompt_async?directory=${encodeURIComponent(directory)}`
        : `${this.config.baseUrl}/session/${sessionId}/prompt_async`;

      // Read thinkingBudget → send as variant only for models that support thinking
      const thinkingBudget = useSettingsStore.getState().thinkingBudget;
      const modelDef = this.modelRegistry?.getAll().find((m) => m.id === `${effectiveModel.providerID}/${effectiveModel.modelID}`);
      const variant = (thinkingBudget !== "off" && modelDef?.supportsThinking) ? thinkingBudget : undefined;

      // Per-session MCP blocklist: only send when feature flag is ON
      const perSessionEnabled = useFlagsStore.getState().isEnabled(FLAGS.PER_SESSION_CONFIG.key);
      const mcpDisabled = perSessionEnabled ? getSessionDisabledMcpServers(sessionId) : [];
      const skillsDisabled = perSessionEnabled ? getSessionDisabledSkills(sessionId) : [];

      const res = await fetch(url, {
        method: "POST",
        headers: this.getHeaders(directory),
        body: JSON.stringify({
          parts,
          model: effectiveModel,
          ...(systemPrompt ? { system: systemPrompt } : {}),
          ...(variant ? { variant } : {}),
          ...(agent ? { agent } : {}),
          ...(() => { return {}; })(),
          ...(mcpDisabled.length > 0 ? { mcpDisabled } : {}),
          ...(skillsDisabled.length > 0 ? { skillsDisabled } : {}),
        }),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      }

      // Persist model + variant on session (fire-and-forget)
      fetch(`${this.config.baseUrl}/session/${sessionId}`, {
        method: "PATCH",
        headers: this.getHeaders(directory),
        body: JSON.stringify({
          providerID: effectiveModel.providerID,
          modelID: effectiveModel.modelID,
          variant: variant ?? "",
        }),
      }).catch(() => { /* best-effort */ });
    } catch (error) {
      this.state.activeCallbacks.delete(sessionId);
      this.state.activeMessageIds.delete(sessionId);

      const msg = error instanceof Error ? error.message : String(error);
      console.error("[GhostProvider] Erro ao enviar mensagem:", msg);
      throw new Error(`Falha ao enviar mensagem: ${msg}`);
    }
  }

  /**
   * Atualiza o modelo de uma sessão existente via PATCH /session/{id}.
   */
  async updateSessionModel(
    sessionId: string,
    providerID: string,
    modelID: string,
  ): Promise<boolean> {
    try {
      const res = await fetch(`${this.config.baseUrl}/session/${sessionId}`, {
        method: "PATCH",
        headers: this.getHeaders(),
        body: JSON.stringify({ providerID, modelID }),
      });
      if (!res.ok) {
        console.error("[GhostProvider] Erro ao atualizar modelo da sessão:", await res.text());
        return false;
      }
      return true;
    } catch (error) {
      console.error("[GhostProvider] Erro ao atualizar modelo da sessão:", error);
      return false;
    }
  }

  async abortSession(sessionId: string): Promise<void> {
    try {
      const res = await fetch(`${this.config.baseUrl}/session/${sessionId}/abort`, {
        method: "POST",
        headers: this.getHeaders(),
      });
      if (!res.ok) {
        console.warn(`[GhostProvider] Abort retornou HTTP ${res.status}`);
      }
    } catch (error) {
      console.warn("[GhostProvider] Erro ao abortar sessão:", error);
    }
    this.state.activeCallbacks.delete(sessionId);
    this.state.activeMessageIds.delete(sessionId);
  }

  /**
   * Compacts/summarizes a session to reduce token context.
   *
   * For copilot-sdk sessions, hits /sdk/compact which triggers the CLI's
   * native RPC compaction (Compaction.Compact). For other providers, uses
   * the standard /session/{id}/compact engine endpoint.
   */
  async compactSession(
    sessionId: string,
    model?: { providerID: string; modelID: string },
    directory?: string,
  ): Promise<boolean> {
    const effectiveModel = model || this.config.model;

    // Copilot SDK has its own compaction via CLI RPC — use dedicated endpoint
    if (effectiveModel.providerID === "copilot-sdk") {
      return this.compactViaSDK(sessionId);
    }

    try {
      const url = directory
        ? `${this.config.baseUrl}/session/${sessionId}/compact?directory=${encodeURIComponent(directory)}`
        : `${this.config.baseUrl}/session/${sessionId}/compact`;

      const res = await fetch(url, {
        method: "POST",
        headers: this.getHeaders(directory),
        body: JSON.stringify({
          providerID: effectiveModel.providerID,
          modelID: effectiveModel.modelID,
        }),
      });

      if (!res.ok) {
        const errorText = await res.text();
        console.error("[GhostProvider] Erro ao compactar sessão:", errorText);
        return false;
      }

      const result = await res.json();

      const success = result.status === "compacted" || result === true;
      if (success) {
        console.log(`[GhostProvider] Sessão ${sessionId} compactada com sucesso`);
      } else {
        console.warn(`[GhostProvider] Sessão ${sessionId} não foi compactada (mensagens insuficientes)`);
      }
      return success;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error("[GhostProvider] Falha ao compactar sessão:", msg);
      throw new Error(`Falha ao compactar sessão: ${msg}`);
    }
  }

  /**
   * Compaction via Copilot SDK RPC (Compaction.Compact).
   */
  private async compactViaSDK(sessionId: string): Promise<boolean> {
    try {
      const res = await fetch(`${this.config.baseUrl}/sdk/compact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });

      if (!res.ok) {
        const errorText = await res.text();
        console.error("[GhostProvider] SDK compact falhou:", errorText);
        return false;
      }

      const result = await res.json();
      const success = result.success === true;

      if (success) {
        console.log(`[GhostProvider] Sessão ${sessionId} compactada via SDK (removeu ${result.tokensRemoved ?? 0} tokens, ${result.messagesRemoved ?? 0} msgs)`);
      } else {
        console.warn(`[GhostProvider] SDK compact retornou success=false para sessão ${sessionId}`);
      }
      return success;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error("[GhostProvider] Falha no SDK compact:", msg);
      throw new Error(`Falha ao compactar sessão via SDK: ${msg}`);
    }
  }

  // ─── API de Mensagens ────────────────────────────────────────────────

  async getSessionMessages(sessionId: string, directory?: string): Promise<ChatMessage[]> {
    try {
      const url = directory
        ? `${this.config.baseUrl}/session/${sessionId}/message?directory=${encodeURIComponent(directory)}`
        : `${this.config.baseUrl}/session/${sessionId}/message`;

      const res = await fetch(url, {
        method: "GET",
        headers: this.getHeaders(directory),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      }

      const rawMessages = (await res.json()) as import("./ghost/types").MessageEntry[];
      return convertMessages(rawMessages || []);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error("[GhostProvider] Erro ao carregar mensagens:", msg);
      throw new Error(`Falha ao carregar mensagens da sessão: ${msg}`);
    }
  }

  /**
   * Paginated message fetch — returns a page of messages with cursor metadata.
   */
  async getSessionMessagesPaginated(
    sessionId: string,
    options: { limit?: number; before?: string; directory?: string },
  ): Promise<{ messages: ChatMessage[]; hasMore: boolean; nextCursor?: string; total: number }> {
    try {
      const params = new URLSearchParams();
      params.set("limit", String(options.limit ?? 50));
      if (options.before) params.set("before", options.before);
      if (options.directory) params.set("directory", options.directory);

      const url = `${this.config.baseUrl}/session/${sessionId}/message?${params.toString()}`;
      const res = await fetch(url, {
        method: "GET",
        headers: this.getHeaders(options.directory),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      }

      const data = (await res.json()) as {
        messages: import("./ghost/types").MessageEntry[];
        hasMore: boolean;
        nextCursor?: string;
        total: number;
      };

      return {
        messages: convertMessages(data.messages || []),
        hasMore: data.hasMore,
        nextCursor: data.nextCursor,
        total: data.total,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error("[GhostProvider] Erro ao carregar mensagens paginadas:", msg);
      throw new Error(`Falha ao carregar mensagens paginadas: ${msg}`);
    }
  }

  /**
   * Busca os todos persistidos de uma sessão via GET /session/{id}/todo.
   */
  async getSessionTodos(sessionId: string): Promise<TodoItem[]> {
    try {
      const url = `${this.config.baseUrl}/session/${sessionId}/todo`;
      const res = await fetch(url, {
        method: "GET",
        headers: this.getHeaders(),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as TodoItem[] | null;
      return data ?? [];
    } catch {
      return [];
    }
  }

  // ─── Diretório & ciclo de vida ──────────────────────────────────

  /**
   * Atualiza o diretório de trabalho do provider.
   */
  updateDirectory(directory: string | null): void {
    const newDir = directory || ".";
    if (newDir === this.config.directory) return;
    this.config.directory = newDir;
    console.log(`[GhostProvider] Diretório atualizado para: ${newDir}`);
  }

  /**
   * Register streaming callbacks for a session started externally (e.g. by workflow backend).
   * This makes text/thinking/tool deltas flow to the chatStore as if sendMessage had been called.
   */
  registerExternalSessionCallbacks(sessionId: string): void {
    if (this.state.activeCallbacks.has(sessionId)) return;
    // Use the same reconnect callback pattern — it creates callbacks that
    // update chatStore.streamingMessage and commit messages on done.
    registerReconnectCallbacks(sessionId, this.state);
  }

  destroy(): void {
    this.sseListening = false;
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.cleanupNetworkListeners();
    useConnectionStore.getState().setDisconnected();
    useFlagsStore.getState().stopPolling();
    this.state.clearAll();
    console.log("[GhostProvider] Destruído");
  }

  /**
   * Inicializa feature flags: busca estado inicial + inicia polling/refresh por visibilidade.
   * .finally() garante que o polling inicia mesmo se o fetch inicial falhar —
   * a rede de segurança é mais necessária justamente quando os fetches estão falhando.
   */
  private bootstrapFlags(): void {
    void useFlagsStore.getState().fetchFlags()
      .then(() => useFlagsStore.getState().fetchOverrides())
      .finally(() => useFlagsStore.getState().startPolling());
  }

  // ─── Headers ────────────────────────────────────────────────────

  private getHeaders(directory?: string): Record<string, string> {
    const dir = directory || this.config.directory;
    return {
      "Content-Type": "application/json",
      // Encode to handle non-ASCII chars (accented paths) — HTTP headers are ISO-8859-1
      "x-opencode-directory": encodeURIComponent(dir),
    };
  }

  // ─── SSE Listener ──────────────────────────────────────────────

  private async startSSEListener(): Promise<void> {
    if (this.sseListening) return;

    // Aborta conexão SSE órfã de uma instância anterior de módulo HMR.
    // Singletons de módulo são perdidos no hot-reload, mas o stream fetch
    // permanece ativo — este global garante que sempre matamos o antigo primeiro.
    const prev = (globalThis as Record<string, unknown>).__ghostSSEAbort as AbortController | undefined;
    if (prev) prev.abort();

    this.sseListening = true;
    // Generation token: captura o valor atual pra que o finally saiba se é a chamada ativa.
    // Se onSystemResume() incrementar sseGeneration, o finally desta chamada não agenda reconnect.
    const myGeneration = ++this.sseGeneration;
    this.abortController = new AbortController();
    (globalThis as Record<string, unknown>).__ghostSSEAbort = this.abortController;

    const connectedAt = this.now();

    try {
      await startSSEConnection(
        {
          baseUrl: this.config.baseUrl,
          signal: this.abortController.signal,
          onEvent: (event) => handleSSEEvent(event, this.state, this.config, (dir) => this.getHeaders(dir)),
          onConnected: (wasReconnect) => {
            this.sseRetryDelay = 3000; // reset backoff on successful connect
            trackConnectionEvent(wasReconnect ? "sse_reconnected" : "sse_connected");
            // Re-busca flags na reconexão SSE (pode ter perdido atualizações enquanto desconectado)
            if (wasReconnect) {
              useFlagsStore.getState().refreshFlags().catch(() => { });
            }
          },
          lastEventId: this.lastEventId,
          onEventId: (id) => { this.lastEventId = id; },
        },
        this.sseRetryDelay,
      );

      // Stream encerrou normalmente (done=true) — reconectar se não foi destroy/abort
      if (this.sseListening && !this.abortController?.signal.aborted) {
        this.handleSSEStreamEnd(connectedAt);
      }
    } catch (error) {
      this.handleSSEError(error);
    } finally {
      this.scheduleSSEReconnectIfActive(myGeneration);
    }
  }

  /** Handle normal SSE stream end — apply backoff or reset. */
  private handleSSEStreamEnd(connectedAt: number): void {
    const uptime = this.now() - connectedAt;
    if (uptime < 5000) {
      this.sseRetryDelay = Math.min(this.sseRetryDelay * 2, 60000);
      console.warn(`[GhostProvider] SSE stream encerrou após ${uptime}ms (backoff: ${this.sseRetryDelay / 1000}s)`);
    } else {
      this.sseRetryDelay = 3000;
      console.info("[GhostProvider] SSE stream encerrou, reconectando...");
    }
    useConnectionStore.getState().setConnecting();
    this.sseListening = false;
    this.schedule(() => void this.startSSEListener(), this.sseRetryDelay);
  }

  /** Handle SSE errors — distinguish abort vs network failures. */
  private handleSSEError(error: unknown): void {
    if (error instanceof DOMException && error.name === "AbortError") {
      this.sseListening = false;
      return;
    }
    if (this.sseListening) {
      console.warn(`[GhostProvider] SSE desconectado, reconectando em ${this.sseRetryDelay / 1000}s...`, error);
      trackConnectionEvent("sse_disconnected", {
        retry_delay_ms: String(this.sseRetryDelay),
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** Schedule SSE reconnect only if this is still the active generation. */
  private scheduleSSEReconnectIfActive(generation: number): void {
    if (!this.sseListening || generation !== this.sseGeneration) return;
    this.sseListening = false;
    const delay = this.sseRetryDelay;
    this.sseRetryDelay = Math.min(this.sseRetryDelay * 2, 60000);
    this.schedule(() => void this.startSSEListener(), delay);
  }

  // ─── Network Listeners ──────────────────────────────────────────

  private networkCleanup: (() => void) | null = null;

  private setupNetworkListeners(): void {
    this.cleanupNetworkListeners();

    const onOffline = () => {
      console.log("[GhostProvider] Rede offline detectada");
      useConnectionStore.getState().setDisconnected();
    };

    const onOnline = () => {
      console.log("[GhostProvider] Rede online detectada, forçando reconexão");
      // Pequeno delay pra dar tempo da rede estabilizar
      this.schedule(() => {
        if (!this.sseListening) {
          this.sseRetryDelay = 3000; // reset backoff
          void this.startSSEListener();
        }
      }, 1000);
    };

    const onConnectionLost = () => {
      // Watchdog do connectionStore detectou timeout de heartbeat
      if (!this.sseListening) {
        console.log("[GhostProvider] Watchdog detectou desconexão, forçando reconexão");
        this.sseRetryDelay = 3000; // reset backoff
        void this.startSSEListener();
      }
    };

    const onSystemResume = () => {
      console.log("[GhostProvider] Sistema resumido do sleep, forçando reconexão");
      // Força desconexão + reconexão imediata (abort a conexão pendente que pode estar morta)
      if (this.abortController) {
        this.abortController.abort();
      }
      this.sseListening = false;
      this.sseRetryDelay = 1000; // delay mínimo pós-sleep
      void this.startSSEListener();
    };

    globalThis.addEventListener('offline', onOffline);
    globalThis.addEventListener('online', onOnline);
    globalThis.addEventListener('shadow:connection-lost', onConnectionLost);
    globalThis.addEventListener('shadow:system-resume', onSystemResume);

    // Bridge Electron IPC → window events pra sleep/wake detection.
    // O main process envia 'shadow:system-resume' via IPC quando o sistema acorda.
    type ElectronAPI = { onSystemResume?: (cb: () => void) => () => void };
    const electronAPI = typeof globalThis.window === 'undefined'
      ? null
      : (globalThis as typeof globalThis & { electronAPI?: ElectronAPI }).electronAPI;
    const cleanupElectronResume = electronAPI?.onSystemResume?.(() => {
      globalThis.dispatchEvent(new CustomEvent('shadow:system-resume'));
    });

    this.networkCleanup = () => {
      globalThis.removeEventListener('offline', onOffline);
      globalThis.removeEventListener('online', onOnline);
      globalThis.removeEventListener('shadow:connection-lost', onConnectionLost);
      globalThis.removeEventListener('shadow:system-resume', onSystemResume);
      cleanupElectronResume?.();
    };
  }

  private cleanupNetworkListeners(): void {
    if (this.networkCleanup) {
      this.networkCleanup();
      this.networkCleanup = null;
    }
  }
}
