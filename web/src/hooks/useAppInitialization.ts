'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { getElectronAPI } from '@/store/settingsStore';
import { onLogout } from '@/lib/settings-events';
import { GHOST_URL } from '@/lib/ghost-url';
import { SUPPORTED_PROVIDERS } from '@/lib/constants';

// Estado do fluxo de inicialização:
// null         = verificando (splash screen)
// 'no-auth'    = precisa autenticar (OAuth)
// 'ready'      = tudo ok, pode usar o chat (bootstrap roda em paralelo)
export type AppState = null | 'no-auth' | 'ready';

// Status individual de cada serviço verificado na splash
export type ServiceStatus = 'waiting' | 'checking' | 'ok' | 'error';

/**
 * Parse auth response data to check if any provider is authenticated.
 *
 * Usa a lista de providers do produto (Ollama e OpenRouter Free) em vez de
 * nomes fixos: Copilot e Anthropic sairam do produto e nunca autenticam.
 */
function isAnyProviderAuthenticated(data: Record<string, { authenticated?: boolean }>): boolean {
  return SUPPORTED_PROVIDERS.some((id) => data[id]?.authenticated === true);
}

/** Attempt a single server auth check. Returns null if should retry. */
async function attemptServerAuth(
  cancelled: () => boolean,
  setServerStatus: (s: ServiceStatus) => void,
  setAuthStatus: (s: ServiceStatus) => void,
): Promise<{ authenticated: boolean; reachable: boolean } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${GHOST_URL}/provider/auth`, { signal: controller.signal });
    clearTimeout(timeout);

    if (res.ok) {
      if (!cancelled()) { setServerStatus('ok'); setAuthStatus('checking'); }
      const data = await res.json();
      return { authenticated: isAnyProviderAuthenticated(data), reachable: true };
    }

    if (!cancelled()) { setServerStatus('ok'); setAuthStatus('error'); }
    return { authenticated: false, reachable: true };
  } catch {
    clearTimeout(timeout);
    return null; // signal retry
  }
}

/** Check if the ghost-server is up and whether auth is successful. Retries with backoff. */
async function checkServerAuth(
  cancelled: () => boolean,
  setServerStatus: (s: ServiceStatus) => void,
  setAuthStatus: (s: ServiceStatus) => void,
): Promise<{ authenticated: boolean; reachable: boolean }> {
  const MAX_RETRIES = 15;
  setServerStatus('checking');

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (cancelled()) return { authenticated: false, reachable: false };

    const result = await attemptServerAuth(cancelled, setServerStatus, setAuthStatus);
    if (result) return result;

    // null = network error, retry with backoff
    if (attempt < MAX_RETRIES) {
      const delay = Math.min(1000 * Math.pow(1.5, attempt), 5000);
      await new Promise((r) => setTimeout(r, delay));
    }
  }

  if (!cancelled()) setServerStatus('error');
  return { authenticated: false, reachable: false };
}

/** Run the full app initialization pipeline: server→auth. Returns target AppState. */
async function resolveAppState(
  cancelled: () => boolean,
  setServerStatus: (s: ServiceStatus) => void,
  setAuthStatus: (s: ServiceStatus) => void,
  setProfileStatus: (s: ServiceStatus) => void,
): Promise<AppState | null> {
  const { authenticated, reachable } = await checkServerAuth(cancelled, setServerStatus, setAuthStatus);
  if (cancelled()) return null;

  if (!reachable) return 'no-auth';
  setAuthStatus(authenticated ? 'ok' : 'error');

  if (!authenticated) {
    setProfileStatus('ok');
    return 'no-auth';
  }

  setProfileStatus('ok');
  return 'ready';
}

export interface AppInitResult {
  appState: AppState;
  setAppState: (s: AppState) => void;
  serverStatus: ServiceStatus;
  authStatus: ServiceStatus;
  profileStatus: ServiceStatus;
  splashFading: boolean;
  afterAuthComplete: () => void;
}

/**
 * Encapsulates the full app initialization pipeline:
 * - Server health check with retry
 * - Auth verification
 * - Electron window mode management
 * - Logout listener
 * - Splash fade-out transition
 */
export function useAppInitialization(): AppInitResult {
  const [appState, setAppState] = useState<AppState>(null);
  const [serverStatus, setServerStatus] = useState<ServiceStatus>('checking');
  const [authStatus, setAuthStatus] = useState<ServiceStatus>('waiting');
  const [profileStatus, setProfileStatus] = useState<ServiceStatus>('waiting');
  const [splashFading, setSplashFading] = useState(false);
  const splashTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Hide the CSS-only initial splash from layout.tsx once React hydrates.
  useEffect(() => {
    const el = document.getElementById('initial-splash');
    if (el) el.style.display = 'none';
  }, []);

  const afterAuthComplete = useCallback(() => {
    setAppState('ready');
  }, []);

  // ── Electron window mode management ──
  const needsSetupWindow = appState === 'no-auth';
  const didEnterSetupMode = useRef(false);

  useEffect(() => {
    const api = getElectronAPI();
    if (!api) return;

    if (needsSetupWindow) {
      didEnterSetupMode.current = true;
      api.setSetupMode?.()?.catch(() => {});
    } else if (appState === 'ready' && didEnterSetupMode.current) {
      didEnterSetupMode.current = false;
      api.exitSetupMode?.()?.catch(() => {});
    }
  }, [needsSetupWindow, appState]);

  // ── Logout listener ──
  useEffect(() => {
    return onLogout(() => {
      setAppState('no-auth');
    });
  }, []);

  // ── Main initialization ──
  useEffect(() => {
    let cancelled = false;

    const transitionTo = (state: AppState) => {
      if (cancelled) return;
      setSplashFading(true);
      splashTimerRef.current = setTimeout(() => {
        if (!cancelled) setAppState(state);
      }, 300);
    };

    const initialize = async () => {
      const isCancelled = () => cancelled;
      const result = await resolveAppState(isCancelled, setServerStatus, setAuthStatus, setProfileStatus);
      if (!cancelled && result) transitionTo(result);
    };

    void initialize();
    return () => {
      cancelled = true;
      if (splashTimerRef.current) clearTimeout(splashTimerRef.current);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    appState,
    setAppState,
    serverStatus,
    authStatus,
    profileStatus,
    splashFading,
    afterAuthComplete,
  };
}
