"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/store/chatStore";
import { rebuildSessionsMap } from "@/store/chat/types";
import { useAgentStore } from "@/store/agentStore";
import { useToastStore } from "@/store/toastStore";
import { downloadAgentAsMarkdown } from "@/lib/agentMarkdown";
import { Sparkles, ArrowDownToLine, Pin } from "lucide-react";
import { useOffscreenPause } from "@/hooks/useOffscreenPause";
import {
  Button,
  SearchInput,
  EmptyState,
  SidebarFooter,
  SidebarGroupHeader,
  Divider,
} from "@/design-system";
import { AgentSection } from "./AgentSection";
import type { CustomAgent, SessionListItem } from "@shadow/shared";

/* ── Props ─────────────────────────────────────────────────────────── */

interface AgentsTabContentProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  listHeightVh: number;
  handleHeightMouseDown: (e: React.MouseEvent) => void;
  filteredAgents: CustomAgent[];
  agentSessionsByAgentId: Record<string, SessionListItem[]>;
  storeAgents: CustomAgent[];
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  isLoading: boolean;
  handleReload: () => Promise<void>;
  expandedAgents: Set<string>;
  onToggleAgentExpanded: (agentId: string) => void;
}

/* ── Component ─────────────────────────────────────────────────────── */

/**
 * Agents tab — orchestrator.
 *
 * Handles: search, pinning, legacy sync, expand state, and store subscriptions.
 * Renders each agent via `AgentSection` which composes DS primitives.
 */
export function AgentsTabContent({
  searchQuery,
  onSearchChange,
  searchInputRef,
  filteredAgents,
  agentSessionsByAgentId,
  storeAgents,
  scrollContainerRef,
  expandedAgents,
  onToggleAgentExpanded,
}: Readonly<AgentsTabContentProps>) {
  // ─── Store subscriptions ────────────────────────────────────────
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const busySessionIds = useChatStore(useShallow((s) => s.busySessionIds));
  const questionSessionIds = useChatStore(useShallow((s) => s.questionSessionIds));
  const errorSessionIds = useChatStore(useShallow((s) => s.errorSessionIds));
  const unreadSessionIds = useChatStore(useShallow((s) => s.unreadSessionIds));
  const switchSession = useChatStore((s) => s.switchSession);
  const setViewingAgent = useChatStore((s) => s.setViewingAgent);
  const loadSessions = useChatStore((s) => s.loadSessions);
  const viewingAgentId = useChatStore((s) => s.viewingAgentId);
  const deleteSession = useChatStore((s) => s.deleteSession);

  const busySet = useMemo(() => new Set(busySessionIds), [busySessionIds]);
  const questionSet = useMemo(() => new Set(questionSessionIds), [questionSessionIds]);
  const errorSet = useMemo(() => new Set(errorSessionIds), [errorSessionIds]);
  const unreadSet = useMemo(() => new Set(unreadSessionIds), [unreadSessionIds]);

  useOffscreenPause(scrollContainerRef, '[data-testid^="agent-card-"]');

  const closePlanAction = useCallback(() => {
    void import("@/store/plansStore").then(({ usePlansStore }) => {
      usePlansStore.getState().closePlan();
    });
  }, []);

  // ─── Pinned agents (persisted in localStorage) ─────────────────
  const [pinnedAgentIds, setPinnedAgentIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    try {
      const raw = localStorage.getItem("agents-pinned-list");
      if (raw) setPinnedAgentIds(new Set(JSON.parse(raw)));
    } catch {}
  }, []);

  const toggleAgentPinned = useCallback((agentId: string) => {
    setPinnedAgentIds((prev) => {
      const next = new Set(prev);
      if (next.has(agentId)) next.delete(agentId);
      else next.add(agentId);
      try { localStorage.setItem("agents-pinned-list", JSON.stringify([...next])); } catch {}
      return next;
    });
  }, []);

  // ─── 3-state click model ────────────────────────────────────────
  const handleAgentClick = useCallback((agent: CustomAgent, sessions: SessionListItem[]) => {
    if (sessions.length === 0) {
      closePlanAction();
      setViewingAgent(agent.id);
      return;
    }

    const isExpanded = expandedAgents.has(agent.id);
    const hasActiveSession = activeSessionId != null && sessions.some((s) => s.id === activeSessionId);

    if (isExpanded && hasActiveSession) {
      onToggleAgentExpanded(agent.id);
    } else if (isExpanded) {
      closePlanAction();
      void switchSession(sessions[0].id);
    } else if (hasActiveSession) {
      onToggleAgentExpanded(agent.id);
    } else {
      const lastSession = sessions[0];
      if (lastSession) {
        closePlanAction();
        void switchSession(lastSession.id);
      }
    }
  }, [expandedAgents, activeSessionId, onToggleAgentExpanded, closePlanAction, switchSession, setViewingAgent]);

  // ─── Session rename ─────────────────────────────────────────────
  const handleRename = useCallback(async (sessionId: string, title: string) => {
    const { getActiveBridge } = await import("@/store/providerStore");
    const bridge = getActiveBridge();
    if (bridge) {
      bridge.sessions.rename(sessionId, title).catch((err: unknown) => {
        console.warn("[AgentsTab] Rename error:", err);
      });
    }
    useChatStore.setState((state) => {
      const newSessions = state.sessions.map((s) =>
        s.id === sessionId ? { ...s, title } : s,
      );
      return { sessions: newSessions, sessionsMap: rebuildSessionsMap(newSessions) };
    });
  }, []);

  // ─── Session switch ─────────────────────────────────────────────
  const handleSwitchSession = useCallback((sessionId: string) => {
    closePlanAction();
    void switchSession(sessionId);
  }, [closePlanAction, switchSession]);

  // ─── Agent actions ──────────────────────────────────────────────
  const createAgent = useAgentStore((s) => s.createAgent);
  const deleteAgent = useAgentStore((s) => s.deleteAgent);

  const handleNewConversation = useCallback((agentId: string) => {
    closePlanAction();
    setViewingAgent(agentId);
  }, [closePlanAction, setViewingAgent]);

  const handleEditAgent = useCallback((agentId: string) => {
    useAgentStore.getState().setEditingAgent(agentId);
    useChatStore.getState().setCreatingAgent(true);
  }, []);

  const handleDuplicate = useCallback(async (agent: CustomAgent) => {
    try {
      await createAgent({
        name: `${agent.name} (cópia)`,
        role: agent.role,
        emoji: agent.emoji,
        avatar: agent.avatar,
        tone: agent.tone,
        behavior: agent.behavior,
        skillSlugs: agent.skillSlugs,
      });
      useToastStore.getState().addToast({ type: "success", message: `Agente "${agent.name}" duplicado` });
    } catch {
      useToastStore.getState().addToast({ type: "error", message: "Falha ao duplicar agente" });
    }
  }, [createAgent]);

  const handleExport = useCallback((agent: CustomAgent) => {
    downloadAgentAsMarkdown(agent);
  }, []);

  const handleDelete = useCallback(async (agentId: string) => {
    try {
      await deleteAgent(agentId);
    } catch {
      useToastStore.getState().addToast({ type: "error", message: "Falha ao deletar agente" });
    }
  }, [deleteAgent]);

  // ─── Legacy agent detection ─────────────────────────────────────
  const [hasLegacyAgents, setHasLegacyAgents] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("shadow-agents");
      if (!raw) { setHasLegacyAgents(false); return; }
      const parsed = JSON.parse(raw);
      const agents = parsed?.state?.agents;
      setHasLegacyAgents(Array.isArray(agents) && agents.length > 0);
    } catch {
      setHasLegacyAgents(false);
    }
  }, [storeAgents]);

  const handleSyncLegacyAgents = useCallback(async () => {
    setIsSyncing(true);
    try {
      const agentStore = useAgentStore.getState();
      await agentStore.migrateLocalAgents();
      await agentStore.fetchAgents();
      await loadSessions();
      setHasLegacyAgents(false);
      useToastStore.getState().addToast({ type: "success", message: "Agentes sincronizados com sucesso!" });
    } catch (err) {
      console.error("[AgentsTab] Legacy sync failed:", err);
      useToastStore.getState().addToast({ type: "error", message: "Falha ao sincronizar agentes. Tente novamente." });
    } finally {
      setIsSyncing(false);
    }
  }, [loadSessions]);

  // ─── Split pinned / unpinned ────────────────────────────────────
  const pinned = useMemo(() => filteredAgents.filter((a) => pinnedAgentIds.has(a.id)), [filteredAgents, pinnedAgentIds]);
  const unpinned = useMemo(() => filteredAgents.filter((a) => !pinnedAgentIds.has(a.id)), [filteredAgents, pinnedAgentIds]);
  const [pinnedCollapsed, setPinnedCollapsed] = useState(false);

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Search bar */}
      <div className="px-2 pt-2 pb-1 shrink-0">
        <SearchInput
          ref={searchInputRef}
          data-testid="agents-search"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          onClear={() => onSearchChange('')}
          placeholder="Buscar agentes..."
          compact
          ghost
        />
      </div>

      {/* Legacy sync banner */}
      {hasLegacyAgents && (
        <div className="px-2 pb-1 shrink-0">
          <Button
            onClick={handleSyncLegacyAgents}
            disabled={isSyncing}
            variant="ghost"
            size="sm"
            className={cn(
              "flex items-center gap-1.5 w-full px-2 py-1 rounded-lg text-xs h-auto",
              "bg-warning/10 text-warning hover:bg-warning/20",
            )}
          >
            <ArrowDownToLine className={cn("h-3 w-3", isSyncing && "animate-pulse")} />
            <span>{isSyncing ? "Sincronizando..." : "Sincronizar agentes do localStorage"}</span>
          </Button>
        </div>
      )}

      {/* Agents list */}
      <div
        ref={scrollContainerRef}
        className="overflow-y-auto flex-1 min-h-0 sidebar-scroll"
      >
        {filteredAgents.length === 0 ? (
          <EmptyState
            icon={Sparkles}
            title={searchQuery.trim()
              ? "Nenhum agente encontrado para esta busca."
              : "Nenhum agente criado ainda."}
            className="py-6 px-4"
            action={!searchQuery.trim() ? (
              <Button
                onClick={() => {
                  useChatStore.setState({
                    creatingAgent: false,
                    viewingAgentId: null,
                    activeSessionId: null,
                    messages: [],
                    sidebarTab: "agents",
                    isStreaming: false,
                    streamingMessage: null,
                    pendingCount: 0,
                    isLoading: false,
                  });
                }}
                variant="ghost"
                size="sm"
                className="mt-2 text-xs text-primary hover:text-primary/80 font-medium h-auto"
              >
                + Criar primeiro agente
              </Button>
            ) : undefined}
          />
        ) : (
          <div className="px-2 py-1 space-y-1">
            {pinned.length > 0 && (
              <>
                <SidebarGroupHeader
                  label="Fixados"
                  count={pinned.length}
                  collapsed={pinnedCollapsed}
                  onClick={() => setPinnedCollapsed((v) => !v)}
                  icon={<Pin className="h-2.5 w-2.5" />}
                  className="px-1 py-1"
                />
                {!pinnedCollapsed && pinned.map((agent) => (
                  <AgentSection
                    key={agent.id}
                    agent={agent}
                    sessions={agentSessionsByAgentId[agent.id] || []}
                    isExpanded={expandedAgents.has(agent.id)}
                    isPinned
                    busySet={busySet}
                    questionSet={questionSet}
                    errorSet={errorSet}
                    unreadSet={unreadSet}
                    activeSessionId={activeSessionId}
                    viewingAgentId={viewingAgentId}
                    onAgentClick={handleAgentClick}
                    onToggleExpanded={onToggleAgentExpanded}
                    onTogglePinned={toggleAgentPinned}
                    onSwitchSession={handleSwitchSession}
                    onNewConversation={handleNewConversation}
                    onEditAgent={handleEditAgent}
                    onDuplicate={handleDuplicate}
                    onExport={handleExport}
                    onDelete={handleDelete}
                    onRename={handleRename}
                    onDeleteSession={deleteSession}
                  />
                ))}
                {unpinned.length > 0 && <Divider className="mx-1 my-1.5" />}
              </>
            )}
            {unpinned.map((agent) => (
              <AgentSection
                key={agent.id}
                agent={agent}
                sessions={agentSessionsByAgentId[agent.id] || []}
                isExpanded={expandedAgents.has(agent.id)}
                isPinned={false}
                busySet={busySet}
                questionSet={questionSet}
                errorSet={errorSet}
                unreadSet={unreadSet}
                activeSessionId={activeSessionId}
                viewingAgentId={viewingAgentId}
                onAgentClick={handleAgentClick}
                onToggleExpanded={onToggleAgentExpanded}
                onTogglePinned={toggleAgentPinned}
                onSwitchSession={handleSwitchSession}
                onNewConversation={handleNewConversation}
                onEditAgent={handleEditAgent}
                onDuplicate={handleDuplicate}
                onExport={handleExport}
                onDelete={handleDelete}
                onRename={handleRename}
                onDeleteSession={deleteSession}
              />
            ))}
          </div>
        )}
      </div>

      {/* Footer */}
      <SidebarFooter>
        {(() => {
          const total = storeAgents.filter((a) => !a.archived).length;
          if (searchQuery.trim()) {
            return <>{filteredAgents.length} de {total} {total !== 1 ? "agentes" : "agente"}</>;
          }
          return <>{total} {total !== 1 ? "agentes" : "agente"}</>;
        })()}
      </SidebarFooter>
    </div>
  );
}
