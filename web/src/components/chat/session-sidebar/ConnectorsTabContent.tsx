"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { openSettings } from "@/lib/settings-events";
import { useConnectorsStore } from "@/store/connectorsStore";
import { useMCPStore } from "@/store/mcpStore";
import type {
  ConnectorCategory,
  ConnectorStatus,
  ConnectorWithState,
} from "@/types/connectors";
import type { MCPToolInfo } from "@shadow/shared";
import {
  Blocks,
  ExternalLink,
  Plug2,
  RotateCw,
  Settings,
  WifiOff,
  XCircle,
  ChevronDown,
  Search,
  Power,
  PowerOff,
  Globe,
  Terminal,
} from "lucide-react";
import {
  Button,
  Collapsible,
  EmptyState,
  SearchInput,
  SidebarFooter,
  Spinner,
  StatusDot,
} from "@/design-system";

// ─── Status visual config ─────────────────────────────────────────

interface StatusConfig {
  readonly label: string;
  readonly dotColor: "success" | "idle" | "warning" | "error";
}

const SERVICE_STATUS_MAP: Readonly<Record<ConnectorStatus, StatusConfig>> = {
  connected: { label: "Conectado", dotColor: "success" },
  disconnected: { label: "Desconectado", dotColor: "idle" },
  connecting: { label: "Conectando...", dotColor: "warning" },
  error: { label: "Erro na conexão", dotColor: "error" },
  auth_required: { label: "Autenticação necessária", dotColor: "warning" },
};

const TOOL_STATUS_MAP: Readonly<Record<ConnectorStatus, StatusConfig>> = {
  connected: { label: "Ativo", dotColor: "success" },
  disconnected: { label: "Desativado", dotColor: "idle" },
  connecting: { label: "Ativando...", dotColor: "warning" },
  error: { label: "Erro", dotColor: "error" },
  auth_required: { label: "Autenticação necessária", dotColor: "warning" },
};

const CUSTOM_STATUS_MAP = TOOL_STATUS_MAP;

function getStatusConfig(
  category: ConnectorCategory,
  status: ConnectorStatus,
): StatusConfig {
  if (category === "service") return SERVICE_STATUS_MAP[status];
  if (category === "custom") return CUSTOM_STATUS_MAP[status];
  return TOOL_STATUS_MAP[status];
}

// ─── Humanize MCP tool name ──────────────────────────────────────

function humanizeToolName(raw: string): string {
  const stripped = raw.includes("__") ? raw.split("__").pop()! : raw;
  return stripped
    .replaceAll(/([a-z])([A-Z])/g, "$1 $2")
    .replaceAll(/[_-]+/g, " ")
    .replaceAll(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

// ─── Tools List ──────────────────────────────────────────────────

function ToolsList({
  tools,
  loading,
}: Readonly<{ tools: MCPToolInfo[]; loading: boolean }>) {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    if (!search.trim()) return tools;
    const q = search.toLowerCase();
    return tools.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        humanizeToolName(t.name).toLowerCase().includes(q) ||
        t.description?.toLowerCase().includes(q),
    );
  }, [tools, search]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-2 text-xs text-muted-foreground gap-1.5">
        <Spinner size={12} />
        Carregando ferramentas...
      </div>
    );
  }

  if (tools.length === 0) {
    return (
      <p className="text-xs text-muted-foreground/60 py-1 text-center">
        Nenhuma ferramenta reportada.
      </p>
    );
  }

  return (
    <div className="space-y-1">
      {tools.length > 5 && (
        <SearchInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onClear={() => setSearch("")}
          placeholder="Buscar ferramenta..."
          compact
          ghost
        />
      )}
      <div className="max-h-[140px] overflow-y-auto sidebar-scroll">
        {filtered.map((tool) => (
          <div
            key={tool.name}
            className="flex flex-col px-1.5 py-0.5 rounded hover:bg-muted/40 transition-colors duration-fast"
            title={tool.description || tool.name}
          >
            <span className="text-xs font-medium text-foreground truncate">
              {humanizeToolName(tool.name)}
            </span>
            {tool.description && (
              <span className="text-xs text-muted-foreground/60 truncate">
                {tool.description}
              </span>
            )}
          </div>
        ))}
        {search && filtered.length === 0 && (
          <p className="text-xs text-muted-foreground/60 text-center py-1">
            Nenhum resultado para &ldquo;{search}&rdquo;
          </p>
        )}
      </div>
    </div>
  );
}

// ─── Action Buttons ──────────────────────────────────────────────

function CardActionButtons({
  connector,
  loading,
  onConnect,
  onDisconnect,
}: Readonly<{
  connector: ConnectorWithState;
  loading: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
}>) {
  const { status, category } = connector;
  const isService = category === "service";
  const isConnected = status === "connected";
  const isConnecting = status === "connecting";

  if (isConnected) {
    return (
      <Button
        type="button"
        variant="ghost"
        data-testid={`connector-disconnect-${connector.id}`}
        onClick={onDisconnect}
        disabled={loading}
        className="flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium h-auto text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors w-full"
      >
        {isService ? (
          <>
            <WifiOff className="h-3 w-3" /> Desconectar
          </>
        ) : (
          <>
            <PowerOff className="h-3 w-3" /> Desativar
          </>
        )}
      </Button>
    );
  }

  if (status === "error") {
    return (
      <Button
        type="button"
        variant="ghost"
        data-testid={`connector-reconnect-${connector.id}`}
        onClick={onConnect}
        disabled={loading}
        className="flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium h-auto text-destructive hover:bg-destructive/10 w-full"
      >
        {loading ? (
          <Spinner size={12} />
        ) : (
          <RotateCw className="h-3 w-3" />
        )}
        {isService ? "Reconectar" : "Reativar"}
      </Button>
    );
  }

  if (isConnecting) {
    return (
      <div className="flex items-center justify-center gap-1.5 px-2.5 py-1 text-xs text-muted-foreground w-full">
        <Spinner size={12} />
        {isService ? "Conectando..." : "Ativando..."}
      </div>
    );
  }

  return (
    <Button
      type="button"
      variant="ghost"
      data-testid={`connector-connect-${connector.id}`}
      onClick={onConnect}
      disabled={loading}
      className="flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium h-auto text-primary hover:bg-primary/10 w-full"
    >
      {loading && <Spinner size={12} />}
      {!loading && isService && <Plug2 className="h-3 w-3" />}
      {!loading && !isService && <Power className="h-3 w-3" />}
      {isService ? "Conectar" : "Ativar"}
    </Button>
  );
}

// ─── Connector Card ──────────────────────────────────────────────

interface ConnectorCardProps {
  readonly connector: ConnectorWithState;
  readonly expanded: boolean;
  readonly loading: boolean;
  readonly tools: MCPToolInfo[];
  readonly toolsLoading: boolean;
  readonly onToggleExpand: () => void;
  readonly onConnect: () => void;
  readonly onDisconnect: () => void;
  readonly onOpenAuth: () => void;
}

function ConnectorCard({
  connector,
  expanded,
  loading,
  tools,
  toolsLoading,
  onToggleExpand,
  onConnect,
  onDisconnect,
  onOpenAuth,
}: Readonly<ConnectorCardProps>) {
  const {
    status,
    name,
    description,
    iconSvg,
    toolCount,
    errorMessage,
    authUrl,
    category,
    isCustom,
  } = connector;
  const isService = category === "service";
  const statusConfig = getStatusConfig(category, status);
  const isConnected = status === "connected";
  const isDisconnected = status === "disconnected";
  const isConnecting = status === "connecting";

  // Status line: label + tool count when connected
  const statusLine = (() => {
    const parts = [statusConfig.label];
    if (isConnected && toolCount != null) {
      parts.push(`· ${toolCount} ferramenta${toolCount === 1 ? "" : "s"}`);
    }
    return parts.join(" ");
  })();

  return (
    <div
      data-testid={`connector-card-${connector.id}`}
      className={cn(
        "rounded-lg border transition-colors duration-fast",
        isCustom ? "border-dashed" : "border-solid",
        (() => {
          if (isConnected) return "border-success/25 bg-success/[0.03]";
          if (status === "error") return "border-destructive/25 bg-destructive/[0.02]";
          return "border-border/40";
        })(),
      )}
    >
      {/* Header row — compacto, estilo SidebarItem */}
      <button // ds-guardrail-ignore
        type="button"
        onClick={onToggleExpand}
        className={cn(
          "w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left",
          "transition-colors duration-fast",
          "hover:bg-muted/50",
          expanded && "bg-muted/20",
        )}
      >
        {/* Icon */}
        <div
          className={cn(
            "h-7 w-7 shrink-0 rounded-md flex items-center justify-center overflow-hidden",
            "bg-muted/80",
            isConnected && "ring-1 ring-success/30",
            status === "error" && "ring-1 ring-destructive/30",
            !isService &&
              "text-muted-foreground [&_svg]:stroke-current [&_svg]:h-3.5 [&_svg]:w-3.5",
            isService && "[&_svg]:h-4 [&_svg]:w-4",
          )}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: SVG from internal catalog, controlled
          dangerouslySetInnerHTML={{ __html: iconSvg }}
        />

        {/* Text */}
        <div className="flex-1 min-w-0">
          <span className="text-sm font-medium text-foreground truncate block leading-tight">
            {name}
          </span>
          <div className="flex items-center gap-1 mt-px">
            {(isService || !isDisconnected) && (
              <span data-testid={`connector-dot-${connector.id}`}>
                <StatusDot
                  color={statusConfig.dotColor}
                  size="xs"
                  pulse={isConnecting}
                />
              </span>
            )}
            <span className="text-xs text-muted-foreground/60 truncate leading-tight">
              {statusLine}
            </span>
          </div>
        </div>

        {/* Chevron */}
        <ChevronDown
          className={cn(
            "h-3 w-3 text-muted-foreground/40 shrink-0 transition-transform duration-fast",
            !expanded && "-rotate-90",
          )}
        />
      </button>

      {/* Expanded details */}
      {expanded && (
        <div className="px-2 pb-2 pt-1 space-y-2 ml-9">
          {/* Description */}
          <p className="text-xs text-muted-foreground/70 leading-relaxed">
            {description}
          </p>

          {/* Technical info */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground/40">
            {connector.serverType && (
              <span className="flex items-center gap-0.5">
                {connector.serverType === "remote" ? (
                  <Globe className="h-2.5 w-2.5" />
                ) : (
                  <Terminal className="h-2.5 w-2.5" />
                )}
                MCP {connector.serverType === "remote" ? "Remoto" : "Local"}
              </span>
            )}
            {connector.auth.type !== "none" && (
              <span className="uppercase tracking-wide">
                {connector.auth.type}
              </span>
            )}
            {connector.serverVersion && (
              <span>v{connector.serverVersion}</span>
            )}
            {connector.serverUrl && (
              <span className="truncate max-w-full" title={connector.serverUrl}>
                {connector.serverUrl}
              </span>
            )}
            {connector.serverCommand && (
              <span
                className="font-mono truncate max-w-full"
                title={connector.serverCommand}
              >
                {connector.serverCommand}
              </span>
            )}
          </div>

          {/* Tools list — only when connected */}
          {isConnected && (
            <ToolsList tools={tools} loading={toolsLoading} />
          )}

          {/* Error message */}
          {status === "error" && errorMessage && (
            <div className="flex items-start gap-1.5 px-2 py-1 rounded-md bg-destructive/5 border border-destructive/15">
              <XCircle className="h-3 w-3 text-destructive shrink-0 mt-0.5" />
              <p className="text-xs text-destructive/80">{errorMessage}</p>
            </div>
          )}

          {/* Auth URL */}
          {status === "auth_required" && authUrl && (
            <Button
              variant="ghost"
              onClick={onOpenAuth}
              className="flex items-center gap-1.5 w-full px-2 py-1 rounded-md text-left h-auto bg-warning/5 border border-warning/15 hover:bg-warning/10"
            >
              <ExternalLink className="h-3 w-3 text-warning shrink-0" />
              <span className="text-xs text-warning font-medium">
                Abrir autenticação no navegador
              </span>
            </Button>
          )}

          {/* Action buttons */}
          <CardActionButtons
            connector={connector}
            loading={loading}
            onConnect={onConnect}
            onDisconnect={onDisconnect}
          />
        </div>
      )}
    </div>
  );
}

// ─── Custom Empty State ──────────────────────────────────────────

function CustomEmptyState() {
  return (
    <div className="flex flex-col items-center gap-1.5 py-3 px-2 text-center rounded-lg border border-dashed border-border/30">
      <Blocks className="h-4 w-4 text-muted-foreground/30" />
      <p className="text-xs text-muted-foreground/50 leading-relaxed">
        Seus servidores MCP adicionados manualmente aparecerão aqui.
      </p>
      <Button
        type="button"
        variant="ghost"
        data-testid="custom-empty-cta"
        onClick={() => openSettings("connectors")}
        className="flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium h-auto text-primary hover:bg-primary/10"
      >
        <Settings className="h-3 w-3" />
        Gerenciar conectores
      </Button>
    </div>
  );
}

// ─── Tab Content ─────────────────────────────────────────────────

export function ConnectorsTabContent() {
  const connectors = useConnectorsStore((s) => s.connectors);
  const customConnectors = useConnectorsStore((s) => s.customConnectors);
  const connect = useConnectorsStore((s) => s.connect);
  const disconnect = useConnectorsStore((s) => s.disconnect);
  const refresh = useConnectorsStore((s) => s._refresh);
  const getServerTools = useMCPStore((s) => s.getServerTools);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);

  // Tools cache per mcpServerKey
  const [toolsCache, setToolsCache] = useState<Record<string, MCPToolInfo[]>>(
    {},
  );
  const [toolsLoadingKey, setToolsLoadingKey] = useState<string | null>(null);

  // Separate by category
  const services = useMemo(
    () => connectors.filter((c) => c.category === "service"),
    [connectors],
  );
  const toolConnectors = useMemo(
    () => connectors.filter((c) => c.category === "tool"),
    [connectors],
  );

  const activeServices = useMemo(
    () => services.filter((c) => c.status === "connected").length,
    [services],
  );
  const activeTools = useMemo(
    () => toolConnectors.filter((c) => c.status === "connected").length,
    [toolConnectors],
  );
  const activeCustom = useMemo(
    () => customConnectors.filter((c) => c.status === "connected").length,
    [customConnectors],
  );

  const allConnectors = useMemo(
    () => [...connectors, ...customConnectors],
    [connectors, customConnectors],
  );

  // Fetch tools when expanding a connected card
  const fetchToolsIfNeeded = useCallback(
    async (connector: ConnectorWithState) => {
      const { mcpServerKey, status } = connector;
      if (status !== "connected") return;
      if (toolsCache[mcpServerKey]) return;

      setToolsLoadingKey(mcpServerKey);
      try {
        const tools = await getServerTools(mcpServerKey);
        setToolsCache((prev) => ({ ...prev, [mcpServerKey]: tools }));
      } catch {
        setToolsCache((prev) => ({ ...prev, [mcpServerKey]: [] }));
      } finally {
        setToolsLoadingKey(null);
      }
    },
    [getServerTools, toolsCache],
  );

  const handleToggleExpand = useCallback(
    (connector: ConnectorWithState) => {
      const isExpanding = expandedId !== connector.id;
      setExpandedId((prev) => (prev === connector.id ? null : connector.id));
      if (isExpanding) {
        void fetchToolsIfNeeded(connector);
      }
    },
    [expandedId, fetchToolsIfNeeded],
  );

  const handleConnect = useCallback(
    async (id: string) => {
      setLoadingId(id);
      try {
        await connect(id);
        setToolsCache((prev) => {
          const next = { ...prev };
          const connector = allConnectors.find((c) => c.id === id);
          if (connector) delete next[connector.mcpServerKey];
          return next;
        });
      } finally {
        setLoadingId(null);
      }
    },
    [connect, allConnectors],
  );

  const handleDisconnect = useCallback(
    async (id: string) => {
      setLoadingId(id);
      try {
        await disconnect(id);
      } finally {
        setLoadingId(null);
      }
    },
    [disconnect],
  );

  const handleOpenAuth = useCallback((authUrl: string) => {
    globalThis.open(authUrl, "_blank", "noopener,noreferrer");
  }, []);

  if (allConnectors.length === 0) {
    return (
      <EmptyState
        icon={Plug2}
        title="Nenhum conector disponível."
        className="py-8"
      />
    );
  }

  const totalActive = allConnectors.filter(
    (c) => c.status === "connected",
  ).length;

  const renderCards = (items: ConnectorWithState[]) =>
    items.map((c) => (
      <ConnectorCard
        key={c.id}
        connector={c}
        expanded={expandedId === c.id}
        loading={loadingId === c.id}
        tools={toolsCache[c.mcpServerKey] ?? []}
        toolsLoading={toolsLoadingKey === c.mcpServerKey}
        onToggleExpand={() => handleToggleExpand(c)}
        onConnect={() => handleConnect(c.id)}
        onDisconnect={() => handleDisconnect(c.id)}
        onOpenAuth={() => c.authUrl && handleOpenAuth(c.authUrl)}
      />
    ));

  return (
    <div className="flex flex-col h-full">
      {/* Connector list by collapsible section */}
      <div className="flex-1 overflow-y-auto px-2 pb-2 pt-1 space-y-1 sidebar-scroll">
        {/* Description */}
        <p className="text-xs text-muted-foreground/60 px-1 pb-1">
          Conecte serviços externos e ative ferramentas para expandir as
          capacidades do agent.
        </p>
        {services.length > 0 && (
          <Collapsible
            title="Serviços"
            count={services.length}
            activeCount={activeServices}
            testId="section-serviços"
            className="px-0"
          >
            {renderCards(services)}
          </Collapsible>
        )}
        {toolConnectors.length > 0 && (
          <Collapsible
            title="Ferramentas"
            count={toolConnectors.length}
            activeCount={activeTools}
            testId="section-ferramentas"
            className="px-0"
          >
            {renderCards(toolConnectors)}
          </Collapsible>
        )}

        <Collapsible
          title="Personalizados"
          count={customConnectors.length}
          activeCount={activeCustom}
          defaultOpen={customConnectors.length > 0}
          testId="section-personalizados"
          className="px-0"
        >
          {customConnectors.length > 0 ? (
            renderCards(customConnectors)
          ) : (
            <CustomEmptyState />
          )}
        </Collapsible>
      </div>

      {/* Footer */}
      <SidebarFooter>
        {allConnectors.length} conector{allConnectors.length === 1 ? "" : "es"}{" "}
        {totalActive > 0 && (
          <span className="text-success">
            · {totalActive} ativo{totalActive === 1 ? "" : "s"}
          </span>
        )}
      </SidebarFooter>
    </div>
  );
}
