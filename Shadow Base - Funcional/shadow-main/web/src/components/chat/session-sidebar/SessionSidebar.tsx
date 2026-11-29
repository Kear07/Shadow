"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/store/chatStore";
import { usePlansStore } from "@/store/plansStore";
import { useFlagsStore } from "@/store/flagsStore";
import { useSettingsStore } from "@/store/settingsStore";
import { FLAGS } from "@/lib/flag-keys";
import { getConversationLabels } from "@/lib/conversation-labels";
import { RefreshCw, MessageSquare, Bot, Map as MapIcon, Settings, PanelLeftClose, PanelLeft, Plus, Activity, Play, Plug2, GitBranch, FolderPlus, Trash2, ChevronRight, ChevronsDownUp, Timer } from "lucide-react";
import { openSettings } from "@/lib/settings-events";
import { Button, IconButton, NavIconButton, SearchInput, EmptyState, SidebarFooter, SidebarGroupHeader, IconStrip, Tooltip, Input, ToolbarHeader } from "@/design-system";

import { AgentHeaderActions } from "./AgentHeaderActions";
import { SessionItem } from "./SessionItem";
import { ActionPopover } from "./ActionPopover";
import { PlansTabContent } from "./PlansTabContent";
import { AgentsTabContent } from "./AgentsTabContent";
import { NotificationsTabContent } from "./NotificationsTabContent";
import { CronjobsTabContent } from "./CronjobsTabContent";
import { UserAvatarButton } from "./UserAvatarButton";
import { ConnectorsTabContent } from "./ConnectorsTabContent";
import { useSidebarWidthResize, useListHeightResize } from "./useSidebarResize";
import { ICON_STRIP_WIDTH, CONTENT_PANEL_MIN_WIDTH } from "./constants";
import { usePopover } from "./usePopover";
import { useSessionActions, useSidebarInit } from "./useSessionActions";
import { useSessionData } from "./useSessionData";
import { useConversationFolders } from "./useConversationFolders";

type SidebarTabKey = 'agents' | 'sessions' | 'plans' | 'workflows' | 'notifications' | 'connectors' | 'cronjobs';
type SidebarTabItem = { key: SidebarTabKey; label: string; icon: typeof Bot };

const STATIC_TABS: SidebarTabItem[] = [
  { key: "agents", label: "Agentes", icon: Bot },
  { key: "sessions", label: "Sessões", icon: MessageSquare },
  { key: "plans", label: "Planos", icon: MapIcon },
];

/** Build sidebar tab items based on feature flags */
function buildSidebarTabs(
  showWorkflow: boolean, showHeartbeat: boolean,
  showConnectors: boolean, showCronjobs: boolean, sessionsLabel?: string,
): SidebarTabItem[] {
  const items: SidebarTabItem[] = [...STATIC_TABS];
  // Override sessions tab label when conversations flag provides a custom label
  if (sessionsLabel) {
    const sessionsTab = items.find((t) => t.key === "sessions");
    if (sessionsTab) sessionsTab.label = sessionsLabel;
  }
  if (showWorkflow) items.push({ key: "workflows", label: "Workflows", icon: GitBranch });
  if (showHeartbeat) items.push({ key: "notifications", label: "Monitoramento Heartbeat", icon: Activity });
  if (showCronjobs) items.push({ key: "cronjobs", label: "Tarefas Agendadas", icon: Timer });
  if (showConnectors) items.push({ key: "connectors", label: "Conectores", icon: Plug2 });
  return items;
}

/** Tabs that skip opening the sidebar when clicked */
const FULLSCREEN_TABS = new Set(["workflows"]);

/** Toggle a value in a Set immutably */
function toggleSetValue<T>(set: Set<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

/** Auto-expand agent updater — merges new agent IDs into expanded set */
function mergeExpandedAgents(allIds: string[], setExpandedAgents: React.Dispatch<React.SetStateAction<Set<string>>>): void {
  setExpandedAgents((prev) => {
    const next = new Set(prev);
    let changed = false;
    for (const id of allIds) {
      if (!next.has(id)) { next.add(id); changed = true; }
    }
    return changed ? next : prev;
  });
}

/** Build fingerprint for childSessionsMap — only structural changes trigger re-renders */
function buildChildSessionsFingerprint(map: Record<string, Record<string, { status?: string; completedAt?: number | string }>>): string {
  const parts: string[] = [];
  for (const parentId of Object.keys(map)) {
    const children = map[parentId];
    for (const childId of Object.keys(children)) {
      const c = children[childId];
      parts.push(`${parentId}:${childId}:${c.status ?? ""}:${c.completedAt ?? ""}`);
    }
  }
  return parts.join("|");
}

/** Redirect to "agents" tab when a feature flag turns off while user is on that tab */
function useFallbackTab<T extends string>(
  flagEnabled: boolean, currentTab: T, tabKey: T,
  setSidebarTab: (tab: T) => void,
) {
  useEffect(() => {
    if (!flagEnabled && currentTab === tabKey) setSidebarTab("agents" as T);
  }, [flagEnabled, currentTab, tabKey, setSidebarTab]);
}

/** Footer content for sessions tab — extracted to reduce SessionSidebar CC */
function SessionsFooter({ searchQuery, sortedCount, totalCount, busyCount, questionCount, errorCount, singularLabel, pluralLabel }: {
  searchQuery: string; sortedCount: number; totalCount: number;
  busyCount: number; questionCount: number; errorCount: number;
  singularLabel?: string; pluralLabel?: string;
}) {
  const singular = singularLabel ?? "sessão";
  const plural = pluralLabel ?? "sessões";
  if (searchQuery.trim()) {
    return <>{sortedCount} de {totalCount} {totalCount === 1 ? singular : plural}</>;
  }
  return (
    <>
      {totalCount} {totalCount === 1 ? singular : plural}
      {busyCount > 0 && (
        <span className="ml-1.5 text-primary">· {busyCount} ativa{busyCount === 1 ? "" : "s"}</span>
      )}
      {questionCount > 0 && (
        <span className="ml-1.5 text-warning">· {questionCount} aguardando</span>
      )}
      {errorCount > 0 && (
        <span className="ml-1.5 text-destructive">· {errorCount} com erro</span>
      )}
    </>
  );
}

/** Header action buttons per sidebar tab — extracted to reduce SessionSidebar complexity */
function SidebarHeaderActions({ sidebarTab, createNewSession, fetchPlans, plansLoading, conversationsEnabled, onCollapseAll, onCreateFolder, newLabel }: {
  sidebarTab: string; createNewSession: () => void;
  fetchPlans: () => void; plansLoading: boolean;
  conversationsEnabled?: boolean; onCollapseAll?: () => void; onCreateFolder?: () => void; newLabel?: string;
}) {
  switch (sidebarTab) {
    case "agents": return <AgentHeaderActions />;
    case "sessions": return (
      <>
        {conversationsEnabled && onCollapseAll && (
          <Tooltip content="Recolher todas">
            <IconButton size="sm" onClick={onCollapseAll} className="text-muted-foreground/50 hover:text-foreground" aria-label="Recolher todas" data-testid="collapse-all-btn">
              <ChevronsDownUp className="h-3.5 w-3.5" />
            </IconButton>
          </Tooltip>
        )}
        {conversationsEnabled && onCreateFolder && (
          <Tooltip content="Nova pasta">
            <IconButton size="sm" onClick={onCreateFolder} className="text-muted-foreground/50 hover:text-foreground" aria-label="Nova pasta" data-testid="new-folder-btn">
              <FolderPlus className="h-3.5 w-3.5" />
            </IconButton>
          </Tooltip>
        )}
        <IconButton data-testid="new-session-btn" onClick={createNewSession} size="sm" title={newLabel ?? "Nova sessão"}><Plus className="h-3.5 w-3.5" /></IconButton>
      </>
    );
    case "plans": return <IconButton onClick={fetchPlans} disabled={plansLoading} size="sm" title="Recarregar planos"><RefreshCw className={cn("h-3.5 w-3.5", plansLoading && "animate-spin")} /></IconButton>;
    case "notifications": return (
      <>
        <IconButton onClick={() => globalThis.dispatchEvent(new Event("heartbeat-refresh"))} size="sm" title="Recarregar"><RefreshCw className="h-3.5 w-3.5" /></IconButton>
        <IconButton onClick={() => globalThis.dispatchEvent(new Event("heartbeat-run"))} size="sm" title="Executar agora"><Play className="h-3.5 w-3.5" /></IconButton>
        <IconButton onClick={() => openSettings("heartbeat")} size="sm" title="Configurações do Heartbeat"><Settings className="h-3.5 w-3.5" /></IconButton>
      </>
    );
    case "cronjobs": return (
      <>
        <IconButton onClick={() => globalThis.dispatchEvent(new Event("cronjob-refresh"))} size="sm" title="Recarregar"><RefreshCw className="h-3.5 w-3.5" /></IconButton>
        <IconButton onClick={() => globalThis.dispatchEvent(new Event("cronjob-create"))} size="sm" title="Novo Cronjob"><Plus className="h-3.5 w-3.5" /></IconButton>
      </>
    );
    case "connectors": return <IconButton onClick={() => openSettings("connectors")} size="sm" title="Gerenciar conectores"><Plus className="h-3.5 w-3.5" /></IconButton>;
    default: return null;
  }
}

/**
 * Sidebar lateral esquerda de sessões de chat.
 *
 * Funcionalidades:
 * - Tab "Agentes": agent cards com status rings, sessões aninhadas, expand/collapse
 * - Tab "Sessões": sessões normais (sem agent) com bg-primary/10 no item ativo
 * - Tab "Planos": lista de planos (plan mode)
 * - Indicadores de status por sessão (error, question, busy, active, idle)
 * - Timestamps relativos ("agora", "5m", "2h", "3d")
 * - Busca por título/nome (case-insensitive)
 * - Renomear sessão via duplo-clique
 * - Compactar sessão (reduz tokens)
 * - Deletar sessão
 * - Animação: expand/collapse de sub-agents via grid-template-rows
 */
export function SessionSidebar() {
  const sessions = useChatStore(useShallow((s) => s.sessions));
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const sidebarOpen = useChatStore((s) => s.sidebarOpen);
  const sidebarTab = useChatStore((s) => s.sidebarTab);
  const setSidebarTab = useChatStore((s) => s.setSidebarTab);
  const toggleSidebar = useChatStore((s) => s.toggleSidebar);
  const switchSession = useChatStore((s) => s.switchSession);
  const busySessionIds = useChatStore(useShallow((s) => s.busySessionIds));
  const unreadSessionIds = useChatStore(useShallow((s) => s.unreadSessionIds));
  const questionSessionIds = useChatStore(useShallow((s) => s.questionSessionIds));
  const errorSessionIds = useChatStore(useShallow((s) => s.errorSessionIds));
  // O(1) lookups for session status in .map() iterations
  const busySet = useMemo(() => new Set(busySessionIds), [busySessionIds]);
  const questionSet = useMemo(() => new Set(questionSessionIds), [questionSessionIds]);
  const errorSet = useMemo(() => new Set(errorSessionIds), [errorSessionIds]);
  const unreadSet = useMemo(() => new Set(unreadSessionIds), [unreadSessionIds]);

  // Feature flag — oculta heartbeat quando desabilitada (rollout gradual via Houston)
  const showHeartbeat = useFlagsStore((s) => s.isEnabled(FLAGS.HEARTBEAT.key));
  // Feature flag — oculta conectores quando desabilitada (rollout gradual via Houston)
  const showConnectors = useFlagsStore((s) => s.isEnabled(FLAGS.CONNECTORS.key));
  const showWorkflow = useFlagsStore((s) => s.isEnabled(FLAGS.WORKFLOW.key));
  const showCronjobs = useFlagsStore((s) => s.isEnabled(FLAGS.CRONJOBS.key));
  // AGENTS_COMPACT_SIDEBAR flag removed — unified into single AgentsTabContent
  const conversationsEnabled = useFlagsStore((s) => s.isEnabled(FLAGS.CONVERSATIONS_MULTI_AGENT.key));
  const labels = useMemo(() => getConversationLabels(conversationsEnabled), [conversationsEnabled]);

  // Fallback: if a tab's flag turns off while user is on it, redirect to agents
  useFallbackTab(showConnectors, sidebarTab, "connectors", setSidebarTab);
  useFallbackTab(showCronjobs, sidebarTab, "cronjobs", setSidebarTab);

  const createNewSession = useChatStore((s) => s.createNewSession);

  // Build a stable fingerprint of childSessionsMap that only changes when
  // structural data changes (parent/child keys, status, completedAt).
  // Updates to unrelated fields (lastMessage, toolCount) don't trigger re-renders.
  // Subscribe to trigger re-render when child sessions structure changes.
  const _childSessionsFingerprint = useChatStore((s) => buildChildSessionsFingerprint(s.childSessionsMap));
  // Read the actual map non-reactively — re-renders are gated by the fingerprint above.
  const childSessionsMap = useChatStore.getState().childSessionsMap;

  // Plans state
  const plans = usePlansStore((s) => s.plans);
  const activePlan = usePlansStore((s) => s.activePlan);
  const plansLoading = usePlansStore((s) => s.loading);
  const newPlanId = usePlansStore((s) => s.newPlanId);
  const fetchPlans = usePlansStore((s) => s.fetchPlans);
  const openPlan = usePlansStore((s) => s.openPlan);
  const closePlan = usePlansStore((s) => s.closePlan);

  // Search state
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  // ─── Hooks ─────────────────────────────────────────────
  const { sidebarWidth, containerRef: sidebarContainerRef, handleWidthMouseDown } = useSidebarWidthResize();
  const { listHeightVh, setListHeightVh, handleHeightMouseDown } = useListHeightResize();

  const sessionActions = useSessionActions();
  const {
    isLoading,
    editingSessionId,
    editingTitle,
    compactingSessionId,
    confirmDeleteId,
    handleReload,
    requestDelete,
    confirmDelete,
    startRename,
    confirmRename,
    cancelRename,
    setEditingTitle,
    setEditingSessionId,
    setCompactingSessionId,
    compactSession,
  } = sessionActions;

  useSidebarInit(sidebarOpen, handleReload, setSearchQuery, setEditingSessionId);

  const sessionData = useSessionData(sessions, childSessionsMap, sidebarTab, searchQuery, activeSessionId);
  const {
    storeAgents,
    regularSessions,
    agentSessionsByAgentId,
    filteredAgents,
    sortedSessions,
    groupedSessions,
    expandedParents,
    childrenByParent,
    toggleExpanded,
    isSessionOrChildActive,
  } = sessionData;

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const conversationFolders = useConversationFolders();
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingFolderName, setEditingFolderName] = useState("");
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(() => new Set());
  const [bucketVisibleCounts, setBucketVisibleCounts] = useState<Record<string, number>>({});
  const ITEMS_PER_PAGE = 5;
  const sessionItemRefs = useRef<Map<string, HTMLElement>>(new Map());

  const setSessionItemRef = useCallback((sessionId: string, el: HTMLElement | null) => {
    if (el) sessionItemRefs.current.set(sessionId, el);
    else sessionItemRefs.current.delete(sessionId);
  }, []);

  const popover = usePopover(sessionItemRefs);
  const {
    popoverSessionId,
    popoverPos,
    popoverRef,
    popoverTimer,
    popoverCloseTimer,
    cancelPopover,
    cancelPopoverNow,
  } = popover;

  // Scroll container for agents tab (separate from sessions)
  const agentsScrollRef = useRef<HTMLDivElement>(null);

  // ─── Expand/collapse state for agent cards (lifted from AgentsTabContent
  //      so it persists across tab switches) ─────────────────────────────
  const agentSessionsExpanded = useSettingsStore((s) => s.agentSessionsExpanded);
  const [expandedAgents, setExpandedAgents] = useState<Set<string>>(() => new Set());

  // When setting is ON, auto-expand all agents as they load
  useEffect(() => {
    if (!agentSessionsExpanded) return;
    const allIds = storeAgents.filter((a) => !a.archived).map((a) => a.id);
    if (allIds.length === 0) return;
    mergeExpandedAgents(allIds, setExpandedAgents);
  }, [agentSessionsExpanded, storeAgents]);

  const toggleAgentExpanded = useCallback((agentId: string) => {
    setExpandedAgents((prev) => toggleSetValue(prev, agentId));
  }, []);


  const tabItems = useMemo(
    () => buildSidebarTabs(showWorkflow, showHeartbeat, showConnectors, showCronjobs, labels.tabLabel),
    [showWorkflow, showHeartbeat, showConnectors, showCronjobs, labels.tabLabel],
  );
  const SidebarIcon = sidebarOpen ? PanelLeftClose : PanelLeft;
  const sidebarTooltip = sidebarOpen ? "Recolher" : "Expandir";
  const sidebarAriaLabel = sidebarOpen ? "Recolher sidebar" : "Expandir sidebar";

  return (
    <div data-testid="session-sidebar" className="flex h-full">
      {/* ─── Icon strip vertical (L1) — sempre visível ─── */}
      <IconStrip
        data-tour="nav-strip"
        footer={
          <>
            <Tooltip content={sidebarTooltip} side="right">
              <NavIconButton
                onClick={toggleSidebar}
                aria-label={sidebarAriaLabel}
              >
                <SidebarIcon className="h-5 w-5" strokeWidth={1.75} />
              </NavIconButton>
            </Tooltip>
            <Tooltip content="Configurações" side="right">
              <NavIconButton
                onClick={() => openSettings()}
                aria-label="Configurações"
                data-tour="settings-btn"
              >
                <Settings className="h-5 w-5" strokeWidth={1.75} />
              </NavIconButton>
            </Tooltip>
            <UserAvatarButton />
          </>
        }
      >
        {tabItems.map((item) => {
          const Icon = item.icon;
          const isActive = sidebarTab === item.key;

          return (
            <Tooltip key={item.key} content={item.label} side="right">
              <NavIconButton
                data-testid={`sidebar-tab-${item.key}`}
                onClick={() => {
                  setSidebarTab(item.key);
                  if (FULLSCREEN_TABS.has(item.key)) return;
                  // Conversations flag ON + sessions tab: open most recent today's conversation, or create new
                  if (item.key === "sessions" && conversationsEnabled) {
                    // Ensure "recent" section starts expanded
                    setCollapsedSections((prev) => {
                      if (!prev.has("recent")) return prev;
                      const next = new Set(prev);
                      next.delete("recent");
                      return next;
                    });
                    const todaySession = sortedSessions.find((s) => {
                      const ts = s.updatedAt || s.createdAt;
                      const todayStart = new Date();
                      todayStart.setHours(0, 0, 0, 0);
                      return ts >= todayStart.getTime();
                    });
                    if (todaySession) {
                      switchSession(todaySession.id);
                    } else {
                      createNewSession();
                    }
                  }
                  if (!sidebarOpen) toggleSidebar();
                }}
                aria-label={item.label}
                active={isActive}
                panelOpen={sidebarOpen}
              >
                <Icon className="h-5 w-5" strokeWidth={1.75} />
              </NavIconButton>
            </Tooltip>
          );
        })}
      </IconStrip>

      {/* ─── Content panel (L2) — colapsável ─── */}
      <aside
        ref={sidebarContainerRef}
        className={cn(
          "relative h-full flex flex-col bg-background/95 z-20",
          "transition-[width,opacity,border-color] duration-300 ease-in-out overflow-hidden shrink-0",
          sidebarOpen && sidebarTab !== "workflows" ? "border-r border-border" : "!w-0 opacity-0",
        )}
        style={sidebarOpen && sidebarTab !== "workflows" ? { width: sidebarWidth - ICON_STRIP_WIDTH } : undefined}
      >
        {/* Resize handle — borda direita arrastável */}
        <div
          role="presentation"
          onMouseDown={handleWidthMouseDown}
          className={cn(
            "absolute top-0 right-0 w-1 h-full cursor-col-resize z-10",
            "hover:bg-primary/30 active:bg-primary/40 transition-colors",
          )}
        />

        {/* Conteúdo interno */}
        <div className="h-full flex flex-col min-h-0" style={{ minWidth: CONTENT_PANEL_MIN_WIDTH }}>
          {/* Header — título dinâmico + ações */}
          <ToolbarHeader
            trailing={
              <SidebarHeaderActions
                sidebarTab={sidebarTab}
                createNewSession={createNewSession}
                fetchPlans={fetchPlans}
                plansLoading={plansLoading}
                conversationsEnabled={conversationsEnabled}
                newLabel={labels.newLabel}
                onCollapseAll={conversationsEnabled ? () => {
                  const allBuckets = groupedSessions.map((g) => g.bucket);
                  setCollapsedSections(new Set([...allBuckets, "folders"]));
                  setBucketVisibleCounts({});
                } : undefined}
                onCreateFolder={conversationsEnabled ? () => {
                  conversationFolders.startCreatingFolder();
                  setCollapsedSections((prev) => { const next = new Set(prev); next.delete("folders"); return next; });
                } : undefined}
              />
            }
          >
            <h2 className="text-sm font-semibold text-foreground tracking-tight">
              {({ agents: "Agentes", sessions: labels.tabLabel, plans: "Planos", workflows: "Workflows", notifications: "Heartbeat", cronjobs: "Tarefas Agendadas", connectors: "Conectores" } as Record<string, string>)[sidebarTab]}
            </h2>
          </ToolbarHeader>

        {/* ─── Tab: Agentes ──────────────────────────────────────── */}
        {sidebarTab === "agents" && (
            <AgentsTabContent
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              searchInputRef={searchInputRef}
              listHeightVh={listHeightVh}
              handleHeightMouseDown={handleHeightMouseDown}
              filteredAgents={filteredAgents}
              agentSessionsByAgentId={agentSessionsByAgentId}
              storeAgents={storeAgents}
              scrollContainerRef={agentsScrollRef}
              isLoading={isLoading}
              handleReload={handleReload}
              expandedAgents={expandedAgents}
              onToggleAgentExpanded={toggleAgentExpanded}
            />
        )}
        {sidebarTab === "sessions" && (
          <>
            {/* ─── Tab: Sessões ──────────────────────────────────── */}
            {/* Barra de busca */}
            <div className="px-2 pt-2 pb-1 shrink-0">
              <SearchInput
                ref={searchInputRef}
                data-testid="sidebar-search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onClear={() => setSearchQuery("")}
                placeholder={labels.searchPlaceholder}
                compact
                ghost
              />
            </div>

            {/* Lista de sessões com scroll — altura dinâmica via drag */}
            <div
              ref={scrollContainerRef}
              className="overflow-y-auto overscroll-contain shrink-0 sidebar-scroll"
              style={{ maxHeight: `${listHeightVh * 100}vh` }}
              onDragOver={(e) => {
                // Allow drop outside folders (removes from folder)
                e.preventDefault();
                conversationFolders.setDragOverFolderId(null);
              }}
              onDrop={(e) => {
                const sessionId = e.dataTransfer.getData("text/session-id");
                if (sessionId) conversationFolders.removeFromFolder(sessionId);
                conversationFolders.setDragOverFolderId(null);
              }}
            >
              {sortedSessions.length === 0 ? (
                <EmptyState
                  icon={MessageSquare}
                  title={searchQuery.trim()
                    ? labels.emptySearchLabel
                    : labels.emptyLabel}
                  className="py-6"
                />
              ) : conversationsEnabled ? (
                <div className="px-2 py-1 space-y-1">
                  {/* Date-grouped sessions (exclude foldered ones) */}
                  {groupedSessions.map((group, groupIdx) => {
                    const sessions = conversationFolders.hasFolders
                      ? group.sessions.filter((s) => !conversationFolders.folderedSessionIds.has(s.id))
                      : group.sessions;
                    if (sessions.length === 0) return null;
                    const isSectionCollapsed = searchQuery.trim() ? false : collapsedSections.has(group.bucket);
                    return (
                    <div key={group.bucket}>
                      {/* Section header — all buckets collapsible */}
                      <SidebarGroupHeader
                        label={group.label}
                        count={sessions.length}
                        collapsed={isSectionCollapsed}
                        onClick={() => setCollapsedSections((prev) => {
                          const next = new Set(prev);
                          if (next.has(group.bucket)) next.delete(group.bucket);
                          else next.add(group.bucket);
                          return next;
                        })}
                        className="px-1 py-1"
                      />
                      {!isSectionCollapsed && (
                      <div className="space-y-0.5">
                        {(() => {
                          const limit = bucketVisibleCounts[group.bucket] ?? ITEMS_PER_PAGE;
                          const visible = sessions.slice(0, limit);
                          const remaining = sessions.length - limit;
                          return (
                            <>
                              {visible.map((s) => (
                          <div
                            key={s.id}
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData("text/session-id", s.id);
                              e.dataTransfer.effectAllowed = "move";
                            }}
                          >
                            <SessionItem
                              session={s}
                              storeAgents={storeAgents}
                              isActive={s.id === activeSessionId}
                              isActiveTree={isSessionOrChildActive(s.id)}
                              isBusy={busySet.has(s.id)}
                              hasError={errorSet.has(s.id)}
                              hasQuestion={questionSet.has(s.id)}
                              hasUnread={unreadSet.has(s.id)}
                              isEditing={editingSessionId === s.id}
                              editingTitle={editingTitle}
                              childCount={childrenByParent[s.id]?.length ?? 0}
                              isExpanded={expandedParents.has(s.id)}
                              confirmDeleteId={confirmDeleteId}
                              childSessions={childrenByParent[s.id] ?? []}
                              childSessionsMap={childSessionsMap}
                              busySessionIds={busySessionIds}
                              questionSessionIds={questionSessionIds}
                              errorSessionIds={errorSessionIds}
                              activeSessionId={activeSessionId}
                              folders={conversationFolders.folders}
                              onMoveToFolder={conversationFolders.addToFolder}
                              onRemoveFromFolder={conversationFolders.removeFromFolder}
                              onSwitchSession={switchSession}
                              onClosePlan={closePlan}
                              onToggleExpanded={toggleExpanded}
                              onStartRename={startRename}
                              onSetEditingTitle={setEditingTitle}
                              onConfirmRename={confirmRename}
                              onCancelRename={cancelRename}
                              onRequestDelete={requestDelete}
                              onConfirmDelete={confirmDelete}
                              onSetSessionItemRef={setSessionItemRef}
                            />
                          </div>
                        ))}
                              {remaining > 0 && (
                                <Button
                                  variant="ghost"
                                  onClick={() => setBucketVisibleCounts((prev) => ({
                                    ...prev,
                                    [group.bucket]: (prev[group.bucket] ?? ITEMS_PER_PAGE) + ITEMS_PER_PAGE,
                                  }))}
                                  className="w-full text-xs text-muted-foreground/40 hover:text-muted-foreground py-1 h-auto"
                                >
                                  Mostrar mais {Math.min(remaining, ITEMS_PER_PAGE)} de {remaining}
                                </Button>
                              )}
                            </>
                          );
                        })()}
                      </div>
                      )}
                    </div>
                  );})}

                </div>
              ) : (
                /* ─── Flat list (flag OFF — legacy) ─────────────── */
                <div className="px-2 space-y-0.5 py-1">
                  {sortedSessions.map((s) => (
                    <SessionItem
                      key={s.id}
                      session={s}
                      storeAgents={storeAgents}
                      isActive={s.id === activeSessionId}
                      isActiveTree={isSessionOrChildActive(s.id)}
                      isBusy={busySet.has(s.id)}
                      hasError={errorSet.has(s.id)}
                      hasQuestion={questionSet.has(s.id)}
                      hasUnread={unreadSet.has(s.id)}
                      isEditing={editingSessionId === s.id}
                      editingTitle={editingTitle}
                      childCount={childrenByParent[s.id]?.length ?? 0}
                      isExpanded={expandedParents.has(s.id)}
                      confirmDeleteId={confirmDeleteId}
                      childSessions={childrenByParent[s.id] ?? []}
                      childSessionsMap={childSessionsMap}
                      busySessionIds={busySessionIds}
                      questionSessionIds={questionSessionIds}
                      errorSessionIds={errorSessionIds}
                      activeSessionId={activeSessionId}
                      onSwitchSession={switchSession}
                      onClosePlan={closePlan}
                      onToggleExpanded={toggleExpanded}
                      onStartRename={startRename}
                      onSetEditingTitle={setEditingTitle}
                      onConfirmRename={confirmRename}
                      onCancelRename={cancelRename}
                      onRequestDelete={requestDelete}
                      onConfirmDelete={confirmDelete}
                      onSetSessionItemRef={setSessionItemRef}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* ─── Pastas (mesmo nível dos date buckets, scroll próprio) ─── */}
            {conversationsEnabled && (conversationFolders.hasFolders || conversationFolders.creatingFolder) && (
              !(searchQuery.trim() && conversationFolders.folders.every((f) =>
                !sortedSessions.some((s) => f.sessionIds.includes(s.id))
              )) && (
              <div
                className="flex-1 min-h-0 flex flex-col"
                onDragOver={(e) => { e.preventDefault(); conversationFolders.setDragOverFolderId(null); }}
                onDrop={(e) => {
                  const sessionId = e.dataTransfer.getData("text/session-id");
                  if (sessionId) conversationFolders.removeFromFolder(sessionId);
                  conversationFolders.setDragOverFolderId(null);
                }}
              >
                <div className="flex-1 overflow-y-auto overscroll-contain sidebar-scroll px-2 py-1 space-y-1">
                  {conversationFolders.creatingFolder && (
                    <div className="mb-1">
                      <Input
                        type="text"
                        placeholder="Nome da pasta"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            const val = (e.target as HTMLInputElement).value.trim();
                            if (val) conversationFolders.createFolder(val);
                            else conversationFolders.cancelCreatingFolder();
                          } else if (e.key === "Escape") {
                            conversationFolders.cancelCreatingFolder();
                          }
                        }}
                        onBlur={(e) => {
                          const val = e.target.value.trim();
                          if (val) conversationFolders.createFolder(val);
                          else conversationFolders.cancelCreatingFolder();
                        }}
                        variant="ghost"
                        className="w-full text-xs leading-tight px-1.5 py-1 rounded border border-primary/30 focus:border-primary/50 focus:ring-1 focus:ring-primary/20"
                        autoFocus
                      />
                    </div>
                  )}

                  {conversationFolders.folders.map((folder) => {
                    const folderSessions = sortedSessions.filter((s) => folder.sessionIds.includes(s.id));
                    const isCollapsed = conversationFolders.collapsedIds.has(folder.id);
                    const isDragOver = conversationFolders.dragOverFolderId === folder.id;
                    if (searchQuery.trim() && folderSessions.length === 0) return null;
                    return (
                      <div
                        key={folder.id}
                        className={cn(isDragOver && "bg-primary/10 ring-1 ring-primary/30 rounded-md")}
                        onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); conversationFolders.setDragOverFolderId(folder.id); }}
                        onDragLeave={() => conversationFolders.setDragOverFolderId(null)}
                        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); const sid = e.dataTransfer.getData("text/session-id"); if (sid) { conversationFolders.addToFolder(folder.id, sid); } conversationFolders.setDragOverFolderId(null); }}
                      >
                        <div className="group/folder relative flex items-center">
                          {editingFolderId === folder.id ? (
                            <Input type="text" value={editingFolderName} onChange={(e) => setEditingFolderName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { const t = editingFolderName.trim(); if (t) { conversationFolders.renameFolder(folder.id, t); } setEditingFolderId(null); } else if (e.key === "Escape") { setEditingFolderId(null); } }} onBlur={() => { const t = editingFolderName.trim(); if (t) { conversationFolders.renameFolder(folder.id, t); } setEditingFolderId(null); }} onClick={(e) => e.stopPropagation()} variant="ghost" className="w-full text-xs leading-tight px-1 py-0.5 rounded border border-primary/30 focus:border-primary/50 focus:ring-1 focus:ring-primary/20" autoFocus />
                          ) : (
                            <>
                              <SidebarGroupHeader label={folder.name} count={folderSessions.length} collapsed={isCollapsed} onClick={() => conversationFolders.toggleCollapsed(folder.id)} className="flex-1 px-1 py-1" />
                              <IconButton variant="ghost" size="xs" onClick={(e) => {
                                e.stopPropagation();
                                const count = sortedSessions.filter((s) => folder.sessionIds.includes(s.id)).length;
                                if (count > 0) {
                                  if (!window.confirm(`Esta pasta contém ${count} conversa${count === 1 ? "" : "s"}. As conversas serão desagrupadas.`)) {
                                    return;
                                  }
                                }
                                conversationFolders.deleteFolder(folder.id);
                              }} className="absolute right-0 opacity-0 group-hover/folder:opacity-100 text-muted-foreground/30 hover:text-destructive" aria-label="Remover pasta"><Trash2 className="h-2.5 w-2.5" /></IconButton>
                            </>
                          )}
                        </div>
                        {!isCollapsed && folderSessions.length > 0 && (
                          <div className="space-y-0.5">
                            {folderSessions.map((s) => (
                              <div key={s.id} draggable onDragStart={(e) => { e.dataTransfer.setData("text/session-id", s.id); e.dataTransfer.effectAllowed = "move"; }}>
                                <SessionItem session={s} storeAgents={storeAgents} isActive={s.id === activeSessionId} isActiveTree={isSessionOrChildActive(s.id)} isBusy={busySet.has(s.id)} hasError={errorSet.has(s.id)} hasQuestion={questionSet.has(s.id)} hasUnread={unreadSet.has(s.id)} isEditing={editingSessionId === s.id} editingTitle={editingTitle} childCount={childrenByParent[s.id]?.length ?? 0} isExpanded={expandedParents.has(s.id)} confirmDeleteId={confirmDeleteId} childSessions={childrenByParent[s.id] ?? []} childSessionsMap={childSessionsMap} busySessionIds={busySessionIds} questionSessionIds={questionSessionIds} errorSessionIds={errorSessionIds} activeSessionId={activeSessionId} folders={conversationFolders.folders} onMoveToFolder={conversationFolders.addToFolder} onRemoveFromFolder={conversationFolders.removeFromFolder} onSwitchSession={switchSession} onClosePlan={closePlan} onToggleExpanded={toggleExpanded} onStartRename={startRename} onSetEditingTitle={setEditingTitle} onConfirmRename={confirmRename} onCancelRename={cancelRename} onRequestDelete={requestDelete} onConfirmDelete={confirmDelete} onSetSessionItemRef={setSessionItemRef} />
                              </div>
                            ))}
                          </div>
                        )}
                        {!isCollapsed && folderSessions.length === 0 && !searchQuery.trim() && (
                          <p className="text-xs text-muted-foreground/30 px-5 py-1">Nenhuma conversa</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

            {/* Footer com contagem */}
            <SidebarFooter data-testid="sidebar-footer">
              <SessionsFooter
                searchQuery={searchQuery}
                sortedCount={sortedSessions.length}
                totalCount={regularSessions.length}
                busyCount={busySessionIds.length}
                questionCount={questionSessionIds.length}
                errorCount={errorSessionIds.length}
                singularLabel={labels.singular}
                pluralLabel={labels.plural}
              />
            </SidebarFooter>
          </>
        )}
        {sidebarTab === "notifications" && (
          <NotificationsTabContent />
        )}
        {sidebarTab === "cronjobs" && (
          <CronjobsTabContent />
        )}
        {sidebarTab === "plans" && (
          <PlansTabContent
            plans={plans}
            activePlan={activePlan}
            plansLoading={plansLoading}
            newPlanId={newPlanId}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onOpenPlan={openPlan}
            listHeightVh={listHeightVh}
            handleHeightMouseDown={handleHeightMouseDown}
          />
        )}
        {sidebarTab === "connectors" && (
          <ConnectorsTabContent />
        )}
      </div>

      {/* ─── Popover fixed de ações (via portal, escapa do overflow-hidden) ─── */}
      {popoverSessionId && popoverPos && (
        <ActionPopover
          popoverSessionId={popoverSessionId}
          popoverPos={popoverPos}
          popoverRef={popoverRef}
          popoverCloseTimer={popoverCloseTimer}
          popoverTimer={popoverTimer}
          confirmDeleteId={confirmDeleteId}
          compactingSessionId={compactingSessionId}
          sessions={sessions}
          onCancelPopover={cancelPopover}
          onCancelPopoverNow={cancelPopoverNow}
          onStartRename={startRename}
          onCompactSession={compactSession}
          onSetCompactingSessionId={setCompactingSessionId}
          onRequestDelete={requestDelete}
          onConfirmDelete={confirmDelete}
        />
      )}
    </aside>
    </div>
  );
}
