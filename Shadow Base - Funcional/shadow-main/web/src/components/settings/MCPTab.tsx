"use client";

import { useEffect, useState, useCallback } from "react";
import { useMCPStore, type MCPServer } from "@/store/mcpStore";
import type { MCPToolInfo } from "@shadow/shared";
import { cn } from "@/lib/utils";
import {
  RefreshCw,
  Server,
  Globe,
  Terminal,
  Plus,
  Key,
  Trash2,
  Wrench,
} from "lucide-react";
import {
  Badge,
  Button,
  ConnectionBadge,
  EmptyState,
  ErrorBanner,
  ExpandableCard,
  IconButton,
  Input,
  KeyValueEditor,
  kvPair,
  type KeyValuePair,
  MetadataGrid,
  SectionHeader,
  SegmentedControl,
  SettingsPageLayout,
  Spinner,
  Toggle,
  Tooltip,
} from "@/design-system";

/** Descrição resumida do servidor para exibição na lista */
function serverDescription(server: MCPServer): string {
  if (server.type === 'stdio') {
    const cmd = server.command || '';
    const args = server.args?.join(' ') || '';
    return args ? `${cmd} ${args}` : cmd;
  }
  return server.url || '';
}

/** Ícone do tipo de servidor */
function ServerTypeIcon({ type }: Readonly<{ type: 'remote' | 'stdio' }>) {
  return type === 'stdio'
    ? <Terminal className="h-4 w-4 text-muted-foreground shrink-0" />
    : <Globe className="h-4 w-4 text-muted-foreground shrink-0" />;
}

/** Validate the MCP server form fields and return an error or null. */
function validateMcpForm(key: string, formType: 'remote' | 'stdio', url: string, command: string): string | null {
  if (!key.trim()) return "Nome é obrigatório";
  if (!/^[a-zA-Z0-9_-]+$/.test(key.trim())) return "Nome do servidor só pode conter letras, números, - e _ (sem espaços)";
  if (formType === 'remote') {
    if (!url.trim()) return "URL é obrigatória";
    try { new URL(url.trim()); } catch { return "URL inválida"; }
  } else if (!command.trim()) {
    return "Comando é obrigatório";
  }
  return null;
}

/* ── Helpers para converter env/headers de Record para KeyValuePair[] ── */

function recordToPairs(record: Record<string, string> | undefined): KeyValuePair[] {
  if (!record) return [kvPair()];
  const entries = Object.entries(record);
  return entries.length > 0 ? entries.map(([k, v]) => kvPair(k, v)) : [kvPair()];
}

function recordToReadOnlyPairs(record: Record<string, string> | undefined): KeyValuePair[] {
  if (!record) return [];
  return Object.entries(record).map(([k, v]) => kvPair(k, v));
}

function pairsToRecord(pairs: KeyValuePair[]): Record<string, string> {
  const record: Record<string, string> = {};
  for (const p of pairs) {
    const k = p.key.trim();
    const v = p.value.trim();
    if (k && v) record[k] = v;
  }
  return record;
}

/** Renders the expanded details of a server (env editors, tools, headers, auth) */
function ServerExpandedContent({ server, serverTools, toolsLoading, isEditingEnv, editEnvPairs, setEditEnvPairs, saveEnv, setEditingEnv, startEditEnv, isEditingHdr, editHeaderPairs, setEditHeaderPairs, saveHeaders, setEditingHeaders, startEditHeaders }: Readonly<{
  server: MCPServer; serverTools: Record<string, MCPToolInfo[]>; toolsLoading: string | null;
  isEditingEnv: boolean; editEnvPairs: KeyValuePair[]; setEditEnvPairs: (p: KeyValuePair[]) => void;
  saveEnv: (key: string) => void; setEditingEnv: (v: string | null) => void; startEditEnv: (s: MCPServer) => void;
  isEditingHdr: boolean; editHeaderPairs: KeyValuePair[]; setEditHeaderPairs: (p: KeyValuePair[]) => void;
  saveHeaders: (key: string) => void; setEditingHeaders: (v: string | null) => void; startEditHeaders: (s: MCPServer) => void;
}>) {
  const hasEnv = server.env && Object.keys(server.env).length > 0;
  const hasHeaders = server.type === 'remote' && server.headers && Object.keys(server.headers).length > 0;

  return (
    <>
      {server.statusError && <ErrorBanner message={server.statusError} />}

      {server.status === 'auth_required' && server.authUrl && (
        <div className="px-2.5 py-2 rounded-md bg-warning/10 border border-warning/20 flex items-center gap-2">
          <Key className="h-3.5 w-3.5 text-warning shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground">Autenticação OAuth necessária</p>
            <p className="text-xs text-muted-foreground">Clique no botão para autenticar no navegador.</p>
          </div>
          <Button size="sm" variant="outline" className="shrink-0" onClick={() => window.open(server.authUrl, '_blank')}>
            <Key className="h-3 w-3 mr-1" /> Autenticar
          </Button>
        </div>
      )}

      <div className="space-y-1.5">
        <SectionHeader size="sm">Detalhes</SectionHeader>
        <MetadataGrid items={[
          server.serverName ? ["Nome", <span key="name" className="font-mono">{server.serverName}</span>] : null,
          server.version ? ["Versão", <span key="ver" className="font-mono">{server.version}</span>] : null,
          server.type === 'remote' ? ["URL", <span key="url" className="font-mono">{server.url}</span>] : null,
          server.type === 'stdio' ? ["Comando", <span key="cmd" className="font-mono">{server.command}</span>] : null,
          server.type === 'stdio' && server.args && server.args.length > 0 ? ["Args", <span key="args" className="font-mono">{server.args.join(' ')}</span>] : null,
        ]} />
      </div>

      <ServerToolsList serverKey={server.key} tools={serverTools[server.key]} toolsLoading={toolsLoading} toolCount={server.toolCount} serverStatus={server.status} />

      <ServerEnvSection server={server} isEditing={isEditingEnv} editPairs={editEnvPairs} setEditPairs={setEditEnvPairs} onSave={() => saveEnv(server.key)} onCancel={() => setEditingEnv(null)} onStartEdit={() => startEditEnv(server)} hasEnv={!!hasEnv} />

      {server.type === 'remote' && (
        <ServerHeadersSection server={server} isEditing={isEditingHdr} editPairs={editHeaderPairs} setEditPairs={setEditHeaderPairs} onSave={() => saveHeaders(server.key)} onCancel={() => setEditingHeaders(null)} onStartEdit={() => startEditHeaders(server)} hasHeaders={!!hasHeaders} />
      )}
    </>
  );
}

function ServerToolsList({ serverKey, tools, toolsLoading, toolCount, serverStatus }: Readonly<{
  serverKey: string; tools?: MCPToolInfo[]; toolsLoading: string | null; toolCount?: number; serverStatus?: string;
}>) {
  let toolsContent: React.ReactNode;
  if (toolsLoading === serverKey) {
    toolsContent = (
      <div className="flex items-center gap-1.5 py-1"><Spinner size={12} /><span className="text-xs text-muted-foreground">Carregando tools...</span></div>
    );
  } else if (tools?.length) {
    toolsContent = (
      <div className="space-y-0.5 max-h-40 overflow-y-auto">
        {tools.map((tool) => (
          <div key={tool.name} className="flex items-start gap-2 px-2 py-1 rounded-md hover:bg-muted/30 transition-colors">
            <span className="font-mono text-xs text-primary/80 shrink-0">{tool.name}</span>
            {tool.description && <span className="text-xs text-muted-foreground/60 truncate">{tool.description}</span>}
          </div>
        ))}
      </div>
    );
  } else {
    toolsContent = (
      <p className="text-xs text-muted-foreground/40 italic">{serverStatus === 'connected' ? 'Nenhuma tool registrada' : 'Servidor desconectado'}</p>
    );
  }

  return (
    <div className="space-y-1.5">
      <SectionHeader size="sm" icon={Wrench}>Tools ({toolCount ?? 0})</SectionHeader>
      {toolsContent}
    </div>
  );
}

function ServerEnvSection({ server, isEditing, editPairs, setEditPairs, onSave, onCancel, onStartEdit, hasEnv }: Readonly<{
  server: MCPServer; isEditing: boolean; editPairs: KeyValuePair[]; setEditPairs: (p: KeyValuePair[]) => void;
  onSave: () => void; onCancel: () => void; onStartEdit: () => void; hasEnv: boolean;
}>) {
  let envContent: React.ReactNode;
  if (isEditing) {
    envContent = (
      <KeyValueEditor pairs={editPairs} onChange={setEditPairs} label="variáveis de ambiente" uppercaseKey onSave={onSave} onCancel={onCancel} />
    );
  } else if (hasEnv) {
    envContent = (
      <KeyValueEditor pairs={recordToReadOnlyPairs(server.env)} onChange={() => {}} label="variáveis de ambiente" readOnly />
    );
  } else {
    envContent = (
      <p className="text-xs text-muted-foreground/40 italic">Nenhuma variável configurada</p>
    );
  }

  return (
    <div className="space-y-1.5">
      <SectionHeader size="sm" icon={Key} trailing={!isEditing && <Button variant="ghost" size="sm" onClick={onStartEdit} className="text-xs text-primary hover:text-primary/80 h-auto px-0">Editar</Button>}>Variáveis de ambiente</SectionHeader>
      {envContent}
    </div>
  );
}

function ServerHeadersSection({ server, isEditing, editPairs, setEditPairs, onSave, onCancel, onStartEdit, hasHeaders }: Readonly<{
  server: MCPServer; isEditing: boolean; editPairs: KeyValuePair[]; setEditPairs: (p: KeyValuePair[]) => void;
  onSave: () => void; onCancel: () => void; onStartEdit: () => void; hasHeaders: boolean;
}>) {
  let headersContent: React.ReactNode;
  if (isEditing) {
    headersContent = (
      <KeyValueEditor pairs={editPairs} onChange={setEditPairs} keyPlaceholder="Header-Name" label="HTTP headers" onSave={onSave} onCancel={onCancel} />
    );
  } else if (hasHeaders) {
    headersContent = (
      <KeyValueEditor pairs={recordToReadOnlyPairs(server.headers)} onChange={() => {}} label="HTTP headers" readOnly />
    );
  } else {
    headersContent = (
      <p className="text-xs text-muted-foreground/40 italic">Nenhum header configurado</p>
    );
  }

  return (
    <div className="space-y-1.5">
      <SectionHeader size="sm" icon={Globe} trailing={!isEditing && <Button variant="ghost" size="sm" onClick={onStartEdit} className="text-xs text-primary hover:text-primary/80 h-auto px-0">Editar</Button>}>HTTP Headers</SectionHeader>
      {headersContent}
    </div>
  );
}

/**
 * Tab MCP — Gerenciamento de servidores MCP.
 *
 * Suporta servidores remote (HTTP) e stdio (subprocesso local).
 * Permite configurar variáveis de ambiente (tokens, API keys).
 */
export function MCPTab() {
  const servers = useMCPStore((s) => s.servers);
  const loading = useMCPStore((s) => s.loading);
  const toggling = useMCPStore((s) => s.toggling);
  const syncError = useMCPStore((s) => s.syncError);
  const addServer = useMCPStore((s) => s.addServer);
  const addStdioServer = useMCPStore((s) => s.addStdioServer);
  const removeServer = useMCPStore((s) => s.removeServer);
  const toggleServer = useMCPStore((s) => s.toggleServer);
  const updateServerEnv = useMCPStore((s) => s.updateServerEnv);
  const updateServerHeaders = useMCPStore((s) => s.updateServerHeaders);
  const refreshStatus = useMCPStore((s) => s.refreshStatus);
  const importFromConfig = useMCPStore((s) => s.importFromConfig);

  useEffect(() => {
    void importFromConfig();
  }, [importFromConfig]);

  // ─── Form de adicionar servidor ─────────────────────────────────

  const [showForm, setShowForm] = useState(false);
  const [formType, setFormType] = useState<'remote' | 'stdio'>('remote');
  const [newKey, setNewKey] = useState("");
  // Remote fields
  const [newUrl, setNewUrl] = useState("");
  // Stdio fields
  const [newCommand, setNewCommand] = useState("");
  const [newArgs, setNewArgs] = useState("");
  // Env vars (shared)
  const [envPairs, setEnvPairs] = useState<KeyValuePair[]>([]);
  // Headers (remote only)
  const [headerPairs, setHeaderPairs] = useState<KeyValuePair[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  const resetForm = useCallback(() => {
    setNewKey("");
    setNewUrl("");
    setNewCommand("");
    setNewArgs("");
    setEnvPairs([]);
    setHeaderPairs([]);
    setFormError(null);
    setFormType('remote');
  }, []);

  const handleAdd = useCallback(async () => {
    const key = newKey.trim();
    const validationError = validateMcpForm(key, formType, newUrl, newCommand);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    // Montar env
    const env = pairsToRecord(envPairs);
    const hasEnv = Object.keys(env).length > 0;

    // Montar headers (remote only)
    const headers = pairsToRecord(headerPairs);
    const hasHeaders = Object.keys(headers).length > 0;

    setFormError(null);
    if (formType === 'remote') {
      const envArg = hasEnv ? env : undefined;
      const headersArg = hasHeaders ? headers : undefined;
      await addServer(key, newUrl.trim(), envArg, headersArg);
    } else {
      const command = newCommand.trim();
      const args = newArgs.trim()
        ? newArgs.trim().split(/\s+/).map(a => a.trim()).filter(Boolean)
        : undefined;
      await addStdioServer(key, command, args, hasEnv ? env : undefined);
    }

    // Limpar form se não houve erro
    const state = useMCPStore.getState();
    if (!state.syncError) {
      resetForm();
      setShowForm(false);
    }
  }, [newKey, newUrl, newCommand, newArgs, envPairs, headerPairs, formType, addServer, addStdioServer, resetForm]);

  // ─── Env vars editor (inline por servidor) ─────────────────────

  const [editingEnv, setEditingEnv] = useState<string | null>(null);
  const [editEnvPairs, setEditEnvPairs] = useState<KeyValuePair[]>([]);

  const startEditEnv = useCallback((server: MCPServer) => {
    setEditingEnv(server.key);
    setEditEnvPairs(recordToPairs(server.env));
  }, []);

  const saveEnv = useCallback(async (key: string) => {
    await updateServerEnv(key, pairsToRecord(editEnvPairs));
    setEditingEnv(null);
  }, [editEnvPairs, updateServerEnv]);

  // ─── Headers editor (inline por servidor remote) ───────────────

  const [editingHeaders, setEditingHeaders] = useState<string | null>(null);
  const [editHeaderPairs, setEditHeaderPairs] = useState<KeyValuePair[]>([]);

  const startEditHeaders = useCallback((server: MCPServer) => {
    setEditingHeaders(server.key);
    setEditHeaderPairs(recordToPairs(server.headers));
  }, []);

  const saveHeaders = useCallback(async (key: string) => {
    await updateServerHeaders(key, pairsToRecord(editHeaderPairs));
    setEditingHeaders(null);
  }, [editHeaderPairs, updateServerHeaders]);

  // ─── Confirmação de remoção ─────────────────────────────────────

  const [removing, setRemoving] = useState<string | null>(null);
  const [expandedServer, setExpandedServer] = useState<string | null>(null);
  const [serverTools, setServerTools] = useState<Record<string, MCPToolInfo[]>>({});
  const [toolsLoading, setToolsLoading] = useState<string | null>(null);
  const getServerTools = useMCPStore((s) => s.getServerTools);

  const handleRemove = useCallback(async (key: string) => {
    setRemoving(key);
    await removeServer(key);
    setRemoving(null);
  }, [removeServer]);

  // Buscar tools quando expandir um servidor
  const handleExpand = useCallback(async (key: string) => {
    const wasExpanded = expandedServer === key;
    setExpandedServer(wasExpanded ? null : key);

    // Se estiver expandindo e ainda não buscou tools deste servidor
    if (!wasExpanded && !serverTools[key]) {
      setToolsLoading(key);
      try {
        const tools = await getServerTools(key);
        setServerTools((prev) => ({ ...prev, [key]: tools }));
      } catch {
        setServerTools((prev) => ({ ...prev, [key]: [] }));
      }
      setToolsLoading(null);
    }
  }, [expandedServer, serverTools, getServerTools]);

  // ─── Header actions ─────────────────────────────────────────────

  const headerActions = (
    <>
      {loading && (
        <Badge variant="warning" className="text-xs px-1.5 py-0 mr-1">
          <Spinner size={10} className="mr-1" />
          Sincronizando...
        </Badge>
      )}
      <Tooltip content="Atualizar status">
        <IconButton size="sm" onClick={() => refreshStatus()}>
          <RefreshCw className="h-3.5 w-3.5" />
        </IconButton>
      </Tooltip>
      <Tooltip content="Adicionar servidor">
        <IconButton
          size="sm"
          onClick={() => { setShowForm(!showForm); if (showForm) resetForm(); }}
          className={showForm ? "bg-primary/15 text-primary" : undefined}
        >
          <Plus className="h-3.5 w-3.5" />
        </IconButton>
      </Tooltip>
    </>
  );

  return (
    <SettingsPageLayout
      title="Servidores MCP"
      subtitle={servers.length === 1 ? "1 servidor configurado" : `${servers.length} servidores configurados`}
      headerActions={headerActions}
      error={syncError}
      loading={loading && servers.length === 0}
      loadingText="Carregando servidores..."
    >
      {/* Form de adicionar servidor */}
      {showForm && (
        <div className="p-3 rounded-lg border border-primary/20 bg-primary/5 space-y-3">
          <SectionHeader size="md">Novo servidor MCP</SectionHeader>

          {/* Seletor de tipo */}
          <SegmentedControl
            value={formType}
            onChange={(v) => setFormType(v as 'remote' | 'stdio')}
            options={[
              { value: 'remote', label: 'Remote', icon: <Globe className="h-3 w-3" /> },
              { value: 'stdio', label: 'Stdio', icon: <Terminal className="h-3 w-3" /> },
            ]}
            size="sm"
            fullWidth
          />

          {/* Nome (shared) — só aceita letras, números, - e _ */}
          <Input
            placeholder="Nome (ex: firebase, my-server)"
            value={newKey}
            onChange={(e) => {
              const sanitized = e.target.value.replaceAll(/[^a-zA-Z0-9_-]/g, "");
              setNewKey(sanitized);
              setFormError(null);
            }}
            className="h-8 text-sm"
          />

          {/* Campos específicos do tipo */}
          {formType === 'remote' ? (
            <Input
              placeholder="URL (ex: http://127.0.0.1:3002/mcp)"
              value={newUrl}
              onChange={(e) => { setNewUrl(e.target.value); setFormError(null); }}
              className="h-8 text-sm font-mono"
              onKeyDown={(e) => { if (e.key === "Enter") void handleAdd(); }}
            />
          ) : (
            <div className="space-y-2">
              <Input
                placeholder="Comando (ex: npx)"
                value={newCommand}
                onChange={(e) => { setNewCommand(e.target.value); setFormError(null); }}
                className="h-8 text-sm font-mono"
              />
              <Input
                placeholder="Argumentos (ex: -y firebase-tools@latest mcp)"
                value={newArgs}
                onChange={(e) => { setNewArgs(e.target.value); setFormError(null); }}
                className="h-8 text-sm font-mono"
                onKeyDown={(e) => { if (e.key === "Enter") void handleAdd(); }}
              />
              <p className="text-xs text-muted-foreground/50">
                Argumentos separados por espaço
              </p>
            </div>
          )}

          {/* Variáveis de ambiente */}
          <div className="space-y-1.5">
            <SectionHeader size="sm" icon={Key}>
              Variáveis de ambiente
            </SectionHeader>
            {envPairs.length > 0 ? (
              <KeyValueEditor
                pairs={envPairs}
                onChange={setEnvPairs}
                label="variáveis de ambiente"
                uppercaseKey
              />
            ) : (
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground/40 italic">
                  Nenhuma variável configurada (opcional)
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setEnvPairs([kvPair()])}
                  className="gap-1 text-xs text-primary hover:text-primary/80 px-0 h-auto"
                >
                  <Plus className="h-3 w-3" />
                  Adicionar
                </Button>
              </div>
            )}
          </div>

          {/* HTTP Headers (remote only) */}
          {formType === 'remote' && (
            <div className="space-y-1.5">
              <SectionHeader size="sm" icon={Globe}>
                HTTP Headers
              </SectionHeader>
              {headerPairs.length > 0 ? (
                <KeyValueEditor
                  pairs={headerPairs}
                  onChange={setHeaderPairs}
                  keyPlaceholder="Header-Name"
                  label="HTTP headers"
                />
              ) : (
                <div className="flex items-center justify-between">
                  <p className="text-xs text-muted-foreground/40 italic">
                    Nenhum header configurado (ex: Authorization, API-Key)
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setHeaderPairs([kvPair()])}
                    className="gap-1 text-xs text-primary hover:text-primary/80 px-0 h-auto"
                  >
                    <Plus className="h-3 w-3" />
                    Adicionar
                  </Button>
                </div>
              )}
            </div>
          )}

          {formError && <ErrorBanner message={formError} />}

          <div className="flex items-center gap-2 justify-end">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => { setShowForm(false); resetForm(); }}
            >
              Cancelar
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={handleAdd}
              disabled={loading}
            >
              {loading ? (
                <>
                  <Spinner size={12} className="mr-1" />
                  Salvando...
                </>
              ) : (
                "Adicionar"
              )}
            </Button>
          </div>
        </div>
      )}

      {/* Lista de servidores */}
      <div className="space-y-1.5">
        {servers.map((server) => {
          const isToggling = toggling === server.key;
          const isRemoving = removing === server.key;
          const isExpanded = expandedServer === server.key;
          const isEditingEnv = editingEnv === server.key;
          const isEditingHdr = editingHeaders === server.key;
          const hasEnv = server.env && Object.keys(server.env).length > 0;
          const hasHeaders = server.type === 'remote' && server.headers && Object.keys(server.headers).length > 0;

          return (
            <ExpandableCard
              key={server.key}
              icon={<ServerTypeIcon type={server.type} />}
              title={server.key}
              description={serverDescription(server)}
              disabled={!server.enabled}
              expanded={isExpanded}
              onToggle={() => handleExpand(server.key)}
              badges={
                <>
                  <ConnectionBadge status={server.status || "disconnected"} />
                  <Badge variant="outline" className="text-xs px-1 py-0 font-mono">
                    {server.type}
                  </Badge>
                  {typeof server.toolCount === 'number' && server.toolCount > 0 && (
                    <Badge variant="info" className="text-xs px-1 py-0">
                      {server.toolCount} tool{server.toolCount !== 1 ? 's' : ''}
                    </Badge>
                  )}
                  {hasEnv && (
                    <Tooltip content="Variáveis de ambiente configuradas">
                      <span><Key className="h-2.5 w-2.5 text-warning" /></span>
                    </Tooltip>
                  )}
                  {hasHeaders && (
                    <Tooltip content="HTTP headers configurados">
                      <span><Globe className="h-2.5 w-2.5 text-info" /></span>
                    </Tooltip>
                  )}
                </>
              }
              action={
                <div className="flex items-center gap-2">
                  <Tooltip content="Atualizar status">
                    <IconButton
                      size="xs"
                      onClick={() => refreshStatus()}
                    >
                      <RefreshCw className={cn("h-3 w-3", server.status === "connecting" && "animate-spin")} />
                    </IconButton>
                  </Tooltip>

                  <Tooltip content="Remover servidor">
                    <IconButton
                      size="xs"
                      variant="destructive"
                      onClick={() => handleRemove(server.key)}
                      disabled={isRemoving}
                    >
                      {isRemoving ? <Spinner size={12} /> : <Trash2 className="h-3 w-3" />}
                    </IconButton>
                  </Tooltip>

                  <Toggle
                    checked={server.enabled}
                    onChange={() => toggleServer(server.key)}
                    disabled={isToggling}
                    color="primary"
                    label={server.enabled ? "Desativar" : "Ativar"}
                  />
                </div>
              }
            >
              <ServerExpandedContent
                server={server} serverTools={serverTools} toolsLoading={toolsLoading}
                isEditingEnv={isEditingEnv} editEnvPairs={editEnvPairs} setEditEnvPairs={setEditEnvPairs}
                saveEnv={saveEnv} setEditingEnv={setEditingEnv} startEditEnv={startEditEnv}
                isEditingHdr={isEditingHdr} editHeaderPairs={editHeaderPairs} setEditHeaderPairs={setEditHeaderPairs}
                saveHeaders={saveHeaders} setEditingHeaders={setEditingHeaders} startEditHeaders={startEditHeaders}
              />
            </ExpandableCard>
          );
        })}

        {!loading && servers.length === 0 && !showForm && (
          <EmptyState
            icon={Server}
            title="Nenhum servidor configurado"
            description="Adicione um servidor MCP para conectar tools externas."
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowForm(true)}
              >
                <Plus className="h-3.5 w-3.5 mr-1.5" />
                Adicionar servidor
              </Button>
            }
          />
        )}
      </div>

      {/* Nota informativa */}
      <p className="text-xs text-muted-foreground/50">
        Suporta servidores remote (HTTP/SSE) e stdio (subprocesso local com comando).
        Variáveis de ambiente são usadas para tokens e API keys.
        Headers HTTP são enviados em todas as requests ao servidor remote.
        Alterações sincronizam com a config e reiniciam o Shadow.
      </p>
    </SettingsPageLayout>
  );
}
