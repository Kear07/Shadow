/**
 * ModelsProvidersTab — Fusão de Providers + Modelos numa tab unificada.
 *
 * Seção superior: Provider cards (status + auth config)
 * Seção inferior: Seleção de modelo agrupada por provider
 */

'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { cn } from '@/lib/utils';
import {
  Badge,
  Button,
  ConnectionBadge,
  Divider,
  EmptyState,
  ErrorBanner,
  IconButton,
  Input,
  SectionHeader,
  SettingsPageLayout,
  Spinner,
  StatusDot,
} from '@/design-system';
import {
  Plug,
  Key,
  Check,
  Copy,
  Eye,
  EyeOff,
  AlertTriangle,
  Info,
  Trash2,
  ExternalLink,
  LogIn,
  Cpu,
  ChevronRight,
  Brain,
  Star,
  Play,
  Square,
} from 'lucide-react';
import { GitHubIcon } from '@/components/icons/GitHubIcon';
import { BedrockIcon } from '@/components/icons/BedrockIcon';
import { OllamaIcon } from '@/components/icons/OllamaIcon';
import { OpenAIIcon } from '@/components/icons/OpenAIIcon';
import { GeminiIcon } from '@/components/icons/GeminiIcon';
import { getActiveBridge } from '@/store/providerStore';
import { emitAuthUpdated } from '@/lib/settings-events';
import { WolfModelRegistry } from '@/lib/providers/ghost/models';
import { useChatStore } from '@/store/chatStore';
import { useSettingsStore } from '@/store/settingsStore';
import { getAvailableModels, getDefaultModelId } from '@/lib/constants';
import type { AvailableModel } from '@/lib/constants';

import { ghostClient } from '@/lib/http';

// ─── Types ─────────────────────────────────────────────────────────────

interface ProviderAuth {
  type: string;
  authenticated: boolean;
  installed?: boolean;
  running?: boolean;
}

interface DeviceFlowData {
  verification_uri: string;
  user_code: string;
  device_code: string;
  expires_in: number;
  interval: number;
}

interface ProviderInfo {
  id: string;
  name: string;
  description: string;
  authType: string;
  authenticated: boolean;
  beta?: boolean;
  icon: React.ComponentType<{ className?: string }>;
  configurable?: boolean;
  envHint?: string;
  keyPlaceholder?: string;
  keyUrl?: string;
  keyUrlLabel?: string;
  authEndpoint?: string;
}

interface ProviderMeta {
  label: string;
  description: string;
  order: number;
  Icon: React.ComponentType<{ className?: string }>;
}

interface ProviderGroup {
  id: string;
  meta: ProviderMeta;
  models: AvailableModel[];
}

// ─── Provider display metadata ─────────────────────────────────────────

const PROVIDER_META: Record<string, ProviderMeta> = {
  'github-copilot': {
    label: 'GitHub Copilot',
    description: 'Modelos via GitHub Copilot',
    order: 0,
    Icon: GitHubIcon,
  },
  anthropic: {
    label: 'Anthropic',
    description: 'Claude via API key direta',
    order: 1,
    Icon: BedrockIcon,
  },
  openai: {
    label: 'OpenAI',
    description: 'Modelos OpenAI diretos',
    order: 2,
    Icon: OpenAIIcon,
  },
  google: {
    label: 'Google',
    description: 'Gemini via API key',
    order: 3,
    Icon: GeminiIcon,
  },
  ollama: {
    label: 'Ollama',
    description: 'Modelos locais via Ollama',
    order: 4,
    Icon: OllamaIcon,
  },
};

function getProviderMeta(providerId: string): ProviderMeta {
  return PROVIDER_META[providerId] ?? {
    label: providerId,
    description: '',
    order: 99,
    Icon: Cpu,
  };
}

function providerOf(modelId: string): string {
  const slash = modelId.indexOf('/');
  return slash >= 0 ? modelId.slice(0, slash) : 'unknown';
}

function groupByProvider(models: AvailableModel[]): ProviderGroup[] {
  const map = new Map<string, AvailableModel[]>();
  for (const m of models) {
    const pid = providerOf(m.id);
    const arr = map.get(pid);
    if (arr) arr.push(m);
    else map.set(pid, [m]);
  }
  return Array.from(map.entries())
    .map(([id, models]) => ({
      id,
      meta: getProviderMeta(id),
      models,
    }))
    .sort((a, b) => a.meta.order - b.meta.order);
}

/** Renders the Copilot Device Flow connect UI */
function CopilotConnectUI({ deviceFlow, copilotError, copilotConnecting, codeCopied, handleCopyCode, handleConnectCopilot, handleCancelCopilotFlow }: Readonly<{
  deviceFlow: DeviceFlowData | null; copilotError: string | null; copilotConnecting: boolean; codeCopied: boolean;
  handleCopyCode: () => void; handleConnectCopilot: () => void; handleCancelCopilotFlow: () => void;
}>) {
  if (deviceFlow) {
    return (
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground text-center">
          Cole o código abaixo em{' '}
          <span className="font-medium text-foreground">github.com/login/device</span>
        </p>
        <Button variant="outline" onClick={handleCopyCode} className="w-full gap-2.5 py-3 group">
          <span className="font-mono text-xl font-bold tracking-[0.25em] text-foreground">{deviceFlow.user_code}</span>
          <span className="text-muted-foreground group-hover:text-primary transition-colors duration-fast">
            {codeCopied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
          </span>
        </Button>
        {codeCopied && <p className="text-center text-xs text-success">Código copiado!</p>}
        <Button onClick={() => window.open(deviceFlow.verification_uri, '_blank', 'noopener,noreferrer')} className="w-full gap-2">
          <ExternalLink className="h-3.5 w-3.5" /> Abrir github.com/login/device
        </Button>
        <div className="flex items-center justify-center gap-2">
          <Spinner size={12} className="text-primary" />
          <p className="text-xs text-muted-foreground">Aguardando autorização...</p>
        </div>
        <Button variant="ghost" size="sm" onClick={handleCancelCopilotFlow} className="w-full text-muted-foreground/60 hover:text-muted-foreground">
          Cancelar
        </Button>
      </div>
    );
  }

  if (copilotError) {
    return (
      <div className="space-y-2">
        <ErrorBanner message={copilotError} />
        <Button onClick={handleConnectCopilot} className="w-full gap-2">
          <LogIn className="h-3.5 w-3.5" /> Tentar novamente
        </Button>
      </div>
    );
  }

  return (
    <Button onClick={handleConnectCopilot} disabled={copilotConnecting} className="w-full gap-2">
      {copilotConnecting ? (
        <><Spinner size={14} className="text-primary-foreground" /> Conectando...</>
      ) : (
        <><LogIn className="h-3.5 w-3.5" /> Conectar GitHub Copilot</>
      )}
    </Button>
  );
}

/** Generic API key configuration for any provider */
function ApiKeyConfig({ provider, keyValue, setKeyValue, showKey, setShowKey, saving, saveResult, onSave, onDelete }: Readonly<{
  provider: ProviderInfo; keyValue: string; setKeyValue: (v: string) => void;
  showKey: boolean; setShowKey: (v: boolean) => void; saving: boolean; saveResult: 'ok' | 'error' | null;
  onSave: () => void; onDelete: () => void;
}>) {
  return (
    <div className="space-y-2 pt-1">
      {provider.authenticated ? (
        <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-success/10 border border-success/20">
          <div className="flex items-center gap-2">
            <Key className="h-3.5 w-3.5 text-success" />
            <span className="text-xs text-success font-medium">API key configurada</span>
          </div>
          <Button variant="ghost" size="sm" onClick={onDelete} disabled={saving} className="text-destructive hover:bg-destructive/10 gap-1">
            {saving ? <Spinner size={12} /> : <Trash2 className="h-3 w-3" />} Remover
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex gap-2">
            <div className="flex-1 relative">
              <Input type={showKey ? 'text' : 'password'} value={keyValue} onChange={(e) => setKeyValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onSave()} placeholder={provider.keyPlaceholder ?? 'API key'} className="pr-9 font-mono" />
              <IconButton size="sm" variant="muted" onClick={() => setShowKey(!showKey)} className="absolute right-1.5 top-1/2 -translate-y-1/2" title={showKey ? 'Ocultar' : 'Mostrar'}>
                {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </IconButton>
            </div>
            <Button onClick={onSave} disabled={saving || !keyValue.trim()} size="sm" className="gap-1.5 shrink-0">
              {(() => {
                if (saving) return <Spinner size={14} className="text-primary-foreground" />;
                if (saveResult === 'ok') return <Check className="h-3.5 w-3.5" />;
                return <Key className="h-3.5 w-3.5" />;
              })()} Salvar
            </Button>
          </div>
          {provider.keyUrl && provider.keyUrlLabel && (
            <Button variant="outline" size="sm" onClick={() => window.open(provider.keyUrl, '_blank', 'noopener,noreferrer')} className="w-full gap-2">
              <ExternalLink className="h-3.5 w-3.5" /> {provider.keyUrlLabel}
            </Button>
          )}
          {saveResult === 'error' && <ErrorBanner message="Falha ao salvar. Verifique se o ghost-server está rodando." />}
        </div>
      )}
      {provider.envHint && (
        <p className="text-xs text-muted-foreground/60 flex items-center gap-1">
          <Info className="h-2.5 w-2.5 shrink-0" /> {provider.envHint}
        </p>
      )}
    </div>
  );
}

// ─── Main Component ────────────────────────────────────────────────────

export function ModelsProvidersTab() {
  // ── Provider auth state ──
  const [authData, setAuthData] = useState<Record<string, ProviderAuth>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // API key form (generic, per-provider)
  const [keyValues, setKeyValues] = useState<Record<string, string>>({});
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [saveResults, setSaveResults] = useState<Record<string, 'ok' | 'error' | null>>({});

  // GitHub Copilot Device Flow
  const [deviceFlow, setDeviceFlow] = useState<DeviceFlowData | null>(null);
  const [copilotConnecting, setCopilotConnecting] = useState(false);
  const [copilotError, setCopilotError] = useState<string | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  // Ollama
  const [ollamaStarting, setOllamaStarting] = useState(false);

  // ── Model selection state ──
  const selectedModel = useSettingsStore((s) => s.selectedModel);
  const setSelectedModel = useSettingsStore((s) => s.setSelectedModel);
  const providerReady = useChatStore((s) => s.providerReady);

  const [models, setModels] = useState<AvailableModel[]>([]);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const initialExpandDone = useRef(false);

  const systemDefault = useMemo(() => getDefaultModelId(), [models]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Provider auth fetching ──

  const fetchAuth = useCallback(async () => {
    try {
      const res = await ghostClient.fetch(`/provider/auth`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setAuthData(data);
      setError(null);

      const bridge = getActiveBridge();
      if (bridge) {
        (bridge.models as WolfModelRegistry).refreshAuth?.().then(() => {
          useChatStore.getState().revalidateSelectedModel();
        }).catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAuth();
  }, [fetchAuth]);

  // ── Model fetching ──

  const refreshModels = useCallback(async () => {
    setModelsLoading(true);
    try {
      const bridge = getActiveBridge();
      if (bridge) {
        await (bridge.models as WolfModelRegistry).refreshAuth?.();
      }
      setModels(getAvailableModels());
    } catch {
      setModels(getAvailableModels());
    } finally {
      setModelsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshModels();
  }, [refreshModels, providerReady]);

  const groups = useMemo(() => groupByProvider(models), [models]);

  // Auto-expand the provider of the selected model
  useEffect(() => {
    if (initialExpandDone.current || groups.length === 0) return;
    initialExpandDone.current = true;
    if (selectedModel) {
      const pid = providerOf(selectedModel);
      if (groups.some((g) => g.id === pid)) {
        setExpandedId(pid);
        return;
      }
    }
    setExpandedId(groups[0].id);
  }, [groups, selectedModel]);

  // ── Provider list ──

  const providers: ProviderInfo[] = [
    {
      id: 'github-copilot',
      name: 'GitHub Copilot',
      description: 'OAuth via GitHub — principal motor de IA. Acessa modelos Claude, GPT e outros via Copilot.',
      authType: 'OAuth',
      authenticated: authData['github-copilot']?.authenticated ?? false,
      icon: GitHubIcon,
      envHint: 'Autenticação via OAuth Device Flow',
    },
    {
      id: 'anthropic',
      name: 'Anthropic',
      description: 'Claude Sonnet, Opus e Haiku via API key direta.',
      authType: 'API Key',
      authenticated: authData['anthropic']?.authenticated ?? false,
      icon: BedrockIcon,
      configurable: true,
      envHint: 'Também via env: ANTHROPIC_AUTH_TOKEN',
      keyPlaceholder: 'API key Anthropic (sk-ant-...)',
      keyUrl: 'https://console.anthropic.com/settings/keys',
      keyUrlLabel: 'Obter API key em console.anthropic.com',
      authEndpoint: '/auth/anthropic',
    },
    {
      id: 'openai',
      name: 'OpenAI',
      description: 'GPT-4o, GPT-4, o1 e outros modelos via API key direta.',
      authType: 'API Key',
      authenticated: authData['openai']?.authenticated ?? false,
      icon: OpenAIIcon,
      configurable: true,
      envHint: 'Também via env: OPENAI_API_KEY',
      keyPlaceholder: 'API key OpenAI (sk-...)',
      keyUrl: 'https://platform.openai.com/api-keys',
      keyUrlLabel: 'Obter API key em platform.openai.com',
      authEndpoint: '/auth/openai',
    },
    {
      id: 'google',
      name: 'Google Gemini',
      description: 'Gemini Pro, Flash e Ultra via API key direta.',
      authType: 'API Key',
      authenticated: authData['google']?.authenticated ?? false,
      icon: GeminiIcon,
      configurable: true,
      envHint: 'Também via env: GOOGLE_API_KEY',
      keyPlaceholder: 'API key Google (AIza...)',
      keyUrl: 'https://aistudio.google.com/apikey',
      keyUrlLabel: 'Obter API key em aistudio.google.com',
      authEndpoint: '/auth/google',
    },
    {
      id: 'ollama',
      name: 'Ollama',
      description: 'Modelos locais (Llama, Mistral, Qwen, etc). Precisa do Ollama rodando localmente.',
      authType: 'Local',
      authenticated: authData['ollama']?.authenticated ?? false,
      icon: OllamaIcon,
    },
  ];

  // ── Provider auth handlers ──

  const handleSaveKey = useCallback(async (prov: ProviderInfo) => {
    const key = keyValues[prov.id]?.trim();
    if (!key || !prov.authEndpoint) return;
    setSaving(true);
    setSaveResults((prev) => ({ ...prev, [prov.id]: null }));
    try {
      const res = await ghostClient.fetch(prov.authEndpoint, {
        method: 'POST',
        body: JSON.stringify({ token: key }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setSaveResults((prev) => ({ ...prev, [prov.id]: 'ok' }));
      setKeyValues((prev) => ({ ...prev, [prov.id]: '' }));
      setShowKeys((prev) => ({ ...prev, [prov.id]: false }));
      await fetchAuth();
      await refreshModels();
      emitAuthUpdated(prov.id);
    } catch {
      setSaveResults((prev) => ({ ...prev, [prov.id]: 'error' }));
    } finally {
      setSaving(false);
      setTimeout(() => setSaveResults((prev) => ({ ...prev, [prov.id]: null })), 3000);
    }
  }, [keyValues, fetchAuth, refreshModels]);

  const handleDeleteKey = useCallback(async (prov: ProviderInfo) => {
    if (!prov.authEndpoint) return;
    setSaving(true);
    try {
      await ghostClient.fetch(prov.authEndpoint, { method: 'DELETE' });
      await fetchAuth();
      await refreshModels();
    } catch {
      // silent
    } finally {
      setSaving(false);
    }
  }, [fetchAuth, refreshModels]);

  const handleDeleteCopilot = useCallback(async () => {
    setSaving(true);
    try {
      await ghostClient.fetch(`/auth/github-copilot`, { method: 'DELETE' });
      await fetchAuth();
      await refreshModels();
    } catch {
      // silent
    } finally {
      setSaving(false);
    }
  }, [fetchAuth, refreshModels]);

  const handleStartOllama = useCallback(async () => {
    setOllamaStarting(true);
    try {
      const res = await ghostClient.fetch('/provider/ollama/start', { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await fetchAuth();
      await refreshModels();
    } catch {
      // silent
    } finally {
      setOllamaStarting(false);
    }
  }, [fetchAuth, refreshModels]);

  const handleStopOllama = useCallback(async () => {
    setOllamaStarting(true);
    try {
      const res = await ghostClient.fetch('/provider/ollama/stop', { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await fetchAuth();
      await refreshModels();
    } catch {
      // silent
    } finally {
      setOllamaStarting(false);
    }
  }, [fetchAuth, refreshModels]);

  const handleConnectCopilot = useCallback(async () => {
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    const { signal } = abort;

    setCopilotConnecting(true);
    setCopilotError(null);
    setDeviceFlow(null);
    setCodeCopied(false);

    try {
      const res = await ghostClient.fetch(`/provider/github-copilot/oauth/authorize`, {
        method: 'POST',
        signal,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      const flow = await res.json() as DeviceFlowData;
      if (signal.aborted) return;
      setDeviceFlow(flow);

      const cbRes = await ghostClient.fetch(`/provider/github-copilot/oauth/callback`, {
        method: 'POST',
        body: JSON.stringify({ device_code: flow.device_code, interval: flow.interval }),
        signal,
      });
      if (signal.aborted) return;

      if (!cbRes.ok) {
        const err = await cbRes.json().catch(() => ({ error: `HTTP ${cbRes.status}` }));
        throw new Error(err.error || `HTTP ${cbRes.status}`);
      }

      setDeviceFlow(null);
      setCopilotConnecting(false);
      await fetchAuth();
      await refreshModels();
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setCopilotError((e as Error).message);
      setCopilotConnecting(false);
    }
  }, [fetchAuth, refreshModels]);

  const handleCopyCode = useCallback(() => {
    if (!deviceFlow) return;
    navigator.clipboard.writeText(deviceFlow.user_code).catch(() => {});
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 2000);
  }, [deviceFlow]);

  const handleCancelCopilotFlow = useCallback(() => {
    abortRef.current?.abort();
    setCopilotConnecting(false);
    setDeviceFlow(null);
    setCopilotError(null);
  }, []);

  // Cleanup
  useEffect(() => {
    return () => { abortRef.current?.abort(); };
  }, []);

  // ── Model handlers ──

  const toggleSection = useCallback((providerId: string) => {
    setExpandedId((prev) => (prev === providerId ? null : providerId));
  }, []);

  const handleSelectDefault = useCallback(
    (modelId: string) => {
      setSelectedModel(modelId);
      setExpandedId(providerOf(modelId));
    },
    [setSelectedModel],
  );

  // ── Render ──

  return (
    <SettingsPageLayout
      title="Providers e Modelos"
      subtitle="Gerencie provedores de IA e selecione o modelo padrão."
    >
      {/* ═══ PROVIDERS SECTION ═══ */}
      <div className="space-y-4">
        <SectionHeader size="lg" icon={Plug}>Providers de IA</SectionHeader>

        {/* Loading / Error */}
        {loading && (
          <div className="flex items-center gap-2 py-2 px-3 rounded-lg bg-muted/20 text-muted-foreground text-xs">
            <Spinner size={14} />
            Carregando providers...
          </div>
        )}

        {error && (
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
        )}

        {/* Provider cards */}
        {!loading && (
          <div className="space-y-3">
            {providers.map((prov) => (
              <div
                key={prov.id}
                className={cn(
                  'rounded-xl border p-4 space-y-3 transition-colors duration-fast',
                  prov.authenticated
                    ? 'border-success/30 bg-success/5'
                    : 'border-border bg-muted/5',
                )}
              >
                {/* Provider header */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <prov.icon className={cn(
                      'h-5 w-5',
                      prov.authenticated ? 'text-success' : 'text-muted-foreground',
                    )} />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-foreground">
                          {prov.name}
                        </span>
                        {prov.beta && (
                          <Badge variant="warning" className="text-xs px-1.5 py-0">Beta</Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">{prov.authType}</p>
                    </div>
                  </div>

                  <ConnectionBadge
                    status={prov.authenticated ? 'connected' : 'disconnected'}
                    label={prov.authenticated ? 'Conectado' : 'Desconectado'}
                  />
                </div>

                {/* Description */}
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {prov.description}
                </p>

                {/* GitHub Copilot — disconnect */}
                {prov.id === 'github-copilot' && prov.authenticated && (
                  <div className="pt-1">
                    <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-success/10 border border-success/20">
                      <div className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 text-success" />
                        <span className="text-xs text-success font-medium">OAuth conectado</span>
                      </div>
                      <Button variant="ghost" size="sm" onClick={handleDeleteCopilot} disabled={saving} className="text-destructive hover:bg-destructive/10 gap-1">
                        {saving ? <Spinner size={12} /> : <Trash2 className="h-3 w-3" />} Desconectar
                      </Button>
                    </div>
                  </div>
                )}

                {/* GitHub Copilot — connect (Device Flow) */}
                {prov.id === 'github-copilot' && !prov.authenticated && (
                  <div className="pt-1 space-y-2">
                    <CopilotConnectUI
                      deviceFlow={deviceFlow} copilotError={copilotError} copilotConnecting={copilotConnecting}
                      codeCopied={codeCopied} handleCopyCode={handleCopyCode}
                      handleConnectCopilot={handleConnectCopilot} handleCancelCopilotFlow={handleCancelCopilotFlow}
                    />
                  </div>
                )}

                {/* API key config (generic for any configurable provider) */}
                {prov.configurable && (
                  <ApiKeyConfig
                    provider={prov}
                    keyValue={keyValues[prov.id] ?? ''}
                    setKeyValue={(v) => setKeyValues((prev) => ({ ...prev, [prov.id]: v }))}
                    showKey={showKeys[prov.id] ?? false}
                    setShowKey={(v) => setShowKeys((prev) => ({ ...prev, [prov.id]: v }))}
                    saving={saving}
                    saveResult={saveResults[prov.id] ?? null}
                    onSave={() => handleSaveKey(prov)}
                    onDelete={() => handleDeleteKey(prov)}
                  />
                )}

                {/* Ollama — start / stop / status */}
                {prov.id === 'ollama' && (
                  <div className="pt-1 space-y-2">
                    {authData['ollama']?.running ? (
                      <>
                        {!prov.authenticated && (
                          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-warning/10 border border-warning/20">
                            <AlertTriangle className="h-3.5 w-3.5 text-warning" />
                            <span className="text-xs text-warning font-medium">Rodando mas sem modelos. Execute: ollama pull llama3.2</span>
                          </div>
                        )}
                        <Button variant="outline" size="sm" onClick={handleStopOllama} disabled={ollamaStarting} className="w-full gap-2 text-destructive hover:bg-destructive/10">
                          {ollamaStarting ? <Spinner size={14} /> : <Square className="h-3.5 w-3.5" />}
                          {ollamaStarting ? 'Parando...' : 'Parar Ollama'}
                        </Button>
                      </>
                    ) : authData['ollama']?.installed ? (
                      <Button onClick={handleStartOllama} disabled={ollamaStarting} size="sm" className="w-full gap-2">
                        {ollamaStarting ? <Spinner size={14} /> : <Play className="h-3.5 w-3.5" />}
                        {ollamaStarting ? 'Iniciando...' : 'Iniciar Ollama'}
                      </Button>
                    ) : (
                      <Button variant="outline" size="sm" onClick={() => window.open('https://ollama.com/download', '_blank', 'noopener,noreferrer')} className="w-full gap-2">
                        <ExternalLink className="h-3.5 w-3.5" /> Baixar Ollama em ollama.com/download
                      </Button>
                    )}
                  </div>
                )}

                {!prov.configurable && prov.id !== 'ollama' && prov.envHint && (
                  <p className="text-xs text-muted-foreground/60 flex items-center gap-1 pt-1">
                    <Info className="h-3 w-3 shrink-0" />
                    {prov.envHint}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ═══ DIVIDER ═══ */}
      <Divider />

      {/* ═══ MODELS SECTION ═══ */}
      <div className="space-y-4">
        <div>
          <SectionHeader size="lg" icon={Cpu}>Modelo Padrão</SectionHeader>
          <p className="text-xs text-muted-foreground mt-1">
            O modelo selecionado aqui é usado automaticamente ao criar novas conversas.
          </p>
        </div>

        {/* Current default info */}
        {selectedModel && !modelsLoading && (
          <div className="px-3 py-2.5 rounded-xl border border-primary/20 bg-primary/5">
            <div className="flex items-center gap-2">
              <Star className="h-3.5 w-3.5 text-primary fill-primary" />
              <span className="text-xs text-foreground font-medium">
                {models.find((m) => m.id === selectedModel)?.label ?? selectedModel}
              </span>
              <span className="text-xs text-muted-foreground/50">
                ({providerOf(selectedModel)})
              </span>
            </div>
          </div>
        )}

        {/* Loading */}
        {modelsLoading && (
          <div className="flex items-center gap-2 px-3 py-3 rounded-lg bg-muted/20 text-muted-foreground text-xs">
            <Spinner size={14} />
            Carregando modelos...
          </div>
        )}

        {/* Model list by provider */}
        {!modelsLoading && (
          <div className="space-y-2">
            {groups.map((group) => {
              const isExpanded = expandedId === group.id;
              const hasSelected = group.models.some((m) => m.id === selectedModel);
              const { Icon } = group.meta;

              return (
                <div key={group.id} className="rounded-xl border border-border overflow-hidden">
                  <Button
                    variant="ghost"
                    onClick={() => toggleSection(group.id)}
                    className={cn(
                      'w-full flex items-center gap-2.5 px-3 py-2.5 h-auto rounded-none justify-start',
                      isExpanded && 'border-b border-border/50',
                    )}
                  >
                    <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
                    <div className="flex-1 text-left">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-foreground">{group.meta.label}</span>
                        <span className="text-xs text-muted-foreground/60 tabular-nums">
                          {group.models.length} {group.models.length === 1 ? 'modelo' : 'modelos'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {hasSelected && !isExpanded && <StatusDot color="primary" size="md" />}
                      <ChevronRight className={cn(
                        'h-3.5 w-3.5 text-muted-foreground/50 transition-transform duration-fast',
                        isExpanded && 'rotate-90',
                      )} />
                    </div>
                  </Button>

                  {isExpanded && (
                    <div className="max-h-[280px] overflow-y-auto">
                      {group.models.map((model, idx) => {
                        const isSelected = model.id === selectedModel;
                        const isSystemDefault = model.id === systemDefault;
                        return (
                          <Button
                            key={model.id}
                            variant="ghost"
                            onClick={() => handleSelectDefault(model.id)}
                            className={cn(
                              'w-full flex items-center gap-3 px-3 py-2.5 h-auto rounded-none justify-start',
                              isSelected && 'bg-primary/5',
                              idx < group.models.length - 1 && 'border-b border-border/30',
                            )}
                          >
                            <div className={cn(
                              'h-4 w-4 rounded-full border-2 shrink-0 flex items-center justify-center transition-colors duration-fast',
                              isSelected ? 'border-primary bg-primary' : 'border-muted-foreground/30',
                            )}>
                              {isSelected && <Check className="h-2.5 w-2.5 text-primary-foreground" />}
                            </div>
                            <div className="flex-1 min-w-0 text-left">
                              <div className="flex items-center gap-1.5">
                                <span className={cn('text-xs font-medium', isSelected ? 'text-primary' : 'text-foreground')}>
                                  {model.label}
                                </span>
                                {model.thinking && <Brain className="h-3 w-3 text-info/70" />}
                                {isSystemDefault && !isSelected && (
                                  <Badge variant="muted" className="text-xs px-1.5 py-0">recomendado</Badge>
                                )}
                              </div>
                              <p className="text-xs text-muted-foreground/70 mt-0.5 truncate">{model.description}</p>
                            </div>
                            {isSelected && (
                              <Badge variant="default" className="text-xs shrink-0">padrão</Badge>
                            )}
                          </Button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            {models.length === 0 && (
              <EmptyState
                icon={Cpu}
                title="Nenhum modelo disponível."
                description="Configure um provider acima para ver os modelos."
              />
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="pt-2 border-t border-border/50">
        <div className="flex items-start gap-2 text-xs text-muted-foreground/70">
          <Info className="h-3 w-3 mt-0.5 shrink-0" />
          <p>
            Credenciais são armazenadas localmente em <span className="font-mono">~/.ghost/auth.json</span>.
            Modelos com <Brain className="h-2.5 w-2.5 inline text-info/70" /> suportam thinking (raciocínio estendido).
          </p>
        </div>
      </div>
    </SettingsPageLayout>
  );
}
