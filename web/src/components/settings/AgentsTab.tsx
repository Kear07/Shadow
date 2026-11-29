"use client";

import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { useAgentStore } from "@/store/agentStore";
import { useChatStore } from "@/store/chatStore";
import { cn, formatRelativeTime } from "@/lib/utils";
import { parseAgentMetadata, buildAgentMetadata, SLIDER_DEFINITIONS, getLevelLabel } from "@/lib/behaviorSliders";
import { DEFAULT_BEHAVIOR_SLIDERS } from "@shadow/shared";
import { downloadAgentAsMarkdown, importAgentFromMarkdown } from "@/lib/agentMarkdown";
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  IconButton,
  SearchInput,
  SettingsPageLayout,
  Spinner,
  Tooltip,
} from "@/design-system";
import {
  Bot,
  Plus,
  Pencil,
  Copy,
  Trash2,
  Zap,
  Download,
  Upload,
  Clock,
  MessageSquare,
  Search,
} from "lucide-react";
import type { CustomAgent, CreateAgentRequest } from "@shadow/shared";

interface AgentsTabProps {
  onClose?: () => void;
}

// ── Agent export schema version ──
const EXPORT_VERSION = 1;

interface AgentExport {
  _type: "shadow-agent-export";
  _version: number;
  agent: {
    name: string;
    role?: string;
    emoji?: string;
    avatar?: string;
    tone?: string;
    behavior?: string;
    skillSlugs?: string[];
    memoryPolicy?: string;
    metadata?: string;
  };
  exportedAt: string;
}

/** Parse an imported file (markdown or legacy JSON) into a CreateAgentRequest. Returns null if invalid. */
function parseAgentImportFile(fileName: string, text: string): CreateAgentRequest | null {
  if (fileName.endsWith(".md") || text.trimStart().startsWith("---")) {
    const data = importAgentFromMarkdown(text);
    const mergedSliders = { ...DEFAULT_BEHAVIOR_SLIDERS, ...data.sliders };
    const metadata = buildAgentMetadata(data.summary || "", mergedSliders);
    return {
      name: data.name,
      role: data.role,
      emoji: data.emoji,
      avatar: data.avatar,
      tone: data.tone as CreateAgentRequest["tone"],
      behavior: data.behavior,
      skillSlugs: data.skillSlugs,
      memoryPolicy: data.memoryPolicy as CreateAgentRequest["memoryPolicy"],
      metadata: metadata || undefined,
    };
  }

  const data = JSON.parse(text) as AgentExport;
  if (data._type !== "shadow-agent-export" || !data.agent?.name) return null;
  return {
    name: data.agent.name,
    role: data.agent.role,
    emoji: data.agent.emoji,
    avatar: data.agent.avatar,
    tone: data.agent.tone as CreateAgentRequest["tone"],
    behavior: data.agent.behavior,
    skillSlugs: data.agent.skillSlugs,
    memoryPolicy: data.agent.memoryPolicy as CreateAgentRequest["memoryPolicy"],
    metadata: data.agent.metadata,
  };
}

/** Filter agents by search query and sort by last interaction (most recent first). */
function filterAndSortAgents(list: CustomAgent[], query: string): CustomAgent[] {
  const q = query.trim().toLowerCase();
  const filtered = !q
    ? list
    : list.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          (a.role ?? "").toLowerCase().includes(q),
      );
  return [...filtered].sort((a, b) => {
    const aHas = !!a.lastInteraction;
    const bHas = !!b.lastInteraction;
    if (aHas !== bHas) return aHas ? -1 : 1;
    if (aHas) return (b.lastInteraction ?? 0) - (a.lastInteraction ?? 0);
    return (b.createdAt ?? 0) - (a.createdAt ?? 0);
  });
}

/** Build subtitle string from agent count. */
function agentsSubtitle(totalActive: number): string {
  if (totalActive === 0) return "Crie agentes customizados com personalidade e skills";
  const activeLabel = totalActive !== 1 ? "s" : "";
  return `${totalActive} agente${activeLabel}`;
}

/** Renders the appropriate empty state based on agents/search context */
function AgentEmptyStates({ totalActive, currentListLength, filteredCount, searchQuery, onNewAgent }: Readonly<{
  totalActive: number;
  currentListLength: number; filteredCount: number; searchQuery: string; onNewAgent: () => void;
}>) {
  if (totalActive === 0) {
    return (
      <EmptyState
        icon={Bot}
        title="Nenhum agente criado"
        description="Agentes são assistentes especializados com personalidade, comportamento e skills customizadas."
        action={<Button size="sm" onClick={onNewAgent} className="gap-1.5"><Plus className="h-3.5 w-3.5" /> Criar primeiro agente</Button>}
      />
    );
  }
  if (currentListLength > 0 && filteredCount === 0) {
    return <EmptyState icon={Search} title={`Nenhum agente encontrado para "${searchQuery}"`} />;
  }
  return null;
}

/**
 * AgentsTab — Settings tab for managing custom agents.
 *
 * Shows a searchable list of agents with edit/duplicate/export/delete actions.
 * Sorted by last interaction (most recent first).
 */
export function AgentsTab({ onClose }: Readonly<AgentsTabProps>) {
  const {
    agents,
    isLoading,
    hasFetched,
    fetchAgents,
    deleteAgent,
    setEditingAgent,
    setPendingDuplicateAgent,
    createAgent,
  } = useAgentStore();
  const setCreatingAgent = useChatStore((s) => s.setCreatingAgent);
  const setViewingAgent = useChatStore((s) => s.setViewingAgent);
  const showAgentHome = useChatStore((s) => s.showAgentHome);

  const [searchQuery, setSearchQuery] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  // Always fetch when tab mounts — keeps lastInteraction timestamps fresh
  useEffect(() => {
    void fetchAgents();
  }, [fetchAgents]);

  // Filter by search + sort by last interaction (most recent first)
  const filteredAgents = useMemo(() => filterAndSortAgents(agents, searchQuery), [agents, searchQuery]);

  // ── Actions ──

  const handleEdit = useCallback(
    (agentId: string) => {
      setEditingAgent(agentId);
      setCreatingAgent(true);
      onClose?.();
    },
    [setEditingAgent, setCreatingAgent, onClose],
  );

  const handleNewAgent = useCallback(() => {
    onClose?.();
    showAgentHome();
  }, [showAgentHome, onClose]);

  const handleDuplicate = useCallback(
    (agent: CustomAgent) => {
      // Open creation form pre-filled with agent data + "(cópia)" suffix
      setPendingDuplicateAgent({ ...agent, name: `${agent.name} (cópia)` });
      setEditingAgent(null); // NOT edit mode — this is a new agent
      setCreatingAgent(true);
      onClose?.();
    },
    [setPendingDuplicateAgent, setEditingAgent, setCreatingAgent, onClose],
  );

  const handleOpenChat = useCallback(
    (agent: CustomAgent) => {
      setViewingAgent(agent.id);
      onClose?.();
    },
    [setViewingAgent, onClose],
  );

  const handleDelete = useCallback(
    async (id: string) => {
      setDeletingId(id);
      try {
        await deleteAgent(id);
      } catch (err) {
        console.error("[AgentsTab] Delete failed:", err);
      } finally {
        setDeletingId(null);
        setConfirmDeleteId(null);
      }
    },
    [deleteAgent],
  );

  // ── Export ──

  const handleExport = useCallback((agent: CustomAgent) => {
    downloadAgentAsMarkdown(agent);
  }, []);

  // ── Import ──

  const handleImport = useCallback(async (file: File) => {
    setImportError(null);
    setIsImporting(true);
    try {
      const text = await file.text();
      const req = parseAgentImportFile(file.name, text);
      if (!req) {
        setImportError("Arquivo inválido — não é um export de agente Shadow");
        return;
      }
      await createAgent(req);
      await fetchAgents(); // Refresh list with server data (includes lastInteraction)
    } catch (err) {
      console.error("[AgentsTab] Import failed:", err);
      setImportError(
        err instanceof Error && err.message.startsWith("Campo obrigatório")
          ? err.message
          : "Erro ao importar — arquivo corrompido ou formato inválido",
      );
    } finally {
      setIsImporting(false);
    }
  }, [createAgent, fetchAgents]);

  const onImportFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) void handleImport(file);
      // Reset input so the same file can be selected again
      e.target.value = "";
    },
    [handleImport],
  );

  // ── Loading State ──
  if (isLoading && !hasFetched) {
    return (
      <SettingsPageLayout maxWidth="4xl" title="Agentes">
        <div className="flex items-center justify-center h-full min-h-[300px]">
          <Spinner size={24} />
        </div>
      </SettingsPageLayout>
    );
  }

  const totalActive = agents.length;

  return (
    <SettingsPageLayout
      maxWidth="4xl"
      title="Agentes"
      subtitle={agentsSubtitle(totalActive)}
      headerActions={
        <>
          {/* Import button */}
          <Tooltip content="Importar agente (.md ou .json)">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => importInputRef.current?.click()}
              disabled={isImporting}
              className="gap-1.5"
            >
              {isImporting ? <Spinner size={14} /> : <Upload className="h-3.5 w-3.5" />}
              {isImporting ? "Importando..." : "Importar"}
            </Button>
          </Tooltip>
          <input // ds-guardrail-ignore
            ref={importInputRef}
            type="file"
            accept=".md,.json"
            onChange={onImportFileChange}
            className="hidden"
          />
          {/* New agent button */}
          <Button
            size="sm"
            onClick={handleNewAgent}
            className="gap-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            Novo agente
          </Button>
        </>
      }
      error={importError}
      onDismissError={() => setImportError(null)}
    >
      {/* ── Search ── */}
      {agents.length > 0 && (
        <SearchInput
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onClear={() => setSearchQuery("")}
          placeholder="Buscar por nome ou role..."
        />
      )}

      {/* ── Empty states ── */}
      <AgentEmptyStates
        totalActive={totalActive}
        currentListLength={agents.length} filteredCount={filteredAgents.length}
        searchQuery={searchQuery} onNewAgent={handleNewAgent}
      />

      {/* ── Agent List ── */}
      <div className="space-y-1.5">
        {filteredAgents.map((agent) => (
          <ActiveAgentCard
            key={agent.id}
            agent={agent}
            onEdit={() => handleEdit(agent.id)}
            onDuplicate={() => handleDuplicate(agent)}
            onExport={() => handleExport(agent)}
            onOpenChat={() => handleOpenChat(agent)}
            onDelete={() => confirmDeleteId === agent.id ? void handleDelete(agent.id) : setConfirmDeleteId(agent.id)}
            isDeleting={deletingId === agent.id}
            isConfirmingDelete={confirmDeleteId === agent.id}
            onCancelDelete={() => setConfirmDeleteId(null)}
          />
        ))}
      </div>
    </SettingsPageLayout>
  );
}

// ─── Active Agent Card ────────────────────────────────────────────────────────

interface ActiveAgentCardProps {
  agent: CustomAgent;
  onEdit: () => void;
  onDuplicate: () => void;
  onExport: () => void;
  onOpenChat: () => void;
  onDelete: () => void;
  isDeleting: boolean;
  isConfirmingDelete: boolean;
  onCancelDelete: () => void;
}

function ActiveAgentCard({
  agent,
  onEdit,
  onDuplicate,
  onExport,
  onOpenChat,
  onDelete,
  isDeleting,
  isConfirmingDelete,
  onCancelDelete,
}: Readonly<ActiveAgentCardProps>) {
  const meta = agent.metadata ? parseAgentMetadata(agent.metadata) : null;
  const skillCount = agent.skillSlugs?.length ?? 0;
  const lastActive = agent.lastInteraction ? formatRelativeTime(agent.lastInteraction) : null;

  return (
    <div
      className={cn(
        "group relative flex items-center gap-3 px-3 py-2.5 rounded-xl",
        "border border-border/40 bg-card/30",
        "hover:border-border/60 hover:bg-card/50 transition-colors duration-fast",
      )}
    >
      {/* Avatar */}
      <AgentAvatar agent={agent} />

      {/* Info */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-foreground truncate">
            {agent.name}
          </span>
          {lastActive && (
            <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground/60 shrink-0" title="Última conversa">
              <Clock className="h-2.5 w-2.5" />
              {lastActive}
            </span>
          )}
        </div>
        {agent.role && (
          <p className="text-xs text-muted-foreground truncate">{agent.role}</p>
        )}
        <AgentBadges skillCount={skillCount} sliders={meta?.sliders} hasBehavior={!!agent.behavior} />
      </div>

      {/* Actions */}
      <div className="flex items-center gap-0.5 shrink-0">
        {isConfirmingDelete ? (
          <div className="flex items-center gap-1 animate-in fade-in duration-fast">
            <span className="text-xs text-destructive/70 mr-1">
              Deletar permanentemente?
            </span>
            <Button
              variant="destructive"
              size="sm"
              onClick={onDelete}
              disabled={isDeleting}
            >
              {isDeleting ? <Spinner size={14} /> : "Sim"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={onCancelDelete}
            >
              Não
            </Button>
          </div>
        ) : (
          <>
            <Tooltip content="Abrir conversa">
              <IconButton
                size="sm"
                variant="ghost"
                onClick={onOpenChat}
                className="text-primary/70 hover:text-primary hover:bg-primary/10 opacity-0 group-hover:opacity-100"
              >
                <MessageSquare className="h-3.5 w-3.5" />
              </IconButton>
            </Tooltip>
            <Tooltip content="Editar">
              <IconButton
                size="sm"
                variant="ghost"
                onClick={onEdit}
                className="opacity-0 group-hover:opacity-100"
              >
                <Pencil className="h-3.5 w-3.5" />
              </IconButton>
            </Tooltip>
            <Tooltip content="Duplicar">
              <IconButton
                size="sm"
                variant="ghost"
                onClick={onDuplicate}
                className="opacity-0 group-hover:opacity-100"
              >
                <Copy className="h-3.5 w-3.5" />
              </IconButton>
            </Tooltip>
            <Tooltip content="Exportar">
              <IconButton
                size="sm"
                variant="ghost"
                onClick={onExport}
                className="opacity-0 group-hover:opacity-100"
              >
                <Download className="h-3.5 w-3.5" />
              </IconButton>
            </Tooltip>
            <Tooltip content="Deletar">
              <IconButton
                size="sm"
                variant="destructive"
                onClick={onDelete}
                className="opacity-0 group-hover:opacity-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </IconButton>
            </Tooltip>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Shared Sub-components ────────────────────────────────────────────────────

function AgentAvatar({ agent, dimmed }: Readonly<{ agent: CustomAgent; dimmed?: boolean }>) {
  // If agent has emoji but no avatar, show emoji in a circle
  if (!agent.avatar && agent.emoji) {
    return (
      <div className={cn(
        "relative w-9 h-9 rounded-full overflow-hidden shrink-0 ring-1 ring-border/30",
        "flex items-center justify-center bg-muted/30 text-xs",
        dimmed && "grayscale-[40%]",
      )}>
        {agent.emoji}
      </div>
    );
  }

  return (
    <Avatar
      src={agent.avatar}
      name={agent.name}
      size={36}
      className={cn(
        "ring-1 ring-border/30",
        dimmed && "grayscale-[40%]",
      )}
    />
  );
}

function AgentBadges({
  skillCount,
  sliders,
  hasBehavior,
  dimmed,
}: Readonly<{
  skillCount: number;
  sliders?: ReturnType<typeof parseAgentMetadata>["sliders"];
  hasBehavior: boolean;
  dimmed?: boolean;
}>) {
  // Compute non-default slider tags
  const sliderTags = useMemo(() => {
    if (!sliders) return [];
    return SLIDER_DEFINITIONS.filter(
      (sd) => sliders[sd.key] !== DEFAULT_BEHAVIOR_SLIDERS[sd.key],
    ).map((sd) => ({
      name: sd.shortName,
      label: getLevelLabel(sd.key, sliders[sd.key]),
    }));
  }, [sliders]);

  return (
    <div className={cn("flex items-center gap-1.5 mt-1 flex-wrap", dimmed && "opacity-60")}>
      {skillCount > 0 && (
        <Badge variant="default" className="text-xs gap-1 px-1.5 py-0">
          <Zap className="h-2.5 w-2.5" />
          {skillCount} skill{skillCount !== 1 ? "s" : ""}
        </Badge>
      )}
      {sliderTags.map((tag) => (
        <Badge
          key={tag.name}
          variant="warning"
          className="text-xs px-1.5 py-0"
          title={`${tag.name}: ${tag.label}`}
        >
          {tag.name} {tag.label}
        </Badge>
      ))}
      {hasBehavior && (
        <Badge variant="info" className="text-xs px-1.5 py-0">
          Comportamento
        </Badge>
      )}
    </div>
  );
}
