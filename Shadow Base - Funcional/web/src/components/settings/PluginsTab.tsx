"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { cn } from "@/lib/utils";
import { usePluginStore, type RegistryPluginEntry } from "@/store/pluginStore";
import {
  Puzzle,
  ExternalLink,
  Sidebar,
  Monitor,
  RefreshCw,
  Upload,
  Link2,
  Trash2,
  Download,
  ArrowUpCircle,
  Globe,
  Package,
  FolderOpen,
} from "lucide-react";
import type { PluginSettingField, InstalledPlugin, PluginRenderMode } from "@shadow/shared";
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ErrorBanner,
  ExpandableCard,
  FileDropZone,
  FormField,
  IconButton,
  Input,
  MetadataGrid,
  ProgressBar,
  RegistryAvailableCard,
  RegistryItemCard,
  SectionHeader,
  SegmentedControl,
  Select,
  SettingsPageLayout,
  Spinner,
  StatusDot,
  Toggle,
} from "@/design-system";

// ─── Wolf Server URL ────────────────────────────────────────────────

const GHOST_URL =
  process.env.NEXT_PUBLIC_GHOST_URL || "http://127.0.0.1:4080";

/** Plugin icon from manifest.icon (served via ghost-server static), fallback to <Puzzle>. */
function PluginIcon({ pluginId, icon, className }: Readonly<{ pluginId: string; icon?: string; className?: string }>) {
  const [failed, setFailed] = useState(false);

  if (!icon || failed) {
    return <Puzzle className={className} />;
  }

  const src = `${GHOST_URL}/plugins/${encodeURIComponent(pluginId)}/static/${icon}`;

  return (
    <img
      src={src}
      alt=""
      className={cn(className, "rounded-sm")}
      onError={() => setFailed(true)}
      draggable={false}
    />
  );
}

/**
 * PluginsTab — Settings tab for managing installed plugins + browsing registry.
 *
 * Two sub-tabs:
 * - "Instalados" — locally installed plugins with enable/disable/settings/update badge
 * - "Disponíveis" — remote registry (S3) with install/update actions
 *
 * Features:
 * - Search filter across both tabs
 * - Update availability badges in installed tab
 * - Download progress bar during install/update
 */
export function PluginsTab() {
  const plugins = usePluginStore((s) => s.plugins);
  const isDiscovering = usePluginStore((s) => s.isDiscovering);
  const isInstalling = usePluginStore((s) => s.isInstalling);
  const installError = usePluginStore((s) => s.installError);
  const installProgress = usePluginStore((s) => s.installProgress);
  const updatingPluginId = usePluginStore((s) => s.updatingPluginId);
  const registry = usePluginStore((s) => s.registry);
  const isFetchingRegistry = usePluginStore((s) => s.isFetchingRegistry);
  const discover = usePluginStore((s) => s.discover);
  const fetchRegistry = usePluginStore((s) => s.fetchRegistry);
  const enablePlugin = usePluginStore((s) => s.enablePlugin);
  const disablePlugin = usePluginStore((s) => s.disablePlugin);
  const openPlugin = usePluginStore((s) => s.openPlugin);
  const updatePluginSettings = usePluginStore((s) => s.updatePluginSettings);
  const switchMode = usePluginStore((s) => s.switchMode);
  const installPlugin = usePluginStore((s) => s.installPlugin);
  const removePlugin = usePluginStore((s) => s.removePlugin);

  const [activeTab, setActiveTab] = useState<"installed" | "available">("installed");
  const [expandedPlugins, setExpandedPlugins] = useState<Set<string>>(new Set());
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  // Discover on mount
  useEffect(() => {
    void discover();
  }, [discover]);

  // Fetch registry when switching to "available" tab (and on mount for update badges)
  useEffect(() => {
    void fetchRegistry();
  }, [fetchRegistry]);

  // Also refresh registry when switching to "available"
  useEffect(() => {
    if (activeTab === "available") {
      void fetchRegistry();
    }
  }, [activeTab, fetchRegistry]);

  const toggleExpand = useCallback((id: string) => {
    setExpandedPlugins((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleRemove = useCallback(async (id: string, name: string) => {
    const confirmed = window.confirm(`Desinstalar "${name}"? Essa ação não pode ser desfeita.`);
    if (!confirmed) return;
    await removePlugin(id);
  }, [removePlugin]);

  const handleInstallFromRegistry = useCallback(async (entry: RegistryPluginEntry) => {
    if (!entry.downloadUrl || isInstalling) return;
    const result = await installPlugin(entry.downloadUrl, entry.id);
    if (result) {
      // Refresh both lists
      await Promise.all([discover(), fetchRegistry()]);
    }
  }, [installPlugin, discover, fetchRegistry, isInstalling]);

  const pluginList = Object.values(plugins);

  // Build a map of registry update info keyed by plugin id
  const registryUpdateMap = useMemo(() => {
    const map: Record<string, RegistryPluginEntry> = {};
    for (const entry of registry) {
      if (entry.installed && entry.updateAvailable) {
        map[entry.id] = entry;
      }
    }
    return map;
  }, [registry]);

  const updatesAvailableCount = Object.keys(registryUpdateMap).length;

  // Filter plugins by search query
  const normalizedQuery = searchQuery.toLowerCase().trim();

  const filteredPluginList = useMemo(() => {
    if (!normalizedQuery) return pluginList;
    return pluginList.filter((p) =>
      p.manifest.name.toLowerCase().includes(normalizedQuery) ||
      p.manifest.description?.toLowerCase().includes(normalizedQuery) ||
      p.manifest.id.toLowerCase().includes(normalizedQuery) ||
      p.manifest.author?.toLowerCase().includes(normalizedQuery)
    );
  }, [pluginList, normalizedQuery]);

  const filteredRegistry = useMemo(() => {
    if (!normalizedQuery) return registry;
    return registry.filter((e) =>
      e.name.toLowerCase().includes(normalizedQuery) ||
      e.description?.toLowerCase().includes(normalizedQuery) ||
      e.id.toLowerCase().includes(normalizedQuery) ||
      e.author?.toLowerCase().includes(normalizedQuery)
    );
  }, [registry, normalizedQuery]);

  const notInstalledCount = registry.filter((r) => !r.installed).length;

  return (
    <SettingsPageLayout
      title="Plugins"
      subtitle="Gerencie plugins instalados e descubra novos"
      headerActions={
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowInstallModal(true)}
          >
            <Upload className="h-3 w-3 mr-1.5" />
            Instalar ZIP
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void discover();
              if (activeTab === "available") void fetchRegistry();
            }}
            disabled={isDiscovering || isFetchingRegistry}
          >
            <RefreshCw className={cn("h-3 w-3 mr-1.5", (isDiscovering || isFetchingRegistry) && "animate-spin")} />
            Recarregar
          </Button>
        </>
      }
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      onSearchClear={() => setSearchQuery("")}
      searchPlaceholder="Buscar plugins..."
      tabs={[
        {
          id: "installed",
          label: "Instalados",
          icon: <Package className="h-3 w-3" />,
          badge: (
            <>
              {pluginList.length > 0 && (
                <Badge variant="muted" className="text-xs px-1.5 py-0 border-0">
                  {pluginList.length}
                </Badge>
              )}
              {updatesAvailableCount > 0 && (
                <Badge variant="accent" className="text-xs px-1.5 py-0 border-0 font-medium">
                  {updatesAvailableCount} {updatesAvailableCount === 1 ? 'update' : 'updates'}
                </Badge>
              )}
            </>
          ),
        },
        {
          id: "available",
          label: "Disponíveis",
          icon: <Globe className="h-3 w-3" />,
          badge: notInstalledCount > 0 ? (
            <Badge variant="default" className="text-xs px-1.5 py-0 border-0">
              {notInstalledCount}
            </Badge>
          ) : undefined,
        },
      ]}
      activeTab={activeTab}
      onTabChange={(id) => setActiveTab(id as "installed" | "available")}
    >
      {/* Tab content */}
      {activeTab === "installed" ? (
        <InstalledPluginsList
          plugins={filteredPluginList}
          searchQuery={searchQuery}
          expandedPlugins={expandedPlugins}
          registryUpdateMap={registryUpdateMap}
          updatingPluginId={updatingPluginId}
          installProgress={installProgress}
          toggleExpand={toggleExpand}
          enablePlugin={enablePlugin}
          disablePlugin={disablePlugin}
          openPlugin={openPlugin}
          updatePluginSettings={updatePluginSettings}
          switchMode={switchMode}
          handleRemove={handleRemove}
          handleInstallFromRegistry={handleInstallFromRegistry}
        />
      ) : (
        /* Available plugins from registry */
        <RegistryList
          entries={filteredRegistry}
          isFetching={isFetchingRegistry}
          isInstalling={isInstalling}
          installError={installError}
          installProgress={installProgress}
          updatingPluginId={updatingPluginId}
          onInstall={handleInstallFromRegistry}
          onUpdate={handleInstallFromRegistry}
          searchQuery={searchQuery}
        />
      )}

      {/* Install Modal */}
      <InstallPluginModal
        open={showInstallModal}
        onClose={() => setShowInstallModal(false)}
        onInstall={installPlugin}
        isInstalling={isInstalling}
        installError={installError}
        installProgress={installProgress}
      />
    </SettingsPageLayout>
  );
}

/** Installed plugins list or empty state */
function InstalledPluginsList({
  plugins, searchQuery, expandedPlugins, registryUpdateMap, updatingPluginId,
  installProgress, toggleExpand, enablePlugin, disablePlugin, openPlugin,
  updatePluginSettings, switchMode, handleRemove, handleInstallFromRegistry,
}: Readonly<{
  plugins: InstalledPlugin[]; searchQuery: string; expandedPlugins: Set<string>;
  registryUpdateMap: Record<string, RegistryPluginEntry>; updatingPluginId: string | null;
  installProgress: number | null; toggleExpand: (id: string) => void;
  enablePlugin: (id: string) => Promise<void>; disablePlugin: (id: string) => Promise<void>;
  openPlugin: (id: string) => Promise<void>;
  updatePluginSettings: (id: string, values: Record<string, unknown>) => Promise<void>;
  switchMode: (id: string, mode: PluginRenderMode) => void;
  handleRemove: (id: string, name: string) => Promise<void>;
  handleInstallFromRegistry: (entry: RegistryPluginEntry) => Promise<void>;
}>) {
  if (plugins.length === 0) {
    return (
      <EmptyState
        icon={Puzzle}
        title={searchQuery ? "Nenhum plugin encontrado" : "Nenhum plugin instalado"}
        description={
          searchQuery
            ? `Nenhum resultado para "${searchQuery}"`
            : 'Instale via ZIP ou pela aba "Disponíveis"'
        }
      />
    );
  }
  return (
    <div className="space-y-2">
      {plugins.map((plugin) => (
        <PluginCard
          key={plugin.manifest.id}
          plugin={plugin}
          expanded={expandedPlugins.has(plugin.manifest.id)}
          registryEntry={registryUpdateMap[plugin.manifest.id]}
          isUpdating={updatingPluginId === plugin.manifest.id}
          installProgress={updatingPluginId === plugin.manifest.id ? installProgress : null}
          onToggleExpand={() => toggleExpand(plugin.manifest.id)}
          onEnable={() => enablePlugin(plugin.manifest.id)}
          onDisable={() => disablePlugin(plugin.manifest.id)}
          onOpen={() => openPlugin(plugin.manifest.id)}
          onUpdateSettings={(values) => updatePluginSettings(plugin.manifest.id, values)}
          onSwitchMode={(mode) => switchMode(plugin.manifest.id, mode)}
          onRemove={() => handleRemove(plugin.manifest.id, plugin.manifest.name)}
          onUpdate={() => {
            const entry = registryUpdateMap[plugin.manifest.id];
            if (entry) void handleInstallFromRegistry(entry);
          }}
        />
      ))}
    </div>
  );
}

// ── Download Progress Text ─────────────────────────────────────────

/** Format bytes to human-readable string (e.g. 12.3 MB) */
function formatBytes(bytes: number): string {
  if (bytes < 0) return "?";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Format download progress: "12.3 MB / 45.6 MB • 2.1 MB/s" */
function DownloadProgressText({
  downloaded,
  total,
  speed,
  percent,
  label,
}: Readonly<{
  downloaded: number;
  total: number;
  speed: number;
  percent: number;
  label: string;
}>) {
  const hasInfo = total > 0;
  const parts: string[] = [];

  if (hasInfo) {
    parts.push(`${formatBytes(downloaded)} / ${formatBytes(total)}`);
  }

  if (speed > 0) {
    parts.push(`${formatBytes(speed)}/s`);
  }

  if (parts.length > 0) {
    return <>{parts.join(" • ")}</>;
  }

  // Fallback: just percent
  return <>{percent < 100 ? `${label} ${percent}%` : "Instalando..."}</>;
}

/** Render progress bar + text for install/update */
function InstallProgressInfo({ progress, label }: Readonly<{ progress: number; label: string }>) {
  const installDownloadInfo = usePluginStore((s) => s.installDownloadInfo);

  return (
    <div className="px-3 pb-2">
      <ProgressBar progress={progress} animated={progress < 100} />
      <p className="text-xs text-muted-foreground mt-1">
        {progress >= 100 && "Instalando..."}
        {progress < 100 && installDownloadInfo && (
          <DownloadProgressText
            downloaded={installDownloadInfo.downloaded}
            total={installDownloadInfo.total}
            speed={installDownloadInfo.speed}
            percent={progress}
            label={label}
          />
        )}
        {progress < 100 && !installDownloadInfo && (
          `${label} ${progress}%`
        )}
      </p>
    </div>
  );
}

// ── Registry List ───────────────────────────────────────────────────

interface RegistryListProps {
  entries: RegistryPluginEntry[];
  isFetching: boolean;
  isInstalling: boolean;
  installError: string | null;
  installProgress: number | null;
  updatingPluginId: string | null;
  onInstall: (entry: RegistryPluginEntry) => void;
  onUpdate: (entry: RegistryPluginEntry) => void;
  searchQuery: string;
}

function RegistryList({
  entries,
  isFetching,
  isInstalling,
  installError,
  installProgress,
  updatingPluginId,
  onInstall,
  onUpdate,
  searchQuery,
}: Readonly<RegistryListProps>) {
  if (isFetching && entries.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 gap-3">
        <Spinner size={20} />
        <p className="text-xs text-muted-foreground">Carregando plugins...</p>
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <EmptyState
        icon={Globe}
        title={searchQuery ? "Nenhum plugin encontrado" : "Nenhum plugin disponível no momento"}
        description={
          searchQuery
            ? `Nenhum resultado para "${searchQuery}"`
            : "Plugins publicados aparecerão aqui"
        }
      />
    );
  }

  return (
    <div className="space-y-2">
      {installError && <ErrorBanner message={installError} />}
      {entries.map((entry) => (
        <RegistryCard
          key={entry.id}
          entry={entry}
          isInstalling={isInstalling}
          installProgress={updatingPluginId === entry.id || (!updatingPluginId && isInstalling) ? installProgress : null}
          isThisInstalling={updatingPluginId === entry.id || (!updatingPluginId && isInstalling)}
          onInstall={() => onInstall(entry)}
          onUpdate={() => onUpdate(entry)}
        />
      ))}
    </div>
  );
}

// ── Registry Card ───────────────────────────────────────────────────

interface RegistryCardProps {
  entry: RegistryPluginEntry;
  isInstalling: boolean;
  installProgress: number | null;
  isThisInstalling: boolean;
  onInstall: () => void;
  onUpdate: () => void;
}

/** Builds the action button for a registry card (Update / Installed / Install) */
function RegistryCardAction({ entry, isInstalling, isThisInstalling, onInstall, onUpdate }: Readonly<{
  entry: RegistryPluginEntry; isInstalling: boolean; isThisInstalling: boolean;
  onInstall: () => void; onUpdate: () => void;
}>) {
  if (entry.updateAvailable) {
    return (
      <Button size="sm" onClick={onUpdate} disabled={isInstalling}>
        {isThisInstalling ? <Spinner size={12} className="mr-1.5" /> : <ArrowUpCircle className="h-3 w-3 mr-1.5" />}
        Atualizar
      </Button>
    );
  }
  if (entry.installed) {
    return <span className="text-xs text-muted-foreground px-2.5 py-1.5">✔ Instalado</span>;
  }
  return (
    <Button variant="outline" size="sm" onClick={onInstall} disabled={isInstalling}>
      {isThisInstalling ? <Spinner size={12} className="mr-1.5" /> : <Download className="h-3 w-3 mr-1.5" />}
      Instalar
    </Button>
  );
}

function RegistryCard({ entry, isInstalling, installProgress, isThisInstalling, onInstall, onUpdate }: Readonly<RegistryCardProps>) {
  return (
    <RegistryAvailableCard
      icon={<Puzzle className="h-4 w-4 text-primary" />}
      title={entry.name}
      description={entry.description}
      version={entry.version}
      badges={
        <>
          {entry.installed && (
            <Badge variant="success" className="text-xs px-1.5 py-0 border-0">
              Instalado{entry.installedVersion ? ` v${entry.installedVersion}` : ""}
            </Badge>
          )}
        </>
      }
      metadata={
        <div className="flex items-center gap-3">
          {entry.author && (
            <span className="text-xs text-muted-foreground">por {entry.author}</span>
          )}
          {entry.size != null && entry.size > 0 && (
            <span className="text-xs text-muted-foreground">
              {typeof entry.size === "number" && entry.size > 1024
                ? `${(entry.size / 1024 / 1024).toFixed(1)} MB`
                : entry.size}
            </span>
          )}
          {entry.updatedAt && (
            <span className="text-xs text-muted-foreground">
              {formatDate(entry.updatedAt)}
            </span>
          )}
        </div>
      }
      action={<RegistryCardAction entry={entry} isInstalling={isInstalling} isThisInstalling={isThisInstalling} onInstall={onInstall} onUpdate={onUpdate} />}
      progress={
        isThisInstalling && installProgress != null ? (
          <InstallProgressInfo progress={installProgress} label="Baixando..." />
        ) : undefined
      }
      details={
        entry.changelog && entry.updateAvailable ? (
          <div className="text-xs text-muted-foreground bg-muted/50 rounded-md px-2.5 py-1.5">
            <span className="font-medium text-foreground">Novidades:</span> {entry.changelog}
          </div>
        ) : undefined
      }
      expandable={!!(entry.changelog && entry.updateAvailable)}
    />
  );
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
  } catch {
    return iso;
  }
}

// ── Plugin Card ──────────────────────────────────────────────────────

interface PluginCardProps {
  plugin: InstalledPlugin;
  expanded: boolean;
  registryEntry?: RegistryPluginEntry;
  isUpdating: boolean;
  installProgress: number | null;
  onToggleExpand: () => void;
  onEnable: () => void;
  onDisable: () => void;
  onOpen: () => void;
  onUpdateSettings: (values: Record<string, unknown>) => void;
  onSwitchMode: (mode: 'sidebar' | 'window') => void;
  onRemove: () => void;
  onUpdate: () => void;
}

/** Expanded content for PluginCard — extracted to reduce PluginCard complexity */
function PluginCardExpandedContent({ manifest, enabled, currentRenderMode, mcpError, hasUpdate, registryEntry, plugin, onSwitchMode, onUpdateSettings, onRemove }: Readonly<{
  manifest: InstalledPlugin['manifest']; enabled: boolean; currentRenderMode: string;
  mcpError?: string; hasUpdate: boolean; registryEntry?: RegistryPluginEntry;
  plugin: InstalledPlugin; onSwitchMode: (mode: 'sidebar' | 'window') => void;
  onUpdateSettings: (values: Record<string, unknown>) => void; onRemove: () => void;
}>) {
  return (
    <>
      {hasUpdate && registryEntry?.changelog && (
        <div className="text-xs text-muted-foreground bg-primary/5 border border-primary/10 rounded-md px-2.5 py-1.5">
          <span className="font-medium text-primary">Novidades v{registryEntry.version}:</span>{" "}
          {registryEntry.changelog}
        </div>
      )}
      <MetadataGrid
        items={[
          manifest.author ? ["Autor", manifest.author] : null,
          ["Modo", <span key="mode" className="capitalize">{currentRenderMode}</span>],
          manifest.mcp ? ["MCP", `${manifest.mcp.transport} — ${manifest.mcp.entry}`] : null,
          manifest.permissions && manifest.permissions.length > 0
            ? ["Permissões", manifest.permissions.join(', ')]
            : null,
        ]}
      />
      {mcpError && <ErrorBanner message={mcpError} />}
      {manifest.allowModeSwitch && enabled && (
        <FormField label="Modo de exibição">
          <SegmentedControl
            size="sm"
            value={currentRenderMode}
            onChange={(val) => onSwitchMode(val as 'sidebar' | 'window')}
            options={[
              { value: 'sidebar', label: 'Sidebar', icon: <Sidebar className="h-3 w-3" /> },
              { value: 'window', label: 'Janela', icon: <Monitor className="h-3 w-3" /> },
            ]}
          />
        </FormField>
      )}
      {manifest.settings && manifest.settings.length > 0 && enabled && (
        <PluginSettingsForm fields={manifest.settings} values={plugin.settingsValues ?? {}} onSave={onUpdateSettings} />
      )}
      <div className="pt-2 border-t border-border">
        <Button variant="ghost" size="sm" onClick={onRemove} className="text-destructive hover:text-destructive hover:bg-destructive/10">
          <Trash2 className="h-3 w-3 mr-1.5" />
          Desinstalar
        </Button>
      </div>
    </>
  );
}

/** Build MCP badge from status */
function buildMcpBadge(mcpStatus: string | undefined): React.JSX.Element | null {
  if (!mcpStatus || mcpStatus === 'stopped' || mcpStatus === 'banned') return null;

  let badgeVariant: string;
  let dotColor: string;
  let label: string;

  if (mcpStatus === 'running') {
    badgeVariant = 'success';
    dotColor = 'success';
    label = 'on';
  } else if (mcpStatus === 'starting') {
    badgeVariant = 'warning';
    dotColor = 'warning';
    label = '...';
  } else {
    badgeVariant = 'destructive';
    dotColor = 'error';
    label = 'erro';
  }

  return (
    <Badge variant={badgeVariant as any} className="text-xs px-1.5 py-0 border-0 gap-1">
      <StatusDot color={dotColor as any} size="xs" pulse={mcpStatus === 'starting'} />
      MCP {label}
    </Badge>
  );
}

/** Build all header badges for an installed plugin */
function PluginCardBadges({ manifest, mcpStatus, hasUpdate, isUpdating, registryEntry }: Readonly<{
  manifest: InstalledPlugin['manifest']; mcpStatus?: string; hasUpdate: boolean;
  isUpdating: boolean; registryEntry?: RegistryPluginEntry;
}>) {
  return (
    <>
      <Badge variant="muted" className="text-xs px-1.5 py-0 border-0">
        v{manifest.version}
      </Badge>
      {buildMcpBadge(mcpStatus)}
      {mcpStatus === 'banned' && (
        <Badge variant="destructive" className="text-xs px-1.5 py-0 border-0">
          Desabilitado remotamente
        </Badge>
      )}
      {hasUpdate && !isUpdating && (
        <Badge variant="accent" className="text-xs px-1.5 py-0 border-0 font-medium">
          v{registryEntry!.version} disponível
        </Badge>
      )}
    </>
  );
}

/** Resolve the update action button for a plugin card */
function resolveUpdateAction(hasUpdate: boolean, enabled: boolean, isUpdating: boolean, registryEntry: RegistryPluginEntry | undefined, onUpdate: () => void): React.JSX.Element | undefined {
  if (!hasUpdate || !enabled) return undefined;
  return (
    <Button
      size="sm"
      onClick={onUpdate}
      disabled={isUpdating}
      title={`Atualizar para v${registryEntry!.version}`}
    >
      {isUpdating ? (
        <Spinner size={12} className="mr-1" />
      ) : (
        <ArrowUpCircle className="h-3 w-3 mr-1" />
      )}
      Atualizar
    </Button>
  );
}

/** Resolve the extra actions for a plugin card */
function resolveExtraActions(enabled: boolean, renderMode: string | undefined, onOpen: () => void): React.JSX.Element | undefined {
  if (!enabled || renderMode === 'headless') return undefined;
  return (
    <IconButton variant="ghost" size="sm" onClick={onOpen} title="Abrir plugin">
      <ExternalLink className="h-3.5 w-3.5" />
    </IconButton>
  );
}

function PluginCard({
  plugin,
  expanded,
  registryEntry,
  isUpdating,
  installProgress,
  onToggleExpand,
  onEnable,
  onDisable,
  onOpen,
  onUpdateSettings,
  onSwitchMode,
  onRemove,
  onUpdate,
}: Readonly<PluginCardProps>) {
  const { manifest, enabled, mcpStatus, mcpError, currentRenderMode } = plugin;
  const hasUpdate = !!registryEntry?.updateAvailable;
  let toggleHandler: () => void;
  if (mcpStatus === 'banned') toggleHandler = () => {};
  else if (enabled) toggleHandler = onDisable;
  else toggleHandler = onEnable;

  return (
    <RegistryItemCard
      icon={<PluginIcon pluginId={manifest.id} icon={manifest.icon} className="h-4 w-4 text-primary" />}
      title={manifest.name}
      description={manifest.description}
      badges={
        <PluginCardBadges manifest={manifest} mcpStatus={mcpStatus} hasUpdate={hasUpdate} isUpdating={isUpdating} registryEntry={registryEntry} />
      }
      enabled={enabled}
      onToggle={toggleHandler}
      toggleDisabled={mcpStatus === 'banned'}
      expanded={expanded}
      onToggleExpand={onToggleExpand}
      hasUpdate={hasUpdate}
      updateAction={resolveUpdateAction(hasUpdate, enabled, isUpdating, registryEntry, onUpdate)}
      extraActions={resolveExtraActions(enabled, manifest.renderMode, onOpen)}
      progress={
        isUpdating && installProgress != null ? (
          <InstallProgressInfo progress={installProgress} label="Baixando..." />
        ) : undefined
      }
    >
      <PluginCardExpandedContent
        manifest={manifest}
        enabled={enabled}
        currentRenderMode={currentRenderMode}
        mcpError={mcpError}
        hasUpdate={hasUpdate}
        registryEntry={registryEntry}
        plugin={plugin}
        onSwitchMode={onSwitchMode}
        onUpdateSettings={onUpdateSettings}
        onRemove={onRemove}
      />
    </RegistryItemCard>
  );
}

// ── Install Plugin Modal ─────────────────────────────────────────────

interface InstallPluginModalProps {
  open: boolean;
  onClose: () => void;
  onInstall: (source: File | string) => Promise<import("@shadow/shared").PluginManifest | null>;
  isInstalling: boolean;
  installError: string | null;
  installProgress: number | null;
}

function InstallPluginModal({ open, onClose, onInstall, isInstalling, installError, installProgress }: Readonly<InstallPluginModalProps>) {
  const [tab, setTab] = useState<"file" | "url">("file");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const canSubmit = tab === "file" ? !!file : url.trim().length > 0;

  const handleSubmit = async () => {
    if (!canSubmit || isInstalling) return;
    const source = tab === "file" ? file! : url.trim();
    const result = await onInstall(source);
    if (result) {
      onClose();
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Instalar plugin" size="md">
      {/* Tab selector */}
      <div className="flex border-b border-border -mx-4 -mt-4 mb-4">
        <Button
          variant="ghost"
          onClick={() => setTab("file")}
          className={cn(
            "flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-none",
            tab === "file"
              ? "text-foreground border-b-2 border-primary"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Upload className="h-3 w-3" />
          Arquivo ZIP
        </Button>
        <Button
          variant="ghost"
          onClick={() => setTab("url")}
          className={cn(
            "flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-none",
            tab === "url"
              ? "text-foreground border-b-2 border-primary"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Link2 className="h-3 w-3" />
          URL
        </Button>
      </div>

      {/* Content */}
      {tab === "file" ? (
        <FormField label="Carregar arquivo ZIP">
          <FileDropZone
            accept=".zip"
            file={file}
            onFile={setFile}
            placeholder="Arraste um .zip ou clique para selecionar"
            filePreview={(f) => (
              <div className="flex flex-col items-center gap-1">
                <Puzzle className="h-5 w-5 text-success" />
                <span className="text-xs text-foreground font-medium">{f.name}</span>
                <span className="text-xs text-muted-foreground">
                  {(f.size / 1024).toFixed(1)} KB
                </span>
              </div>
            )}
          />
        </FormField>
      ) : (
        <FormField label="URL do plugin">
          <Input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/meu-plugin.zip"
            className="h-8 text-xs"
            onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
          />
        </FormField>
      )}

      {/* Progress bar in modal */}
      {isInstalling && installProgress != null && (
        <div className="mt-3">
          <ProgressBar progress={installProgress} animated={installProgress < 100} />
          <p className="text-xs text-muted-foreground mt-1 text-center">
            <InstallProgressTextInline progress={installProgress} label="Enviando..." />
          </p>
        </div>
      )}

      {/* Error */}
      {installError && (
        <ErrorBanner message={installError} className="mt-3" />
      )}

      {/* Footer */}
      <div className="flex items-center justify-end gap-2 pt-4 mt-4 border-t border-border -mx-4 px-4">
        <Button variant="ghost" size="sm" onClick={onClose}>
          Cancelar
        </Button>
        <Button
          size="sm"
          onClick={handleSubmit}
          disabled={!canSubmit || isInstalling}
        >
          {isInstalling && <Spinner size={12} className="mr-1.5" />}
          Instalar
        </Button>
      </div>
    </Dialog>
  );
}

/** Inline progress text (no wrapper) for modal */
function InstallProgressTextInline({ progress, label }: Readonly<{ progress: number; label: string }>) {
  const installDownloadInfo = usePluginStore((s) => s.installDownloadInfo);

  if (progress >= 100) return <>Instalando...</>;
  if (installDownloadInfo) {
    return (
      <DownloadProgressText
        downloaded={installDownloadInfo.downloaded}
        total={installDownloadInfo.total}
        speed={installDownloadInfo.speed}
        percent={progress}
        label={label}
      />
    );
  }
  return <>{label} {progress}%</>;
}

// ── Settings Form (auto-generated from manifest.settings) ────────────

interface PluginSettingsFormProps {
  fields: PluginSettingField[];
  values: Record<string, unknown>;
  onSave: (values: Record<string, unknown>) => void;
}

/** Renders a single settings field input based on its type */
function SettingsFieldInput({ field, value, onChange, onSelectDirectory }: Readonly<{
  field: PluginSettingField; value: unknown; onChange: (key: string, value: unknown) => void;
  onSelectDirectory: (key: string) => void;
}>) {
  const fieldRenderers: Record<string, () => React.ReactNode> = {
    boolean: () => <Toggle checked={!!value} onChange={(checked) => onChange(field.key, checked)} />,
    string: () => <Input type="text" value={(value as string) ?? ''} onChange={(e) => onChange(field.key, e.target.value)} placeholder={field.description} className="h-8 text-xs" />,
    password: () => <Input type="password" value={(value as string) ?? ''} onChange={(e) => onChange(field.key, e.target.value)} placeholder="••••••••" className="h-8 text-xs" autoComplete="off" />,
    number: () => <Input type="number" value={(value as number) ?? 0} onChange={(e) => onChange(field.key, Number.parseFloat(e.target.value))} className="h-8 text-xs" />,
    select: () => (
      <Select selectSize="sm" value={(value as string) ?? ''} onChange={(e) => onChange(field.key, e.target.value)} className="w-full">
        {field.options?.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
      </Select>
    ),
    directory: () => (
      <div className="flex gap-1.5">
        <Input type="text" value={(value as string) ?? ''} onChange={(e) => onChange(field.key, e.target.value)} placeholder="/caminho/do/diretório" className="h-8 text-xs flex-1" />
        <IconButton variant="ghost" size="lg" onClick={() => onSelectDirectory(field.key)} title="Selecionar diretório" className="border border-border">
          <FolderOpen className="h-3.5 w-3.5" />
        </IconButton>
      </div>
    ),
  };

  const renderer = fieldRenderers[field.type];
  return renderer ? <>{renderer()}</> : null;
}

function PluginSettingsForm({ fields, values, onSave }: Readonly<PluginSettingsFormProps>) {
  const [localValues, setLocalValues] = useState<Record<string, unknown>>(values);
  const [isDirty, setIsDirty] = useState(false);

  useEffect(() => {
    setLocalValues(values);
    setIsDirty(false);
  }, [values]);

  const handleChange = (key: string, value: unknown) => {
    setLocalValues((prev) => ({ ...prev, [key]: value }));
    setIsDirty(true);
  };

  const handleSave = () => {
    onSave(localValues);
    setIsDirty(false);
  };

  const handleSelectDirectory = async (key: string) => {
    const api = (window as any).electronAPI;
    if (api?.selectDirectory) {
      const dir = await api.selectDirectory();
      if (dir) handleChange(key, dir);
    }
  };

  return (
    <div className="space-y-3">
      <SectionHeader size="sm">Configurações</SectionHeader>

      {fields.map((field) => (
        <FormField key={field.key} label={field.label} description={field.description}>
          <SettingsFieldInput field={field} value={localValues[field.key]} onChange={handleChange} onSelectDirectory={handleSelectDirectory} />
        </FormField>
      ))}

      {/* Save button */}
      {isDirty && (
        <Button size="sm" onClick={handleSave}>
          Salvar configurações
        </Button>
      )}
    </div>
  );
}
