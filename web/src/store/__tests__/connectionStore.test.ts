import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { useConnectionStore } from '@/store/connectionStore';

// ─── Helpers ────────────────────────────────────────────────────────────────

function getState() {
  return useConnectionStore.getState();
}

function resetStore() {
  // Parar watchdog se estiver rodando
  const { _watchdogTimer } = getState();
  if (_watchdogTimer) clearTimeout(_watchdogTimer);

  useConnectionStore.setState({
    status: 'connecting',
    lastHeartbeatAt: null,
    timeoutMs: 90_000,
    _watchdogTimer: null,
  });
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('connectionStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetStore();
  });

  afterEach(() => {
    // Limpar timers do watchdog
    const { _watchdogTimer } = getState();
    if (_watchdogTimer) clearTimeout(_watchdogTimer);
    vi.useRealTimers();
  });

  // ─── Estado inicial ────────────────────────────────────────────────────

  describe('estado inicial', () => {
    it('deve começar com status connecting', () => {
      expect(getState().status).toBe('connecting');
    });

    it('deve começar com lastHeartbeatAt null', () => {
      expect(getState().lastHeartbeatAt).toBeNull();
    });

    it('deve ter timeout padrão de 90s', () => {
      expect(getState().timeoutMs).toBe(90_000);
    });

    it('deve ter watchdog timer null', () => {
      expect(getState()._watchdogTimer).toBeNull();
    });
  });

  // ─── onHeartbeat ───────────────────────────────────────────────────────

  describe('onHeartbeat', () => {
    it('deve marcar status como connected', () => {
      getState().onHeartbeat();
      expect(getState().status).toBe('connected');
    });

    it('deve registrar timestamp do heartbeat', () => {
      const now = Date.now();
      getState().onHeartbeat();
      expect(getState().lastHeartbeatAt).toBeGreaterThanOrEqual(now);
    });

    it('deve iniciar watchdog timer', () => {
      getState().onHeartbeat();
      expect(getState()._watchdogTimer).not.toBeNull();
    });

    it('deve atualizar timestamp a cada chamada', () => {
      getState().onHeartbeat();
      const first = getState().lastHeartbeatAt;

      vi.advanceTimersByTime(1000);
      getState().onHeartbeat();
      const second = getState().lastHeartbeatAt;

      expect(second).toBeGreaterThan(first!);
    });

    it('deve atualizar lastHeartbeatAt sem mudar status quando já connected', () => {
      // Primeiro heartbeat — transiciona de connecting para connected
      getState().onHeartbeat();
      expect(getState().status).toBe('connected');

      // Rastrear se status muda durante o segundo heartbeat
      const statusValues: string[] = [];
      const unsub = useConnectionStore.subscribe((state) => {
        statusValues.push(state.status);
      });

      vi.advanceTimersByTime(30_000);
      const beforeTs = getState().lastHeartbeatAt;

      // Segundo heartbeat — já connected, não deve mudar status
      getState().onHeartbeat();

      // lastHeartbeatAt deve ter sido atualizado via set()
      expect(getState().lastHeartbeatAt).toBeGreaterThan(beforeTs!);
      // status continua connected
      expect(getState().status).toBe('connected');
      // Todas as notificações devem ter status === 'connected'
      // (nenhuma transição de status aconteceu — mudanças são do watchdog/heartbeat internos)
      expect(statusValues.every((s) => s === 'connected')).toBe(true);

      unsub();
    });

    it('deve transicionar de connecting para connected no primeiro heartbeat', () => {
      expect(getState().status).toBe('connecting');

      getState().onHeartbeat();

      expect(getState().status).toBe('connected');
      expect(getState().lastHeartbeatAt).not.toBeNull();
    });
  });

  // ─── Watchdog timeout ──────────────────────────────────────────────────

  describe('watchdog timeout', () => {
    it('deve marcar disconnected após timeout sem heartbeat', () => {
      getState().onHeartbeat();
      expect(getState().status).toBe('connected');

      // Avançar além do timeout (90s)
      vi.advanceTimersByTime(90_001);
      expect(getState().status).toBe('disconnected');
    });

    it('deve disparar shadow:connection-lost quando watchdog detecta timeout', () => {
      const dispatchSpy = vi.spyOn(window, 'dispatchEvent');

      getState().onHeartbeat();
      vi.advanceTimersByTime(90_001);

      expect(getState().status).toBe('disconnected');
      expect(dispatchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'shadow:connection-lost' }),
      );

      dispatchSpy.mockRestore();
    });

    it('deve manter connected se heartbeat chegar antes do timeout', () => {
      getState().onHeartbeat();

      // Avançar 60s (menos que 90s timeout)
      vi.advanceTimersByTime(60_000);
      expect(getState().status).toBe('connected');

      // Novo heartbeat reseta o timer
      getState().onHeartbeat();

      // Avançar mais 60s (total 120s, mas o timer foi resetado)
      vi.advanceTimersByTime(60_000);
      expect(getState().status).toBe('connected');
    });

    it('deve respeitar timeout customizado', () => {
      getState().setTimeoutMs(30_000);
      getState().onHeartbeat();

      vi.advanceTimersByTime(25_000);
      expect(getState().status).toBe('connected');

      vi.advanceTimersByTime(6_000); // total 31s > 30s timeout
      expect(getState().status).toBe('disconnected');
    });
  });

  // ─── setConnecting / setDisconnected ───────────────────────────────────

  describe('setConnecting', () => {
    it('deve mudar status para connecting', () => {
      getState().onHeartbeat(); // connected
      getState().setConnecting();
      expect(getState().status).toBe('connecting');
    });
  });

  describe('setDisconnected', () => {
    it('deve mudar status para disconnected', () => {
      getState().onHeartbeat(); // connected
      getState().setDisconnected();
      expect(getState().status).toBe('disconnected');
    });

    it('deve limpar lastHeartbeatAt', () => {
      getState().onHeartbeat();
      expect(getState().lastHeartbeatAt).not.toBeNull();

      getState().setDisconnected();
      expect(getState().lastHeartbeatAt).toBeNull();
    });

    it('deve parar o watchdog timer', () => {
      getState().onHeartbeat();
      expect(getState()._watchdogTimer).not.toBeNull();

      getState().setDisconnected();
      expect(getState()._watchdogTimer).toBeNull();
    });
  });

  // ─── setTimeoutMs ──────────────────────────────────────────────────────

  describe('setTimeoutMs', () => {
    it('deve atualizar o timeout', () => {
      getState().setTimeoutMs(60_000);
      expect(getState().timeoutMs).toBe(60_000);
    });

    it('deve reiniciar watchdog se já estiver rodando', () => {
      getState().onHeartbeat(); // inicia watchdog com 90s
      const timer1 = getState()._watchdogTimer;

      getState().setTimeoutMs(30_000); // reinicia com 30s
      const timer2 = getState()._watchdogTimer;

      // Deve ter criado novo timer
      expect(timer2).not.toBeNull();
      expect(timer2).not.toBe(timer1);
    });
  });

  // ─── stopWatchdog ──────────────────────────────────────────────────────

  describe('stopWatchdog', () => {
    it('deve limpar o timer', () => {
      getState().onHeartbeat();
      expect(getState()._watchdogTimer).not.toBeNull();

      getState().stopWatchdog();
      expect(getState()._watchdogTimer).toBeNull();
    });

    it('deve ser idempotente', () => {
      getState().stopWatchdog();
      getState().stopWatchdog();
      expect(getState()._watchdogTimer).toBeNull();
    });
  });
});
