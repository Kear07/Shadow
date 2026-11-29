"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import {
  useSkillsStore,
  type Skill,
  type SkillSource,
  type AnnotatedRegistrySkill,
  type RemoteSkill,
} from "@/store/skillsStore";
import { cn } from "@/lib/utils";
import {
  Zap,
  Package,
  Trash2,
  Plus,
  Download,
  RefreshCw,
  ChevronRight,
  ChevronDown,
  FileCode,
  Globe,
  ArrowUpCircle,
  BookOpen,
} from "lucide-react";
import { GitHubIcon } from "@/components/icons/GitHubIcon";
import {
  Badge,
  Button,
  ContentPreview,
  Dialog,
  EmptyState,
  FormField,
  IconButton,
  Input,
  MetadataGrid,
  SettingsPageLayout,
  SourceToolBadge,
  Spinner,
  Textarea,
  Toggle,
} from "@/design-system";

/**
 * SkillsTab — Settings tab for managing installed skills + browsing registry.
 *
 * Mirrors PluginsTab layout:
 * - Two sub-tabs: "Instalados" and "Disponíveis"
 * - Search filter across both tabs
 * - Expandable skill cards with metadata
 * - Registry cards with install/update actions
 */
export function SkillsTab() {
  const {
    skills, loading, removing, installing, error,
    fetchSkills, toggleSkill, removeSkill, createSkill,
    installSkill, fetchRemoteSkills, remoteSkills, remoteLoading,
    clearError,
    registrySkills, registryLoading, registryError, registryInstalling,
    fetchRegistry, installFromRegistry,
  } = useSkillsStore();

  const [activeTab, setActiveTab] = useState<"installed" | "available">("installed");
  const [expandedSkills, setExpandedSkills] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showGitHubModal, setShowGitHubModal] = useState(false);

  // Fetch on mount
  useEffect(() => {
    void fetchSkills();
    void fetchRegistry();
  }, [fetchSkills, fetchRegistry]);

  // Refresh registry when switching to "available"
  useEffect(() => {
    if (activeTab === "available") {
      void fetchRegistry();
    }
  }, [activeTab, fetchRegistry]);

  const toggleExpand = useCallback((id: string) => {
    setExpandedSkills((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleRemove = useCallback(async (slug: string, source: SkillSource, name: string) => {
    const confirmed = window.confirm(`Remover "${name}"? Essa ação não pode ser desfeita.`);
    if (!confirmed) return;
    await removeSkill(slug, source);
  }, [removeSkill]);

  const handleInstallFromRegistry = useCallback(async (skillId: string) => {
    await installFromRegistry(skillId);
  }, [installFromRegistry]);

  // Build update map for installed skills
  const registryUpdateMap = useMemo(() => {
    const map: Record<string, AnnotatedRegistrySkill> = {};
    for (const entry of registrySkills) {
      if (entry.installed && entry.updateAvailable) {
        map[entry.id] = entry;
      }
    }
    return map;
  }, [registrySkills]);

  const updatesAvailableCount = Object.keys(registryUpdateMap).length;

  // Filter
  const normalizedQuery = searchQuery.toLowerCase().trim();

  const filteredSkills = useMemo(() => {
    if (!normalizedQuery) return skills;
    return skills.filter((s) =>
      s.name.toLowerCase().includes(normalizedQuery) ||
      s.slug.toLowerCase().includes(normalizedQuery) ||
      s.description?.toLowerCase().includes(normalizedQuery) ||
      s.sourceTool?.toLowerCase().includes(normalizedQuery)
    );
  }, [skills, normalizedQuery]);

  const filteredRegistry = useMemo(() => {
    if (!normalizedQuery) return registrySkills;
    return registrySkills.filter((s) =>
      s.name.toLowerCase().includes(normalizedQuery) ||
      s.id.toLowerCase().includes(normalizedQuery) ||
      s.description?.toLowerCase().includes(normalizedQuery) ||
      s.author?.toLowerCase().includes(normalizedQuery) ||
      s.category?.toLowerCase().includes(normalizedQuery)
    );
  }, [registrySkills, normalizedQuery]);

  // Separate available: not installed + with update
  const availableRegistry = useMemo(() => {
    const notInstalled = filteredRegistry.filter((s) => !s.installed);
    const withUpdate = filteredRegistry.filter((s) => s.installed && s.updateAvailable);
    return [...withUpdate, ...notInstalled];
  }, [filteredRegistry]);

  const activeCount = skills.filter((s) => s.enabled).length;
  const notInstalledCount = registrySkills.filter((r) => !r.installed).length;
  const combinedError = error || registryError || null;

  return (
    <SettingsPageLayout
      maxWidth="2xl"
      title="Skills"
      subtitle={`${activeCount} de ${skills.length} ativas`}
      headerActions={
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowGitHubModal(true)}
            className="gap-1.5"
          >
            <GitHubIcon className="h-3 w-3" />
            GitHub
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowCreateModal(true)}
            className="gap-1.5"
          >
            <Plus className="h-3 w-3" />
            Criar
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void fetchSkills();
              if (activeTab === "available") void fetchRegistry();
            }}
            disabled={loading || registryLoading}
            className="gap-1.5"
          >
            <RefreshCw className={cn("h-3 w-3", (loading || registryLoading) && "animate-spin")} />
            Recarregar
          </Button>
        </>
      }
      error={combinedError}
      onDismissError={clearError}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      onSearchClear={() => setSearchQuery("")}
      searchPlaceholder="Buscar skills..."
      tabs={[
        {
          id: "installed",
          label: "Instaladas",
          icon: <Package className="h-3 w-3" />,
          badge: (
            <>
              {skills.length > 0 && (
                <Badge variant="muted" className="text-xs px-1.5 py-0">{skills.length}</Badge>
              )}
              {updatesAvailableCount > 0 && (
                <Badge variant="accent" className="text-xs px-1.5 py-0">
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
            <Badge variant="default" className="text-xs px-1.5 py-0">{notInstalledCount}</Badge>
          ) : undefined,
        },
      ]}
      activeTab={activeTab}
      onTabChange={(id) => setActiveTab(id as "installed" | "available")}
    >
      {/* Tab content */}
      {activeTab === "installed" ? (
        <InstalledSkillsList
          loading={loading}
          filteredSkills={filteredSkills}
          searchQuery={searchQuery}
          expandedSkills={expandedSkills}
          registryUpdateMap={registryUpdateMap}
          toggleExpand={toggleExpand}
          toggleSkill={toggleSkill}
          handleRemove={handleRemove}
          removing={removing}
          handleInstallFromRegistry={handleInstallFromRegistry}
          registryInstalling={registryInstalling}
        />
      ) : (
        /* Available skills from registry */
        <RegistryList
          entries={availableRegistry}
          isFetching={registryLoading}
          registryInstalling={registryInstalling}
          onInstall={handleInstallFromRegistry}
          searchQuery={searchQuery}
        />
      )}

      {/* Footer */}
      <div className="mt-6 pt-3 border-t border-border">
        <p className="text-xs text-muted-foreground/50 leading-relaxed">
          Skills com <code className="font-mono text-xs">scripts/</code> viram ferramentas do LLM.
          Agent: <code className="font-mono text-xs">~/.shadow/skills/</code> ·
          Projeto: <code className="font-mono text-xs">.agents/skills/</code>
        </p>
      </div>

      {/* Create Skill Modal */}
      <CreateSkillModal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onCreate={createSkill}
      />

      {/* GitHub Install Modal */}
      <GitHubInstallModal
        open={showGitHubModal}
        onClose={() => setShowGitHubModal(false)}
        onSearch={fetchRemoteSkills}
        onInstall={installSkill}
        remoteSkills={remoteSkills}
        remoteLoading={remoteLoading}
        installing={installing}
      />
    </SettingsPageLayout>
  );
}

// ── Installed Skills List ─────────────────────────────────────────

function InstalledSkillsList({ loading, filteredSkills, searchQuery, expandedSkills, registryUpdateMap, toggleExpand, toggleSkill, handleRemove, removing, handleInstallFromRegistry, registryInstalling }: Readonly<{
  loading: boolean; filteredSkills: Skill[]; searchQuery: string;
  expandedSkills: Set<string>; registryUpdateMap: Record<string, AnnotatedRegistrySkill>;
  toggleExpand: (id: string) => void; toggleSkill: (slug: string, source: SkillSource, enabled: boolean) => void;
  handleRemove: (slug: string, source: SkillSource, name: string) => void;
  removing: string | null; handleInstallFromRegistry: (skillId: string) => void;
  registryInstalling: string | null;
}>) {
  if (loading && filteredSkills.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 gap-3">
        <Spinner size={20} />
        <p className="text-xs text-muted-foreground">Carregando skills...</p>
      </div>
    );
  }

  if (filteredSkills.length === 0) {
    return (
      <EmptyState
        icon={Zap}
        title={searchQuery ? "Nenhuma skill encontrada" : "Nenhuma skill instalada"}
        description={
          searchQuery
            ? `Nenhum resultado para "${searchQuery}"`
            : 'Instale via "Disponíveis", GitHub ou crie uma nova'
        }
      />
    );
  }

  return (
    <div className="space-y-2">
      {filteredSkills.map((skill) => (
        <SkillCard
          key={`${skill.source}:${skill.slug}`}
          skill={skill}
          expanded={expandedSkills.has(`${skill.source}:${skill.slug}`)}
          registryEntry={registryUpdateMap[skill.slug]}
          onToggleExpand={() => toggleExpand(`${skill.source}:${skill.slug}`)}
          onToggle={() => toggleSkill(skill.slug, skill.source, !skill.enabled)}
          onRemove={() => handleRemove(skill.slug, skill.source, skill.name)}
          removing={removing === `${skill.source}:${skill.slug}`}
          onUpdate={() => handleInstallFromRegistry(skill.slug)}
          registryInstalling={registryInstalling}
        />
      ))}
    </div>
  );
}

// ── Skill Content Preview (with frontmatter strip) ─────────────────

/** Strips frontmatter (--- ... ---) and first heading, then delegates to DS ContentPreview */
function SkillContentBody({ content }: Readonly<{ content: string }>) {
  const body = useMemo(() => {
    const stripped = content.replace(/^---[\s\S]*?---\s*/, "").trim();
    return stripped.replace(/^#\s+.+\n*/, "").trim();
  }, [content]);

  if (!body) return null;

  return (
    <div className="pt-2 border-t border-border">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-2">
        <BookOpen className="h-3 w-3" />
        <span className="text-xs font-medium">Detalhes da skill</span>
      </div>
      <ContentPreview content={body} maxLength={600} />
    </div>
  );
}

// ── Skill Card (installed) ──────────────────────────────────────────

interface SkillCardProps {
  skill: Skill;
  expanded: boolean;
  registryEntry?: AnnotatedRegistrySkill;
  onToggleExpand: () => void;
  onToggle: () => void;
  onRemove: () => void;
  removing: boolean;
  onUpdate: () => void;
  registryInstalling: string | null;
}

function SkillCard({
  skill,
  expanded,
  registryEntry,
  onToggleExpand,
  onToggle,
  onRemove,
  removing,
  onUpdate,
  registryInstalling,
}: Readonly<SkillCardProps>) {
  const hasUpdate = !!registryEntry?.updateAvailable;
  const isUpdating = registryInstalling === skill.slug;

  return (
    <div className={cn(
      "border rounded-lg transition-colors",
      skill.enabled ? "border-border bg-card" : "border-border/50 bg-muted/5 opacity-70",
      hasUpdate && skill.enabled && "border-primary/30",
    )}>
      {/* Main row */}
      <div className="flex items-center gap-3 px-3 py-2.5">
        {/* Expand toggle */}
        <IconButton size="xs" variant="ghost" onClick={onToggleExpand}>
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </IconButton>

        {/* Icon */}
        <div className="h-8 w-8 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
          <Zap className="h-4 w-4 text-primary" />
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium truncate">{skill.name}</span>
            <SourceToolBadge tool={skill.sourceTool} />
            {skill.hasScripts && (
              <Badge variant="warning" className="text-xs px-1.5 py-0">
                <FileCode className="h-2.5 w-2.5 inline mr-0.5" />
                tool
              </Badge>
            )}
            {skill.source === "project" && (
              <Badge variant="muted" className="text-xs px-1.5 py-0">projeto</Badge>
            )}
            {skill.githubSource && (
              <Badge variant="default" className="text-xs px-1.5 py-0 gap-0.5">
                <GitHubIcon className="h-2.5 w-2.5" /> {skill.githubSource}
              </Badge>
            )}
            {hasUpdate && !isUpdating && (
              <Badge variant="accent" className="text-xs px-1.5 py-0">
                v{registryEntry.version} disponível
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground line-clamp-2">{skill.description}</p>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Update button */}
          {hasUpdate && skill.enabled && (
            <Button
              size="sm"
              onClick={onUpdate}
              disabled={isUpdating}
              className="gap-1"
              title={`Atualizar para v${registryEntry.version}`}
            >
              {isUpdating ? (
                <Spinner size={12} className="text-primary-foreground" />
              ) : (
                <ArrowUpCircle className="h-3 w-3" />
              )}
              Atualizar
            </Button>
          )}

          {/* Enable/disable toggle */}
          <Toggle
            checked={skill.enabled}
            onChange={() => onToggle()}
            label={skill.enabled ? "Desabilitar skill" : "Habilitar skill"}
          />
        </div>
      </div>

      {/* Expanded content */}
      {expanded && (
        <div className="border-t border-border px-3 py-3 space-y-4">
          {/* Metadata */}
          <MetadataGrid
            items={[
              ["Slug", <span key="slug" className="font-mono">{skill.slug}</span>],
              ["Fonte", <span key="source" className="capitalize">{skill.source}</span>],
              skill.sourceTool ? ["Ferramenta", skill.sourceTool] : null,
              skill.metadata?.version ? ["Versão", skill.metadata.version] : null,
              skill.path ? ["Caminho", <span key="path" className="font-mono text-xs truncate" title={skill.path}>{skill.path}</span>] : null,
              skill.githubSource ? ["GitHub", skill.githubSource] : null,
            ]}
          />

          {/* Skill content (full SKILL.md body) */}
          {skill.content && (
            <SkillContentBody content={skill.content} />
          )}

          {/* Uninstall */}
          <div className="pt-2 border-t border-border">
            <Button
              variant="ghost"
              size="sm"
              onClick={onRemove}
              disabled={removing}
              className="text-destructive hover:bg-destructive/10 gap-1.5"
            >
              {removing ? (
                <Spinner size={12} className="text-destructive" />
              ) : (
                <Trash2 className="h-3 w-3" />
              )}
              Remover
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Registry List (available) ───────────────────────────────────────

interface RegistryListProps {
  entries: AnnotatedRegistrySkill[];
  isFetching: boolean;
  registryInstalling: string | null;
  onInstall: (skillId: string) => void;
  searchQuery: string;
}

function RegistryList({
  entries,
  isFetching,
  registryInstalling,
  onInstall,
  searchQuery,
}: Readonly<RegistryListProps>) {
  if (isFetching && entries.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 gap-3">
        <Spinner size={20} />
        <p className="text-xs text-muted-foreground">Carregando skills...</p>
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <EmptyState
        icon={Globe}
        title={searchQuery ? "Nenhuma skill encontrada" : "Nenhuma skill disponível no momento"}
        description={
          searchQuery
            ? `Nenhum resultado para "${searchQuery}"`
            : "Skills publicadas aparecerão aqui"
        }
      />
    );
  }

  return (
    <div className="space-y-2">
      {entries.map((entry) => (
        <RegistryCard
          key={entry.id}
          entry={entry}
          isInstalling={registryInstalling === entry.id}
          isAnyInstalling={registryInstalling !== null}
          onInstall={() => onInstall(entry.id)}
        />
      ))}
    </div>
  );
}

// ── Registry Card ───────────────────────────────────────────────────

interface RegistryCardProps {
  entry: AnnotatedRegistrySkill;
  isInstalling: boolean;
  isAnyInstalling: boolean;
  onInstall: () => void;
}

function RegistryCard({ entry, isInstalling, isAnyInstalling, onInstall }: Readonly<RegistryCardProps>) {
  const [showDetails, setShowDetails] = useState(false);

  return (
    <div className="border rounded-lg border-border bg-card">
      <div className="flex items-center gap-3 px-3 py-2.5">
        {/* Info toggle */}
        <IconButton
          size="xs"
          variant="ghost"
          onClick={() => setShowDetails((v) => !v)}
          title="Ver detalhes"
        >
          {showDetails ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </IconButton>

        {/* Icon */}
        <div className="h-8 w-8 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
          <Zap className="h-4 w-4 text-primary" />
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium truncate">{entry.name}</span>
            <Badge variant="muted" className="text-xs px-1.5 py-0">v{entry.version}</Badge>
            {entry.hasScripts && (
              <Badge variant="warning" className="text-xs px-1.5 py-0">tool</Badge>
            )}
            {entry.installed && (
              <Badge variant="success" className="text-xs px-1.5 py-0">
                Instalada{entry.installedVersion ? ` v${entry.installedVersion}` : ""}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground truncate">{entry.description}</p>
        </div>

        {/* Action button */}
        <div className="shrink-0">
          {entry.updateAvailable && (
            <Button
              size="sm"
              onClick={onInstall}
              disabled={isAnyInstalling}
              className="gap-1.5"
            >
              {isInstalling ? (
                <Spinner size={12} className="text-primary-foreground" />
              ) : (
                <ArrowUpCircle className="h-3 w-3" />
              )}
              Atualizar
            </Button>
          )}
          {!entry.updateAvailable && entry.installed && (
            <span className="text-xs text-muted-foreground px-2.5 py-1.5">✔ Instalada</span>
          )}
          {!entry.updateAvailable && !entry.installed && (
            <Button
              variant="outline"
              size="sm"
              onClick={onInstall}
              disabled={isAnyInstalling}
              className="gap-1.5"
            >
              {isInstalling ? (
                <Spinner size={12} />
              ) : (
                <Download className="h-3 w-3" />
              )}
              Instalar
            </Button>
          )}
        </div>
      </div>

      {/* Expanded details */}
      {showDetails && (
        <div className="border-t border-border px-3 py-3 space-y-2">
          <p className="text-xs text-muted-foreground leading-relaxed">{entry.description}</p>
          <MetadataGrid
            layout="inline"
            items={[
              entry.author ? ["Autor", entry.author] : null,
              entry.category ? ["Categoria", entry.category] : null,
              entry.size != null && entry.size > 0 ? ["Tamanho", formatSize(entry.size)] : null,
              entry.updatedAt ? ["Atualizado", formatDate(entry.updatedAt)] : null,
            ]}
          />
          {entry.tags && entry.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {entry.tags.map((tag) => (
                <Badge
                  key={tag}
                  variant="outline"
                  className="text-xs text-primary/80 border-primary/10 bg-primary/5 px-1.5 py-0"
                >
                  {tag}
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Create Skill Modal ──────────────────────────────────────────────

interface CreateSkillModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (slug: string, name: string, description: string, content: string) => Promise<Skill | null>;
}

function CreateSkillModal({ open, onClose, onCreate }: Readonly<CreateSkillModalProps>) {
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [content, setContent] = useState("");
  const [creating, setCreating] = useState(false);

  const handleCreate = async () => {
    const s = slug.trim();
    if (!s || creating) return;
    setCreating(true);
    const result = await onCreate(s, name.trim() || s, description.trim(), content.trim());
    setCreating(false);
    if (result) onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title="Nova Skill" size="md">
      <div className="space-y-3">
        <FormField label="Slug" required>
          <Input
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase().replaceAll(/[^a-z0-9-]/g, "-"))}
            placeholder="code-review"
            className="h-8 text-xs font-mono"
            ref={(el) => el?.focus()}
          />
        </FormField>
        <FormField label="Nome">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Usa o slug se vazio"
            className="h-8 text-xs"
          />
        </FormField>
        <FormField label="Descrição">
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="O que essa skill faz?"
            className="h-8 text-xs"
          />
        </FormField>
        <FormField label="Conteúdo (markdown)">
          <Textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="# Instruções da skill..."
            rows={5}
            className="text-xs font-mono"
          />
        </FormField>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-end gap-2 pt-4">
        <Button variant="ghost" size="sm" onClick={onClose}>
          Cancelar
        </Button>
        <Button
          size="sm"
          onClick={handleCreate}
          disabled={!slug.trim() || creating}
          className="gap-1.5"
        >
          {creating && <Spinner size={12} className="text-primary-foreground" />}
          Criar
        </Button>
      </div>
    </Dialog>
  );
}

// ── GitHub Install Modal ────────────────────────────────────────────

interface GitHubInstallModalProps {
  open: boolean;
  onClose: () => void;
  onSearch: (repo: string) => Promise<void>;
  onInstall: (repo: string, skill?: string, scope?: SkillSource) => Promise<any>;
  remoteSkills: RemoteSkill[];
  remoteLoading: boolean;
  installing: boolean;
}

function GitHubInstallModal({
  open,
  onClose,
  onSearch,
  onInstall,
  remoteSkills,
  remoteLoading,
  installing,
}: Readonly<GitHubInstallModalProps>) {
  const [repo, setRepo] = useState("");
  const [scope, setScope] = useState<SkillSource>("agent");

  const handleSearch = () => {
    const r = repo.trim();
    if (r) void onSearch(r);
  };

  const handleInstall = async (skillPath?: string) => {
    const r = repo.trim();
    if (!r) return;
    const result = await onInstall(r, skillPath, scope);
    if (result) onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title="Instalar do GitHub" size="md">
      <div className="space-y-3">
        <FormField label="Repositório">
          <div className="flex gap-1.5">
            <Input
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSearch()}
              placeholder="owner/repo"
              className="h-8 text-xs font-mono flex-1"
              ref={(el) => { if (el) el.focus(); }}
            />
            <Button
              size="sm"
              onClick={handleSearch}
              disabled={!repo.trim() || remoteLoading}
            >
              {remoteLoading ? <Spinner size={12} className="text-primary-foreground" /> : "Buscar"}
            </Button>
          </div>
        </FormField>

        {/* Scope selector */}
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground">Escopo:</span>
          <Button
            variant={scope === "agent" ? "default" : "ghost"}
            size="sm"
            onClick={() => setScope("agent")}
            className={cn(scope === "agent" && "bg-primary/20 text-primary hover:bg-primary/30")}
          >
            Agent (~/.shadow)
          </Button>
          <Button
            variant={scope === "project" ? "default" : "ghost"}
            size="sm"
            onClick={() => setScope("project")}
            className={cn(scope === "project" && "bg-primary/20 text-primary hover:bg-primary/30")}
          >
            Projeto
          </Button>
        </div>

        {/* Remote skills list */}
        {remoteSkills.length > 0 && (
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {remoteSkills.map((rs) => (
              <div
                key={rs.path || rs.name}
                className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-muted/20 border border-border"
              >
                <div className="flex-1 min-w-0 mr-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-foreground truncate">{rs.name}</span>
                    {rs.hasScripts && (
                      <Badge variant="warning" className="text-xs px-1 py-0">
                        <FileCode className="h-2.5 w-2.5 inline" /> tool
                      </Badge>
                    )}
                  </div>
                  {rs.description && (
                    <p className="text-xs text-muted-foreground truncate">{rs.description}</p>
                  )}
                </div>
                <IconButton
                  size="sm"
                  variant="ghost"
                  onClick={() => handleInstall(rs.path)}
                  disabled={installing}
                  title="Instalar skill"
                >
                  {installing ? (
                    <Spinner size={12} />
                  ) : (
                    <Download className="h-3 w-3" />
                  )}
                </IconButton>
              </div>
            ))}
          </div>
        )}

        {/* Quick install (whole repo) */}
        {repo.trim() && remoteSkills.length === 0 && !remoteLoading && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleInstall()}
            disabled={installing || !repo.trim()}
            className="w-full gap-1.5"
          >
            {installing ? (
              <><Spinner size={12} /> Instalando...</>
            ) : (
              <><Download className="h-3 w-3" /> Instalar do {repo.trim()}</>
            )}
          </Button>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-end gap-2 pt-4">
        <Button variant="ghost" size="sm" onClick={onClose}>
          Fechar
        </Button>
      </div>
    </Dialog>
  );
}

// ── Helpers ─────────────────────────────────────────────────────────

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
  } catch {
    return iso;
  }
}
