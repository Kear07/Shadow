/**
 * Connection Store — Rastreia o estado de conexão com o ghost-server.
 *
 * O ghost-server envia SSE keepalive (tipo "heartbeat") a cada 30s.
 * Se não recebermos um heartbeat dentro do timeout (90s por padrão —
 * 3x o intervalo de 30s), marcamos a conexão como "disconnected".
 *
 * Não persiste em localStorage — estado é puramente runtime.
 */

'use client';

import { create } from 'zustand';
import { trackConnectionEvent } from '@/lib/telemetry';

// ─── Tipos ────────────────────────────────────────────────────────

export type ConnectionStatus = 'connected' | 'disconnected' | 'connecting';

interface ConnectionState {
  /** Status atual da conexão SSE com o ghost-server */
  status: ConnectionStatus;
  /** Timestamp do último heartbeat SSE recebido */
  lastHeartbeatAt: number | null;
  /** Timeout configurado (ms) — se exceder sem heartbeat, marca disconnected */
  timeoutMs: number;
  /** Timer ID do watchdog (internal) */
  _watchdogTimer: ReturnType<typeof setTimeout> | null;

  // ─── Ações ────────────────────────────────────────────────────
  /** Registra recebimento de heartbeat SSE keepalive */
  onHeartbeat: () => void;
  /** Marca status como connecting (ex: durante reconnect do SSE) */
  setConnecting: () => void;
  /** Marca status como disconnected (ex: erro no SSE) */
  setDisconnected: () => void;
  /** Configura o timeout em ms */
  setTimeoutMs: (ms: number) => void;
  /** Inicia o watchdog timer */
  startWatchdog: () => void;
  /** Para o watchdog timer */
  stopWatchdog: () => void;
}

// ─── Constantes ──────────────────────────────────────────────────

/** Timeout padrão: 90s (3x o intervalo de keepalive de 30s) */
const DEFAULT_TIMEOUT_MS = 90_000;

// ─── Store ────────────────────────────────────────────────────────

export const useConnectionStore = create<ConnectionState>()((set, get) => ({
  status: 'connecting',
  lastHeartbeatAt: null,
  timeoutMs: DEFAULT_TIMEOUT_MS,
  _watchdogTimer: null,

  onHeartbeat: () => {
    const now = Date.now();
    const { status } = get();
    // Quando já connected, atualiza apenas o timestamp sem mudar status.
    // Isso evita notificar todos os subscribers do Zustand a cada 30s
    // de keepalive SSE (cascata desnecessária de re-render).
    if (status === 'connected') {
      set({ lastHeartbeatAt: now });
    } else {
      set({ status: 'connected', lastHeartbeatAt: now });
    }
    // Reiniciar watchdog timer
    get().startWatchdog();
  },

  setConnecting: () => {
    set({ status: 'connecting' });
  },

  setDisconnected: () => {
    set({ status: 'disconnected', lastHeartbeatAt: null });
    get().stopWatchdog();
  },

  setTimeoutMs: (ms: number) => {
    set({ timeoutMs: ms });
    // Reinicia watchdog com novo timeout se já estiver rodando
    if (get()._watchdogTimer) {
      get().startWatchdog();
    }
  },

  startWatchdog: () => {
    const { _watchdogTimer, timeoutMs } = get();
    // Limpar timer existente
    if (_watchdogTimer) {
      clearTimeout(_watchdogTimer);
    }
    // Criar novo timer
    const timer = setTimeout(() => {
      const { lastHeartbeatAt, timeoutMs: currentTimeout } = get();
      const elapsed = lastHeartbeatAt ? Date.now() - lastHeartbeatAt : Infinity;
      if (elapsed >= currentTimeout) {
        set({ status: 'disconnected', _watchdogTimer: null });
        trackConnectionEvent('sse_disconnected', { reason: 'heartbeat_timeout' });
        // Disparar evento global pra que o ghost-provider force reconexão.
        // O watchdog detecta o problema mas antes não executava a ação corretiva.
        if (typeof globalThis.window !== 'undefined') {
          globalThis.dispatchEvent(new CustomEvent('shadow:connection-lost'));
        }
      }
    }, timeoutMs);
    set({ _watchdogTimer: timer });
  },

  stopWatchdog: () => {
    const { _watchdogTimer } = get();
    if (_watchdogTimer) {
      clearTimeout(_watchdogTimer);
      set({ _watchdogTimer: null });
    }
  },
}));
