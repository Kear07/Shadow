/**
 * SetupWizard — Shadow
 *
 * Setup inicial do Shadow: aguarda o ghost-server conectar e
 * solicita a API key de um provider (Anthropic ou OpenRouter Free).
 */

'use client';

import { Button, Input, Spinner, StatusCircle } from '@/design-system';
import { useEffect, useRef, useState, useCallback } from 'react';
import { GHOST_URL } from '@/lib/ghost-url';

type StepId = 'connecting' | 'choose-provider' | 'auth-ollama' | 'auth-openrouter_free' | 'done';

interface SetupWizardProps {
  onComplete?: () => void;
}

export function SetupWizard({ onComplete }: Readonly<SetupWizardProps>) {
  const [currentStep, setCurrentStep] = useState<StepId>('connecting');
  const [statusText, setStatusText] = useState('Conectando ao Shadow server...');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [apiKeyError, setApiKeyError] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState(false);
  const [checkingOllama, setCheckingOllama] = useState(false);
  const [ollamaStatus, setOllamaStatus] = useState<'idle' | 'ok' | 'missing'>('idle');

  const checkOllama = useCallback(async () => {
    setCheckingOllama(true);
    setOllamaStatus('idle');
    try {
      const res = await fetch(`${GHOST_URL}/provider/auth`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as Record<string, { authenticated?: boolean }>;
      if (data['ollama']?.authenticated) {
        setOllamaStatus('ok');
        setCurrentStep('done');
      } else {
        setOllamaStatus('missing');
      }
    } catch {
      setOllamaStatus('missing');
    } finally {
      setCheckingOllama(false);
    }
  }, []);
  const abortRef = useRef<AbortController | null>(null);

  const waitForServer = useCallback(async (signal: AbortSignal): Promise<boolean> => {
    const maxAttempts = 30;
    for (let i = 0; i < maxAttempts; i++) {
      try {
        const res = await fetch(`${GHOST_URL}/healthz`, { signal });
        if (res.ok) return true;
      } catch {
        if (signal.aborted) return false;
      }
      const delay = Math.min(1000 * Math.pow(1.5, i), 5000);
      await new Promise((r) => setTimeout(r, delay));
    }
    return false;
  }, []);

  const checkAuth = useCallback(async (signal: AbortSignal): Promise<boolean> => {
    try {
      const res = await fetch(`${GHOST_URL}/provider/auth`, { signal });
      if (!res.ok) return false;
      const data = await res.json() as Record<string, { authenticated: boolean }>;
      return Object.values(data).some((p) => p?.authenticated);
    } catch {
      return false;
    }
  }, []);

  const saveApiKey = useCallback(async (key: string, providerId: 'openrouter_free') => {
    setSavingKey(true);
    setApiKeyError(null);
    try {
      const res = await fetch(`${GHOST_URL}/auth/${providerId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: key.trim() }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setCurrentStep('done');
    } catch (err) {
      setApiKeyError(err instanceof Error ? err.message : 'Falha ao salvar API key');
    } finally {
      setSavingKey(false);
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const signal = ctrl.signal;

    async function run() {
      setStatusText('Conectando ao Shadow server...');

      const connected = await waitForServer(signal);
      if (signal.aborted) return;

      if (!connected) {
        setErrorText('Não foi possível conectar ao ghost-server. Verifique se o app está funcionando.');
        return;
      }

      setStatusText('Verificando autenticação...');
      const authenticated = await checkAuth(signal);
      if (signal.aborted) return;

      if (authenticated) {
        setCurrentStep('done');
      } else {
        setCurrentStep('choose-provider');
      }
    }

    void run();
    return () => ctrl.abort();
  }, [waitForServer, checkAuth]);

  useEffect(() => {
    if (currentStep === 'done') {
      onComplete?.();
    }
  }, [currentStep, onComplete]);

  const steps = [
    { id: 'choose-provider', label: 'Provider' },
    { id: 'auth-provider', label: 'API Key' },
    { id: 'done', label: 'Pronto' },
  ];

  const stepIndex =
    currentStep === 'choose-provider' ? 0 :
    (currentStep === 'auth-ollama' || currentStep === 'auth-openrouter_free') ? 1 :
    currentStep === 'done' ? 2 : 0;

  return (
    <div className="flex h-full min-h-[480px]">
      {/* Left panel: step indicators */}
      <div className="w-52 bg-muted/30 border-r border-border flex flex-col p-6 shrink-0">
        <div className="mb-8">
          <h2 className="text-sm font-semibold text-foreground">Shadow</h2>
          <p className="text-xs text-muted-foreground mt-1">Configuração inicial</p>
        </div>
        {steps.map((step, i) => (
          <div key={step.id} className="flex items-center gap-3 mb-4">
            <StatusCircle
              variant={
                i < stepIndex ? 'success' :
                i === stepIndex ? 'primary' : 'muted'
              }
            >
              {i + 1}
            </StatusCircle>
            <span className={`text-xs ${i === stepIndex ? 'text-foreground font-medium' : 'text-muted-foreground'}`}>
              {step.label}
            </span>
          </div>
        ))}
      </div>

      {/* Right panel: content */}
      <div className="flex-1 flex flex-col justify-center p-8">

        {/* Connecting */}
        {currentStep === 'connecting' && !errorText && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Spinner size={18} />
              <p className="text-sm text-muted-foreground">{statusText}</p>
            </div>
          </div>
        )}

        {/* Error */}
        {errorText && (
          <div className="space-y-4">
            <p className="text-sm text-destructive">{errorText}</p>
            <Button variant="outline" onClick={() => window.location.reload()}>
              Tentar novamente
            </Button>
          </div>
        )}

        {/* Choose provider */}
        {currentStep === 'choose-provider' && (
          <div className="space-y-4">
            <div className="space-y-1 mb-4">
              <p className="text-base font-semibold text-foreground">Conectar provider de IA</p>
              <p className="text-sm text-muted-foreground">Escolha um provider para começar a usar o Shadow.</p>
            </div>

            {/* OpenRouter Free */}
            <button
              onClick={() => { setApiKey(''); setApiKeyError(null); setCurrentStep('auth-openrouter_free'); }}
              className="w-full flex items-center gap-4 p-4 rounded-xl border border-primary/40 bg-muted/20 hover:bg-muted/40 transition-all text-left"
            >
              <div className="h-8 w-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center font-mono text-xs font-bold shrink-0">
                OR
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">OpenRouter Free</p>
                <p className="text-xs text-muted-foreground mt-0.5">Modelos gratuitos (:free) via API key do OpenRouter (<code className="text-xs bg-code-block px-1 py-0.5 rounded">sk-or-...</code>)</p>
              </div>
            </button>

            {/* Ollama */}
            <button
              onClick={() => { setApiKey(''); setApiKeyError(null); setOllamaStatus('idle'); setCurrentStep('auth-ollama'); }}
              className="w-full flex items-center gap-4 p-4 rounded-xl border border-border hover:border-primary/40 hover:bg-muted/30 transition-all text-left"
            >
              <span className="h-8 w-8 shrink-0 rounded-lg bg-primary/10 flex items-center justify-center text-primary text-xs font-bold">OL</span>
              <div>
                <p className="text-sm font-medium text-foreground">Ollama (local)</p>
                <p className="text-xs text-muted-foreground mt-0.5">Roda na sua máquina, sem API key e sem custo. Precisa do Ollama em localhost:11434.</p>
              </div>
            </button>

            <p className="text-xs text-muted-foreground pt-2">
              Você também pode trocar de provider depois em{' '}
              <span className="text-primary">Settings → Modelos &amp; Providers</span>.
            </p>
          </div>
        )}

        {/* Auth OpenRouter Free */}
        {currentStep === 'auth-openrouter_free' && (
          <div className="space-y-4">
            <div className="space-y-1 mb-2">
              <p className="text-base font-semibold text-foreground">API key — OpenRouter Free</p>
              <p className="text-sm text-muted-foreground">
                Obtenha sua API key em{' '}
                <button
                  onClick={() => window.open('https://openrouter.ai/keys', '_blank', 'noopener,noreferrer')}
                  className="text-primary underline"
                >
                  openrouter.ai/keys
                </button>
              </p>
            </div>

            <Input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="sk-or-v1-..."
              className="w-full font-mono"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && apiKey.trim()) void saveApiKey(apiKey.trim(), 'openrouter_free');
              }}
            />

            {apiKeyError && (
              <p className="text-xs text-destructive">{apiKeyError}</p>
            )}

            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => setCurrentStep('choose-provider')}
                className="px-4"
              >
                Voltar
              </Button>
              <Button
                onClick={() => { if (apiKey.trim()) void saveApiKey(apiKey.trim(), 'openrouter_free'); }}
                disabled={!apiKey.trim() || savingKey}
                className="flex-1 flex items-center justify-center gap-2"
              >
                {savingKey ? (
                  <>
                    <Spinner size={14} />
                    Salvando...
                  </>
                ) : 'Conectar'}
              </Button>
            </div>
          </div>
        )}

        {/* Auth Ollama */}
        {currentStep === 'auth-ollama' && (
          <div className="space-y-4">
            <div className="space-y-1 mb-2">
              <p className="text-base font-semibold text-foreground">Ollama — local</p>
              <p className="text-sm text-muted-foreground">
                O Ollama roda na sua máquina, sem API key e sem custo. Instale em{' '}
                <button
                  onClick={() => window.open('https://ollama.com/download', '_blank', 'noopener,noreferrer')}
                  className="text-primary underline"
                >
                  ollama.com/download
                </button>
                {' '}e baixe um modelo com <code className="text-xs bg-code-block px-1 py-0.5 rounded">ollama pull llama3.2</code>.
              </p>
            </div>

            {ollamaStatus === 'ok' && (
              <p className="text-xs text-success">Ollama encontrado em localhost:11434.</p>
            )}
            {ollamaStatus === 'missing' && (
              <p className="text-xs text-destructive">
                Não encontrei o Ollama respondendo em localhost:11434. Inicie o Ollama e tente de novo.
              </p>
            )}

            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => setCurrentStep('choose-provider')}
                className="px-4"
              >
                Voltar
              </Button>
              <Button
                onClick={() => void checkOllama()}
                disabled={checkingOllama}
                className="flex-1 flex items-center justify-center gap-2"
              >
                {checkingOllama ? (
                  <>
                    <Spinner size={14} />
                    Verificando...
                  </>
                ) : 'Já instalei, verificar'}
              </Button>
            </div>
          </div>
        )}

        {/* Done */}
        {currentStep === 'done' && (
          <div className="space-y-4 text-center">
            <div className="flex justify-center">
              <div className="w-12 h-12 rounded-full bg-success/20 flex items-center justify-center">
                <span className="text-success text-xl">✓</span>
              </div>
            </div>
            <p className="text-base font-semibold text-foreground">Pronto!</p>
            <p className="text-sm text-muted-foreground">Shadow está configurado. Bom uso!</p>
          </div>
        )}
      </div>
    </div>
  );
}
