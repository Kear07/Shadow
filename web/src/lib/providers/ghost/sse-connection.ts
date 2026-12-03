/**
 * Gerenciamento de conexão SSE: streaming via fetch + reconnect com backoff exponencial.
 *
 * Faz parsing do protocolo text/event-stream e emite objetos SSEEvent
 * para o handler fornecido. Sem lógica de negócio — apenas conexão + parsing.
 *
 * Suporta event IDs do SSE: faz parsing do campo `id:`, rastreia o último ID
 * recebido e envia `Last-Event-ID` no header de reconexão para replay de eventos.
 */

import { getAuthToken } from "@/lib/auth-token";
import { useConnectionStore } from "@/store/connectionStore";
import type { SSEEvent } from "./types";

/**
 * Processes accumulated SSE lines from the buffer, dispatching events.
 * Returns the remaining incomplete line (to keep in buffer).
 */
function processSSEBuffer(
  buffer: string,
  onEvent: (event: SSEEvent) => void,
  onEventId?: (id: string) => void,
): string {
  const lines = buffer.replaceAll('\r\n', "\n").split("\n");
  const remaining = lines.pop() || "";

  for (const line of lines) {
    if (line.startsWith("id: ")) {
      const currentId = line.slice(4).trim();
      if (currentId) onEventId?.(currentId);
      continue;
    }

    if (line.startsWith("data: ")) {
      const json = line.slice(6);
      if (json.trim()) {
        try {
          const event = JSON.parse(json) as SSEEvent;
          onEvent(event);
        } catch {
          // JSON malformado — ignora
        }
      }
    }
  }

  return remaining;
}

export interface SSEConnectionOptions {
  baseUrl: string;
  signal: AbortSignal;
  onEvent: (event: SSEEvent) => void;
  /** Chamado quando a conexão SSE é estabelecida com sucesso. */
  onConnected?: (wasReconnect: boolean) => void;
  /** Último event ID da conexão anterior — enviado como header Last-Event-ID pra replay */
  lastEventId?: string | null;
  /** Chamado quando um evento com campo id: é recebido */
  onEventId?: (id: string) => void;
}

/**
 * Inicia o listener SSE. Retorna quando a conexão fecha ou é abortada.
 *
 * @param options Opções de conexão
 * @param retryDelay Delay atual de retry (usado pra detectar reconexões)
 * @throws Se a conexão inicial falhar (caller gerencia retry) — exceto AbortError, que é silenciado.
 */
export async function startSSEConnection(
  options: SSEConnectionOptions,
  retryDelay = 3000,
): Promise<void> {
  const { baseUrl, signal, onEvent, onConnected, lastEventId, onEventId } = options;

  useConnectionStore.getState().setConnecting();

  // AbortError pode surgir tanto no fetch() quanto no reader.read()
  // quando o signal é abortado intencionalmente (HMR, destroy, nova instância).
  // Tratamos ambos os casos num try/catch único.
  try {
    const headers: Record<string, string> = {
      "Accept": "text/event-stream",
    };

    // O /event exige o token rotativo. O stream usa fetch justamente por isso:
    // um EventSource nativo não manda header Authorization, e o token não pode
    // ir na URL (vazaria em log, histórico e Referer).
    const token = await getAuthToken();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    // Enviar Last-Event-ID pra replay de eventos perdidos durante desconexão
    if (lastEventId) {
      headers["Last-Event-ID"] = lastEventId;
    }

    const response = await fetch(`${baseUrl}/event`, {
      headers,
      signal,
    });

    if (!response.ok || !response.body) {
      throw new Error(`Falha na conexão SSE: HTTP ${response.status}`);
    }

    // Notifica o caller sobre conexão estabelecida (usado para telemetria)
    const wasReconnect = retryDelay > 3000 || !!lastEventId;
    onConnected?.(wasReconnect);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      buffer = processSSEBuffer(buffer, onEvent, onEventId);
    }
  } catch (error: unknown) {
    // AbortError é esperado quando o SSE é cancelado intencionalmente
    // (HMR, destroy, nova instância). Não propagar — o caller não deve reconectar.
    if (error instanceof DOMException && error.name === "AbortError") {
      return;
    }
    // Outros erros (rede, servidor) propagam para o caller reconectar.
    throw error;
  }
}
