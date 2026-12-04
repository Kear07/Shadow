/**
 * Wolf Tab — Permissões e configuração do Wolf.
 *
 * Tudo é lido do ghost-server (GET /config) e salvo via PATCH /config.
 * O ghost-server aplica hot reload automaticamente.
 * Skills são gerenciadas pela aba dedicada (SkillsTab).
 */

'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  Button,
  ErrorBanner,
  IconButton,
  Input,
  SectionHeader,
  SettingsPageLayout,
  Spinner,
  Toggle,
  Tooltip,
} from '@/design-system'
import { useGhostConfigStore } from '@/store/ghostConfigStore';
import { getElectronAPI } from '@/store/settingsStore';
import { cn } from '@/lib/utils';
import {
  FileText,
  Info,
  Plus,
  X,
  Bug,
  Shield,
  ShieldCheck,
  ShieldX,
  ShieldQuestion,
} from 'lucide-react';


// ─── Constantes de permissões ─────────────────────────────────────

/** Valores possíveis de permissão no ghost-server */
const PERMISSION_VALUES = ['allow', 'deny'] as const;
type PermissionValue = (typeof PERMISSION_VALUES)[number];

/** Metadados de exibição para cada valor de permissão */
const PERMISSION_VALUE_META: Record<PermissionValue, { label: string; icon: typeof ShieldCheck; colorClass: string }> = {
  allow: { label: 'Permitir', icon: ShieldCheck, colorClass: 'text-success' },
  deny: { label: 'Negar', icon: ShieldX, colorClass: 'text-destructive' },
};

/** Labels legíveis para tools conhecidas do ghost-server */
const TOOL_LABELS: Record<string, string> = {
  '*': 'Todas as tools (wildcard)',
  read: 'Read — Ler arquivos',
  edit: 'Edit — Editar arquivos',
  write: 'Write — Criar/sobrescrever arquivos',
  glob: 'Glob — Buscar por padrão de nome',
  grep: 'Grep — Buscar conteúdo em arquivos',
  list: 'List — Listar diretórios',
  bash: 'Bash — Executar comandos no terminal',
  task: 'Task — Sub-agentes',
  skill: 'Skill — Carregar skills',
  lsp: 'LSP — Language Server Protocol',
  todoread: 'TodoRead — Ler lista de tarefas',
  todowrite: 'TodoWrite — Gerenciar tarefas',
  webfetch: 'WebFetch — Buscar conteúdo web',
  websearch: 'WebSearch — Pesquisar na web',
  codesearch: 'CodeSearch — Buscar código',
  memory_save: 'Memory Save — Salvar memórias',
  memory_search: 'Memory Search — Buscar memórias',
  memory_list: 'Memory List — Listar memórias',
  plans: 'Plans — Gerenciar planos',
  doom_loop: 'Doom Loop — Detecção de loops',
};

/**
 * Seção de gerenciamento de permissões.
 * Exibe cada permissão como uma linha com radio buttons allow/deny.
 * Lê do config do ghost-server e salva via PATCH /config.
 */
function PermissionsSection({
  permissions,
  onSetPermission,
  onRemovePermission,
  onSetAll,
  disabled,
}: Readonly<{
  permissions: Record<string, unknown>;
  onSetPermission: (key: string, value: string) => Promise<void>;
  onRemovePermission: (key: string) => Promise<void>;
  onSetAll: (perms: Record<string, unknown>) => Promise<void>;
  disabled?: boolean;
}>) {
  const [newKey, setNewKey] = useState('');

  // Separar permissões simples (string) de complexas (object, ex: external_directory)
  const simpleEntries: [string, string][] = [];
  const complexEntries: [string, unknown][] = [];

  for (const [key, value] of Object.entries(permissions)) {
    if (typeof value === 'string') {
      simpleEntries.push([key, value]);
    } else {
      complexEntries.push([key, value]);
    }
  }

  // Ordenar: wildcard primeiro, depois alfabético
  simpleEntries.sort((a, b) => {
    if (a[0] === '*') return -1;
    if (b[0] === '*') return 1;
    return a[0].localeCompare(b[0]);
  });

  const handleAddKey = useCallback(() => {
    const trimmed = newKey.trim().toLowerCase();
    if (!trimmed || trimmed in permissions) return;
    void onSetPermission(trimmed, 'allow');
    setNewKey('');
  }, [newKey, permissions, onSetPermission]);

  // Atalho: setar TODAS as tools conhecidas para um valor.
  // Inclui todas do TOOL_LABELS + as que já existem no config,
  // garantindo que "Permitir tudo" realmente permita tudo.
  const setAllSimpleTo = useCallback(
    (value: PermissionValue) => {
      const updated: Record<string, unknown> = {};
      // 1. Incluir todas as tools conhecidas
      for (const key of Object.keys(TOOL_LABELS)) {
        updated[key] = value;
      }
      // 2. Incluir tools extras que já existem no config (custom)
      for (const [key, val] of Object.entries(permissions)) {
        if (typeof val === 'string') {
          updated[key] = value;
        } else {
          updated[key] = val; // preservar complexas (ex: external_directory)
        }
      }
      void onSetAll(updated);
    },
    [permissions, onSetAll],
  );

  return (
    <div>
      <SectionHeader size="sm" className="px-3 mb-2 flex items-center gap-1.5">
        <Shield className="h-3.5 w-3.5" />
        Permissões do Agent
      </SectionHeader>

      <div className="mx-3 space-y-2">
        {/* Ações rápidas */}
        <div className="flex gap-1.5 pb-1">
          <Button
            onClick={() => setAllSimpleTo('allow')}
            disabled={disabled}
            variant="ghost"
            size="sm"
            className="bg-success/10 text-success hover:bg-success/20"
          >
            <ShieldCheck className="h-3 w-3" />
            Permitir tudo
          </Button>
          <Button
            onClick={() => setAllSimpleTo('deny')}
            disabled={disabled}
            variant="ghost"
            size="sm"
            className="bg-destructive/10 text-destructive hover:bg-destructive/20"
          >
            <ShieldX className="h-3 w-3" />
            Negar tudo
          </Button>
        </div>

        {/* Lista de permissões simples */}
        {simpleEntries.map(([key, value]) => {
          const label = TOOL_LABELS[key] ?? key;
          const isWildcard = key === '*';

          return (
            <div
              key={key}
              className={cn(
                'flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2.5 py-1.5 rounded-md border group',
                isWildcard
                  ? 'bg-primary/5 border-primary/20'
                  : 'bg-muted/10 border-border/50',
              )}
            >
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <span
                  className={cn(
                    'text-xs truncate',
                    isWildcard ? 'font-semibold text-foreground' : 'text-foreground',
                  )}
                  title={label}
                >
                  {label}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                {PERMISSION_VALUES.map((pv) => {
                  const meta = PERMISSION_VALUE_META[pv];
                  const Icon = meta.icon;
                  const isActive = value === pv;

                  return (
                    <Button
                      key={pv}
                      onClick={() => void onSetPermission(key, pv)}
                      disabled={disabled}
                      variant="ghost"
                      size="sm"
                      title={meta.label}
                      className={cn(
                        'h-auto px-1.5 py-0.5 text-xs',
                        isActive
                          ? `${meta.colorClass} bg-current/10 font-medium`
                          : 'text-muted-foreground/50 hover:text-muted-foreground',
                      )}
                    >
                      <Icon className="h-3 w-3" />
                      <span className={isActive ? meta.colorClass : ''}>{meta.label}</span>
                    </Button>
                  );
                })}

                {/* Botão remover (não para wildcard) */}
                {!isWildcard && (
                  <Tooltip content="Remover">
                    <IconButton
                      onClick={() => void onRemovePermission(key)}
                      disabled={disabled}
                      size="xs"
                      variant="destructive"
                      className="opacity-0 group-hover:opacity-100 transition-opacity ml-1"
                    >
                      <X className="h-3 w-3" />
                    </IconButton>
                  </Tooltip>
                )}
              </div>
            </div>
          );
        })}

        {/* Permissões complexas (ex: external_directory) — exibição read-only */}
        {complexEntries.map(([key, value]) => (
          <div
            key={key}
            className="flex items-center justify-between px-2.5 py-1.5 rounded-md bg-muted/10 border border-border/50"
          >
            <span className="text-xs text-foreground" title={TOOL_LABELS[key] ?? key}>
              {TOOL_LABELS[key] ?? key}
            </span>
            <span className="text-xs text-muted-foreground font-mono truncate max-w-[180px]" title={JSON.stringify(value)}>
              {JSON.stringify(value)}
            </span>
          </div>
        ))}

        {/* Adicionar nova permissão */}
        <div className="flex gap-1.5 pt-1">
          <Input
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAddKey()}
            placeholder="nome_da_tool"
            disabled={disabled}
            className="flex-1 font-mono text-xs"
          />
          <IconButton
            onClick={handleAddKey}
            disabled={disabled || !newKey.trim()}
            size="sm"
            variant="ghost"
            className={cn(
              newKey.trim()
                ? 'bg-primary/10 text-primary hover:bg-primary/20'
                : 'bg-muted/10 text-muted-foreground cursor-not-allowed',
            )}
          >
            <Plus className="h-3 w-3" />
          </IconButton>
        </div>

        {/* Info sobre permissões */}
        <div className="flex items-start gap-1.5 text-xs text-muted-foreground/70 pt-1">
          <ShieldQuestion className="h-2.5 w-2.5 mt-0.5 shrink-0" />
          <span>
            Tools sem permissão definida usam o comportamento padrão: tools destrutivas
            (bash, write, edit) pedem aprovação; as demais são permitidas.
            O wildcard <span className="font-mono">*</span> se aplica a todas.
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * Tab Wolf — Permissões, caminho do config, debug mode, recarregar.
 */
export function GhostTab() {
  const {
    permissions,
    filePath,
    loading,
    saving,
    error,
    loaded,
    loadFromDisk,
    setPermission,
    removePermission,
    setAllPermissions,
  } = useGhostConfigStore();

  // Estado do debug mode (Electron only)
  const [debugMode, setDebugMode] = useState(false);
  const [debugLoading, setDebugLoading] = useState(false);
  const [debugAvailable, setDebugAvailable] = useState(false);

  // Carregar config ao montar
  useEffect(() => {
    if (!loaded) {
      void loadFromDisk();
    }
  }, [loaded, loadFromDisk]);

  // Carregar estado inicial do debug mode (Electron only)
  useEffect(() => {
    const api = getElectronAPI();
    if (api?.getWolfDebug) {
      setDebugAvailable(true);
      void api.getWolfDebug().then((enabled) => {
        setDebugMode(enabled);
      });
    }
  }, []);

  // Handler para alternar debug mode
  const handleDebugToggle = useCallback(async (enabled: boolean) => {
    const api = getElectronAPI();
    if (!api?.setWolfDebug) return;

    setDebugLoading(true);
    try {
      const success = await api.setWolfDebug(enabled);
      if (success) {
        setDebugMode(enabled);
      }
    } catch {
      // Falha silenciosa — o toggle não muda
    } finally {
      setDebugLoading(false);
    }
  }, []);

  return (
    <SettingsPageLayout
      loading={loading || saving}
      loadingText={loading ? 'Carregando configuração...' : 'Salvando...'}
      error={error}
    >
      {/* Permissões */}
      <PermissionsSection
        permissions={permissions}
        onSetPermission={setPermission}
        onRemovePermission={removePermission}
        onSetAll={setAllPermissions}
        disabled={saving || loading}
      />

      {/* Config file info */}
      <div>
        <SectionHeader size="sm" className="px-3 mb-2 flex items-center gap-1.5">
          <FileText className="h-3.5 w-3.5" />
          Arquivo de Configuração
        </SectionHeader>
        <div className="mx-3 p-3 rounded-lg bg-muted/10 border border-border space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-base text-muted-foreground">Caminho</span>
            <span className="text-xs text-foreground font-mono truncate max-w-[250px]" title={filePath ?? 'Não encontrado'}>
              {filePath ?? 'Não encontrado'}
            </span>
          </div>
        </div>
      </div>

      {/* Manutenção */}
      <div>
        <SectionHeader size="sm" className="px-3 mb-2">
          Manutenção
        </SectionHeader>
        <div className="space-y-1.5 px-3">
          {/* Debug mode toggle (Electron only) */}
          {debugAvailable && (
            <div className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-muted/30 transition-colors duration-fast">
              <div className="flex items-center gap-2">
                <Bug className={cn('h-4 w-4 shrink-0', debugMode ? 'text-warning' : 'text-muted-foreground')} />
                <div>
                  <span className="text-base text-foreground block">Modo debug</span>
                  <span className="text-xs text-muted-foreground block">
                    {debugLoading
                      ? 'Reiniciando ghost-server...'
                      : 'Captura tráfego HTTP via /monitor'}
                  </span>
                </div>
              </div>
              {debugLoading ? (
                <Spinner className="text-warning" />
              ) : (
                <Toggle
                  checked={debugMode}
                  onChange={(checked) => void handleDebugToggle(checked)}
                  color="warning"
                  label="Modo debug do ghost-server"
                />
              )}
            </div>
          )}

          <Button
            onClick={() => void loadFromDisk()}
            disabled={loading}
            variant="ghost"
            className="flex items-center gap-2 w-full justify-start px-3 py-2 h-auto"
          >
            <Spinner size={16} className="text-info shrink-0" />
            <div>
              <span className="text-base text-foreground block">Recarregar do servidor</span>
              <span className="text-xs text-muted-foreground block">
                Recarrega a configuração do Shadow
              </span>
            </div>
          </Button>
        </div>
      </div>

      {/* Info */}
      <div className="px-3 pt-2 border-t border-border/50">
        <div className="flex items-start gap-2 text-xs text-muted-foreground">
          <Info className="h-3 w-3 mt-0.5 shrink-0" />
          <span>
            Configurações são lidas e salvas diretamente no ghost-server via API.
            O arquivo em <span className="font-mono">~/.shadow/opencode.json</span> (ou <span className="font-mono">~/shadow-config/.shadow-dev/</span> em dev) é
            atualizado automaticamente pelo servidor.
          </span>
        </div>
      </div>
    </SettingsPageLayout>
  );
}
