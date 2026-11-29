'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { ChatPanel } from '@/components/chat/ChatPanel';
import { ChatErrorBoundary } from '@/components/chat/ChatErrorBoundary';
import { SetupWizard } from '@/components/chat/SetupWizard';
import { getElectronAPI } from '@/store/settingsStore';
import { BootstrapWizard } from '@/components/chat/BootstrapWizard';
import { RestorePrompt } from '@/components/backup/RestorePrompt';
import { onLogout } from '@/lib/settings-events';

const GHOST_URL = process.env.NEXT_PUBLIC_GHOST_URL || 'http://127.0.0.1:4080';

const SPLASH_PHRASES = [
  'Ensinando o lobo a programar...',
  'Compilando sarcasmo...',
  'Calibrando opiniões fortes...',
  'Aquecendo os neurônios artificiais...',
  'Convencendo os elétrons a cooperar...',
  'Carregando 42 terabytes de contexto...',
  'Refatorando a realidade...',
  'Negociando com a API...',
  'Inicializando modo besta...',
  'Empilhando tokens com carinho...',
  'Dando ctrl+z no caos...',
  'Fazendo café pro modelo...',
  'Consultando o oráculo...',
  'Debugando o universo...',
  'Treinando paciência artificial...',
  'Afiando as garras...',
  'Sincronizando sinapses digitais...',
  'Desemaranhando a árvore de dependências...',
  'Acordando os agentes...',
  'Prometendo não alucinar...',
  'Lendo sua mente... brincadeira, lendo seus arquivos...',
  'Preparando gambiarras elegantes...',
  'Otimizando a procrastinação...',
  'Carregando personalidade...',
  'Esquentando o terminal...',
  'Calculando a resposta pra vida, o universo e tudo mais...',
  'Pedindo permissão pro Copilot...',
  'Inicializando sarcasmo nível 11...',
  'Montando o prompt perfeito...',
  'Quase lá... ou não...',
];

// Estado do fluxo de inicialização:
// null         = verificando (splash screen)
// 'no-auth'    = precisa autenticar (OAuth)
// 'ready'      = tudo ok, pode usar o chat (bootstrap roda em paralelo)
type AppState = null | 'no-auth' | 'ready';

// Status individual de cada serviço verificado na splash
type ServiceStatus = 'waiting' | 'checking' | 'ok' | 'error';

/** Parse auth response data to check if any provider is authenticated */
function isAnyProviderAuthenticated(data: Record<string, { authenticated?: boolean }>): boolean {
  return data['github-copilot']?.authenticated === true || data['anthropic']?.authenticated === true;
}

/** Attempt a single server auth check. Returns null if should retry. */
async function attemptServerAuth(
  cancelled: () => boolean,
  setServerStatus: (s: ServiceStatus) => void,
  setAuthStatus: (s: ServiceStatus) => void,
): Promise<{ authenticated: boolean; reachable: boolean } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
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
async function checkServerAuth(cancelled: () => boolean, setServerStatus: (s: ServiceStatus) => void, setAuthStatus: (s: ServiceStatus) => void): Promise<{ authenticated: boolean; reachable: boolean }> {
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

export default function ChatPage() {
  const [appState, setAppState] = useState<AppState>(null);

  // Status granular dos serviços — exibido na splash
  const [serverStatus, setServerStatus] = useState<ServiceStatus>('checking');
  const [authStatus, setAuthStatus] = useState<ServiceStatus>('waiting');
  const [profileStatus, setProfileStatus] = useState<ServiceStatus>('waiting');

  // Hide the CSS-only initial splash from layout.tsx once React hydrates.
  // The React splash (below) has z-50 and covers it anyway, but we remove it
  // from the DOM to avoid rendering two overlapping splash screens.
  useEffect(() => {
    const el = document.getElementById('initial-splash');
    if (el) el.style.display = 'none';
  }, []);

  // Fade-out da splash antes de transicionar
  const [splashFading, setSplashFading] = useState(false);
  const splashTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Rotating splash phrases — client-only (no SSR needed for a loading screen)
  const [splashPhrase, setSplashPhrase] = useState('');
  const [phraseFading, setPhraseFading] = useState(false);
  const lastPhraseRef = useRef('');

  useEffect(() => {
    if (appState !== null) return;
    const pick = () => {
      let next: string;
      do {
        next = SPLASH_PHRASES[crypto.getRandomValues(new Uint32Array(1))[0] % SPLASH_PHRASES.length];
      } while (next === lastPhraseRef.current && SPLASH_PHRASES.length > 1);
      lastPhraseRef.current = next;
      return next;
    };
    setSplashPhrase(pick());

    const id = setInterval(() => {
      setPhraseFading(true);
      setTimeout(() => {
        setSplashPhrase(pick());
        setPhraseFading(false);
      }, 400);
    }, 3500);
    return () => clearInterval(id);
  }, [appState]);

  // Transição após auth completa: vai direto pra ready.
  const afterAuthComplete = useCallback(() => {
    setAppState('ready');
  }, []);

  // ── Controle de janela setup (Electron) ──
  // Só ativa setup mode quando o wizard realmente aparece (no-auth).
  // exitSetupMode só é chamado se setSetupMode foi ativado antes — evita
  // redimensionar a janela quando o app abre direto pra ready (sem wizard).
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
    // appState === null (splash) ou ready sem wizard: não toca na janela
  }, [needsSetupWindow, appState]);

  // ── Listener de logout (volta pra tela de login) ──
  useEffect(() => {
    return onLogout(() => {
      setAppState('no-auth');
    });
  }, []);

  useEffect(() => {
    let cancelled = false;

    /** Aplica transição suave da splash antes de mudar appState */
    const transitionTo = (state: AppState) => {
      if (cancelled) return;
      // Se está na splash (appState === null), fade-out primeiro
      setSplashFading(true);
      splashTimerRef.current = setTimeout(() => {
        if (!cancelled) setAppState(state);
      }, 300); // duração do fade-out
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

  // ─── Splash screen (appState === null) ─────────────────────────────
  if (appState === null) {
    // Count progress: 0=waiting, 1=checking, 2=ok/error
    const svcWeight = (s: ServiceStatus) => s === 'ok' ? 2 : s === 'checking' ? 1 : s === 'error' ? 2 : 0;
    const progress = Math.round(((svcWeight(serverStatus) + svcWeight(authStatus) + svcWeight(profileStatus)) / 6) * 100);

    return (
      <div
        className={[
          'fixed inset-0 bg-background flex flex-col items-center justify-center z-50 transition-opacity duration-300',
          splashFading ? 'opacity-0' : 'opacity-100',
        ].join(' ')}
      >
        {/* Logo + phrase */}
        <div className="flex flex-col items-center gap-5">
          <div className="relative">
            <img
              src="/icon.png"
              alt="Shadow"
              className="w-24 h-24 rounded-full block shadow-glow"
              draggable={false}
            />
            {/* Pulsing ring around logo */}
            <div className="absolute inset-0 rounded-full border-2 border-red-600/40 animate-ping" style={{ animationDuration: '2s' }} />
          </div>
          <span
            className="text-[28px] font-bold tracking-wider"
            style={{
              background: 'linear-gradient(135deg, #dc2626 0%, #991b1b 50%, #1a1a1a 100%)',
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
            }}
          >Shadow</span>
          <span
            className="splash-phrase-shimmer text-xs font-normal tracking-wide text-center min-h-[1.4em] transition-opacity duration-[400ms]"
            style={{ opacity: phraseFading ? 0 : 1 }}
          >
            {splashPhrase}
          </span>
        </div>

        {/* Progress bar */}
        <div className="mt-8 w-64 flex flex-col items-center gap-2">
          <div className="w-full h-1 rounded-full bg-muted-foreground/10 overflow-hidden">
            <div
              className="h-full rounded-full splash-progress-bar transition-all duration-700 ease-out"
              style={{ width: `${Math.max(progress, 10)}%` }}
            />
          </div>
        </div>

        {/* Service indicators */}
        <div className="absolute bottom-5 left-0 right-0 flex items-center justify-center gap-4">
          <SplashServiceDot label="Server" status={serverStatus} />
          <SplashServiceDot label="Auth" status={authStatus} />
          <SplashServiceDot label="Perfil" status={profileStatus} />
        </div>

        {/* Keyframes inline pra shimmer + glow + progress */}
        <style>{`
          @keyframes splash-text-shimmer {
            0% { background-position: 100% 0; }
            100% { background-position: -100% 0; }
          }
          .splash-phrase-shimmer {
            background: linear-gradient(90deg, #52525b 0%, #52525b 40%, #a1a1aa 50%, #52525b 60%, #52525b 100%);
            background-size: 200% 100%;
            -webkit-background-clip: text;
            background-clip: text;
            -webkit-text-fill-color: transparent;
            animation: splash-text-shimmer 3s ease-in-out infinite;
          }
          .shadow-glow {
            box-shadow: 0 0 30px rgba(220, 38, 38, 0.15), 0 0 60px rgba(220, 38, 38, 0.05);
          }
          .splash-progress-bar {
            background: linear-gradient(90deg, #dc2626 0%, #991b1b 50%, #dc2626 100%);
            background-size: 200% 100%;
            animation: splash-progress-shimmer 2s ease-in-out infinite;
          }
          @keyframes splash-progress-shimmer {
            0% { background-position: 100% 0; }
            100% { background-position: -100% 0; }
          }
        `}</style>
      </div>
    );
  }

  // Não autenticado — wizard de OAuth
  if (appState === 'no-auth') {
    return (
      <SetupWizard
        onComplete={() => {
          afterAuthComplete();
        }}
      />
    );
  }


  // Ready — chat + bootstrap flutuante em paralelo.
  // O BootstrapWizard auto-gerencia: checa deps, se allMet retorna null,
  // senão mostra pill e auto-instala. Não bloqueia nada.
  return (
    <>
      <ChatErrorBoundary context="chat-panel">
        <ChatPanel />
      </ChatErrorBoundary>
      <BootstrapWizard />
      <RestorePrompt />
    </>
  );
}

// ─── Componente auxiliar: indicador de serviço na splash ──────────────

function SplashServiceDot({ label, status }: Readonly<{ label: string; status: ServiceStatus }>) {
  const dotClass = {
    waiting: 'bg-muted-foreground/30',
    checking: 'bg-primary animate-pulse',
    ok: 'bg-success',
    error: 'bg-destructive',
  }[status];

  return (
    <div className="flex items-center gap-1.5">
      <div className={`w-1.5 h-1.5 rounded-full ${dotClass}`} />
      <span className="text-xs text-muted-foreground/60">{label}</span>
    </div>
  );
}
