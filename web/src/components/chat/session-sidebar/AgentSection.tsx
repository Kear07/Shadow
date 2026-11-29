"use client";

import { memo, useCallback, useRef, useState, useEffect, useMemo, type MouseEvent } from "react";
import { cn } from "@/lib/utils";
import { getAgentAvatarFromAgent } from "@/lib/agentAvatars";
import { useFlipAnimation } from "@/hooks/useFlipAnimation";
import { formatRelativeTimeCompact, type StatusFlags } from "./utils";
import { PulsingDots } from "../PulsingDots";
import {
  AgentCard,
  AgentCardAvatar,
  IconButton,
  Button,
  Input,
  Pressable,
  SessionRow,
  resolveSessionStatusVariant,
  StatusDot,
  BusySpinner,
  Divider,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverItem,
  Tooltip,
} from "@/design-system";
import {
  ChevronRight,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Trash2,
  Copy,
  Download,
  Pin,
} from "lucide-react";
import type { CustomAgent, SessionListItem } from "@shadow/shared";

/* ── Types ─────────────────────────────────────────────────────────── */

export interface AgentSectionProps {
  agent: CustomAgent;
  sessions: SessionListItem[];
  isExpanded: boolean;
  isPinned: boolean;
  /** Status sets — passed down to avoid re-subscribing per agent */
  busySet: Set<string>;
  questionSet: Set<string>;
  errorSet: Set<string>;
  unreadSet: Set<string>;
  activeSessionId: string | null;
  viewingAgentId: string | null;
  /** Callbacks */
  onAgentClick: (agent: CustomAgent, sessions: SessionListItem[]) => void;
  onToggleExpanded: (agentId: string) => void;
  onTogglePinned: (agentId: string) => void;
  onSwitchSession: (sessionId: string) => void;
  onNewConversation: (agentId: string) => void;
  onEditAgent: (agentId: string) => void;
  onDuplicate: (agent: CustomAgent) => void;
  onExport: (agent: CustomAgent) => void;
  onDelete: (agentId: string) => void;
  onRename: (sessionId: string, title: string) => void;
  onDeleteSession: (sessionId: string) => void;
}

/* ── Constants ─────────────────────────────────────────────────────── */

/** Max sessions visible before scroll kicks in */
const MAX_VISIBLE_SESSIONS = 4;

/* ── Status helpers ────────────────────────────────────────────────── */

function resolveAgentStatus(
  sessions: SessionListItem[],
  busySet: Set<string>,
  questionSet: Set<string>,
  errorSet: Set<string>,
  unreadSet: Set<string>,
): StatusFlags {
  return {
    error: sessions.some((s) => errorSet.has(s.id)),
    question: sessions.some((s) => questionSet.has(s.id)),
    busy: sessions.some((s) => busySet.has(s.id)),
    unread: sessions.some((s) => unreadSet.has(s.id)),
  };
}

function statusToRing(flags: StatusFlags): "none" | "error" | "warning" | "active" | "busy" {
  if (flags.error) return "error";
  if (flags.question) return "warning";
  if (flags.busy) return "busy";
  return "none";
}

function statusToDotColor(flags: StatusFlags): "error" | "warning" | "primary" | "success" | "idle" {
  if (flags.error) return "error";
  if (flags.question) return "warning";
  if (flags.busy) return "primary";
  if (flags.unread) return "success";
  return "idle";
}

/** Trailing actions for a session row: rename + delete (or delete confirmation) */
function SessionTrailing({ sessionId, isConfirmingDelete, startRename, requestDelete, doDelete, title }: Readonly<{
  sessionId: string; isConfirmingDelete: boolean; startRename: (id: string, title: string) => void;
  requestDelete: (id: string) => void; doDelete: (id: string) => void; title: string;
}>) {
  if (isConfirmingDelete) {
    return (
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="sm" className="px-1.5 py-0.5 rounded text-xs font-medium bg-destructive/15 text-destructive hover:bg-destructive/25 h-auto" onClick={(e) => { e.stopPropagation(); doDelete(sessionId); }}>Apagar</Button>
        <Button variant="ghost" size="sm" className="px-1 py-0.5 rounded text-xs text-muted-foreground hover:text-foreground hover:bg-muted h-auto" onClick={(e) => { e.stopPropagation(); }}>Não</Button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-0.5">
      <IconButton size="xs" variant="ghost" onClick={(e) => { e.stopPropagation(); startRename(sessionId, title); }} aria-label="Renomear">
        <Pencil className="h-3 w-3" />
      </IconButton>
      <IconButton size="xs" variant="destructive" onClick={(e) => { e.stopPropagation(); requestDelete(sessionId); }} title="Deletar">
        <Trash2 className="h-3 w-3" />
      </IconButton>
    </div>
  );
}


function resolveStatusLabel(hasError: boolean, hasQuestion: boolean, isBusy: boolean, isActive: boolean, hasUnread: boolean): string | null {
  if (hasError) return "erro";
  if (hasQuestion) return "aguardando";
  if (isBusy) return "working";
  if (isActive) return "ativa";
  if (hasUnread) return "nova resposta";
  return null;
}

/** Renders a single session row in the agent section */
function AgentSessionItem({ session, activeSessionId, busySet, questionSet, errorSet, unreadSet, editingSessionId, editingTitle, setEditingTitle, editInputRef, confirmRenameAction, cancelRename, confirmDeleteId, startRename, requestDelete, doDelete, onSwitchSession }: Readonly<{
  session: SessionListItem; activeSessionId: string | null;
  busySet: Set<string>; questionSet: Set<string>; errorSet: Set<string>; unreadSet: Set<string>;
  editingSessionId: string | null; editingTitle: string; setEditingTitle: (v: string) => void;
  editInputRef: React.RefObject<HTMLInputElement | null>; confirmRenameAction: () => void; cancelRename: () => void;
  confirmDeleteId: string | null; startRename: (id: string, title: string) => void;
  requestDelete: (id: string) => void; doDelete: (id: string) => void;
  onSwitchSession: (id: string) => void;
}>) {
  const isActive = session.id === activeSessionId;
  const isBusy = busySet.has(session.id);
  const hasQuestion = questionSet.has(session.id);
  const hasUnread = unreadSet.has(session.id);
  const hasError = errorSet.has(session.id);

  const sessionStatus = resolveSessionStatusVariant({ hasError, hasQuestion, isBusy, isActive, hasUnread });
  const statusLabel = resolveStatusLabel(hasError, hasQuestion, isBusy, isActive, hasUnread);

  // Inline rename mode
  if (editingSessionId === session.id) {
    return (
      <div key={session.id} data-flip-key={session.id} className="flex items-center gap-2 px-3 py-1">
        <Input
          ref={editInputRef} type="text" value={editingTitle}
          onChange={(e) => setEditingTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); confirmRenameAction(); } else if (e.key === "Escape") { e.preventDefault(); cancelRename(); } }}
          onBlur={confirmRenameAction} onClick={(e) => e.stopPropagation()}
          className="flex-1 min-w-0 text-xs px-1.5 py-0.5 rounded h-auto"
        />
      </div>
    );
  }

  const timeStr = formatRelativeTimeCompact(session.updatedAt || session.createdAt);
  const sessionTitle = (
    <span className="flex items-center gap-1 w-full">
      <span className="truncate">{session.title?.trim() || "Nova conversa"}</span>
      <span className="shrink-0 ml-auto text-muted-foreground/40 font-normal">{timeStr}</span>
    </span>
  );

  let sessionMeta: React.ReactNode = undefined;
  if (statusLabel) {
    sessionMeta = statusLabel === "working" ? <span>trabalhando<PulsingDots /></span> : statusLabel;
  }

  const sessionTrailing = (
    <SessionTrailing
      sessionId={session.id}
      isConfirmingDelete={confirmDeleteId === session.id}
      startRename={startRename}
      requestDelete={requestDelete}
      doDelete={doDelete}
      title={session.title}
    />
  );

  return (
    <div key={session.id} data-flip-key={session.id} className="first:pt-1 last:pb-1">
      <SessionRow
        title={sessionTitle} meta={sessionMeta} status={sessionStatus} active={isActive}
        trailing={sessionTrailing} trailingVisible={confirmDeleteId === session.id}
        onClick={(e) => {
          onSwitchSession(session.id);
          (e.currentTarget as HTMLElement).scrollIntoView({ block: "nearest", behavior: "smooth" });
        }}
        onDoubleClick={(e) => { e.stopPropagation(); startRename(session.id, session.title); }}
        className="min-w-0"
      />
    </div>
  );
}

/* ── AgentTrailingActions ─────────────────────────────────────────── */

function AgentTrailingActions({ agentId, isPinned, menuOpen, setMenuOpen, confirmDelete, setConfirmDelete, onNewConversation, onTogglePinned, onEditAgent, onDuplicate, onExport, onDelete }: Readonly<{
  agentId: string; isPinned: boolean; menuOpen: boolean; setMenuOpen: (v: boolean) => void;
  confirmDelete: boolean; setConfirmDelete: (v: boolean) => void;
  onNewConversation: (id: string) => void; onTogglePinned: (id: string) => void;
  onEditAgent: (id: string) => void; onDuplicate: () => void; onExport: () => void; onDelete: () => void;
}>) {
  const chevronTriggerProps = {
    onClick: (e: MouseEvent) => e.stopPropagation(),
    size: "sm" as const,
    variant: "ghost" as const,
    tabIndex: menuOpen ? 0 : -1,
    "aria-hidden": !menuOpen,
    "aria-label": "Opções do agente",
  };

  const chevronVisibleClass = "bg-muted text-foreground opacity-100 pointer-events-auto";
  const chevronHiddenClass = "text-muted-foreground/50 hover:text-foreground opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto";

  const menuContent = (
    <PopoverContent width="xs">
      <PopoverItem icon={<MessageSquarePlus className="h-3.5 w-3.5" />} label="Nova conversa" compact onClick={() => { onNewConversation(agentId); setMenuOpen(false); }} />
      <PopoverItem icon={<Pin className={cn("h-3.5 w-3.5", isPinned && "text-primary fill-current")} />} label={isPinned ? "Desafixar" : "Fixar no topo"} compact onClick={() => { onTogglePinned(agentId); setMenuOpen(false); }} />
      <Divider className="mx-2 my-0.5" />
      <PopoverItem icon={<Pencil className="h-3.5 w-3.5" />} label="Editar agente" compact onClick={() => { onEditAgent(agentId); setMenuOpen(false); }} />
      <PopoverItem icon={<Copy className="h-3.5 w-3.5" />} label="Duplicar" compact onClick={() => { onDuplicate(); setMenuOpen(false); }} />
      <PopoverItem icon={<Download className="h-3.5 w-3.5" />} label="Exportar" compact onClick={() => { onExport(); setMenuOpen(false); }} />
      <Divider className="mx-2 my-0.5" />
      {confirmDelete ? (
        <div className="flex items-center gap-1 px-3 py-1.5">
          <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); onDelete(); setMenuOpen(false); }} className="px-2 py-0.5 rounded text-xs font-medium bg-destructive/15 text-destructive hover:bg-destructive/25 h-auto">Deletar</Button>
          <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); setConfirmDelete(false); }} className="px-2 py-0.5 rounded text-xs text-muted-foreground hover:text-foreground hover:bg-muted h-auto">Não</Button>
        </div>
      ) : (
        <PopoverItem icon={<Trash2 className="h-3.5 w-3.5" />} label="Deletar" variant="destructive" compact onClick={() => setConfirmDelete(true)} />
      )}
    </PopoverContent>
  );

  return (
    <div className="flex items-center gap-0.5">
      {isPinned ? (
        <PinnedSlot
          chevronTriggerProps={chevronTriggerProps} menuOpen={menuOpen}
          chevronVisibleClass={chevronVisibleClass} chevronHiddenClass={chevronHiddenClass}
          menuContent={menuContent} agentId={agentId} onTogglePinned={onTogglePinned}
        />
      ) : (
        <Popover open={menuOpen} onOpenChange={(v) => { setMenuOpen(v); if (!v) setConfirmDelete(false); }}>
          <PopoverTrigger asChild>
            <IconButton {...chevronTriggerProps} className={cn("transition-opacity duration-150", menuOpen ? chevronVisibleClass : chevronHiddenClass)}>
              <ChevronDown className="h-4 w-4" />
            </IconButton>
          </PopoverTrigger>
          {menuContent}
        </Popover>
      )}
      <Tooltip content="Nova conversa" side="left" delay={200}>
        <IconButton
          onClick={(e) => { e.stopPropagation(); onNewConversation(agentId); }}
          size="sm" variant="ghost"
          className="text-muted-foreground/50 hover:text-foreground transition-opacity duration-150"
          aria-label="Nova conversa"
        >
          <MessageSquarePlus className="h-4 w-4" />
        </IconButton>
      </Tooltip>
    </div>
  );
}

/** Pin icon swaps to chevron on hover — extracted to reduce complexity */
function PinnedSlot({ chevronTriggerProps, menuOpen, chevronVisibleClass, chevronHiddenClass, menuContent, agentId, onTogglePinned }: Readonly<{
  chevronTriggerProps: Record<string, unknown>; menuOpen: boolean;
  chevronVisibleClass: string; chevronHiddenClass: string;
  menuContent: React.ReactNode; agentId: string; onTogglePinned: (id: string) => void;
}>) {
  return (
    <div className="relative h-6 w-6">
      <IconButton
        onClick={(e) => { e.stopPropagation(); onTogglePinned(agentId); }}
        size="sm" variant="ghost"
        className={cn(
          "absolute inset-0 text-primary/50 hover:text-primary transition-opacity duration-150",
          menuOpen ? "opacity-0" : "group-hover:opacity-0",
        )}
        aria-label="Desafixar" title="Desafixar"
      >
        <Pin className="h-4 w-4 fill-current" />
      </IconButton>
      <Popover>
        <PopoverTrigger asChild>
          <IconButton {...chevronTriggerProps} className={cn("absolute inset-0 transition-opacity duration-150", menuOpen ? chevronVisibleClass : chevronHiddenClass)}>
            <ChevronDown className="h-4 w-4" />
          </IconButton>
        </PopoverTrigger>
        {menuContent}
      </Popover>
    </div>
  );
}

/* ── CollapsibleSessionList ────────────────────────────────────── */

function CollapsibleSessionList({ isExpanded, sessions, sessionListRef, isShowingAll, measuredMaxH, canScrollUp, canScrollDown, activeSessionId, busySet, questionSet, errorSet, unreadSet, editingSessionId, editingTitle, setEditingTitle, editInputRef, confirmRenameAction, cancelRename, confirmDeleteId, startRename, requestDelete, doDelete, onSwitchSession, needsShowMore, visibleCount, handleShowMore, handleShowLess, agentId }: Readonly<{
  isExpanded: boolean; sessions: SessionListItem[]; sessionListRef: React.RefObject<HTMLDivElement | null>;
  isShowingAll: boolean; measuredMaxH: number | null; canScrollUp: boolean; canScrollDown: boolean;
  activeSessionId: string | null; busySet: Set<string>; questionSet: Set<string>; errorSet: Set<string>; unreadSet: Set<string>;
  editingSessionId: string | null; editingTitle: string; setEditingTitle: (v: string) => void;
  editInputRef: React.RefObject<HTMLInputElement | null>; confirmRenameAction: () => void; cancelRename: () => void;
  confirmDeleteId: string | null; startRename: (id: string, title: string) => void;
  requestDelete: (id: string) => void; doDelete: (id: string) => void; onSwitchSession: (id: string) => void;
  needsShowMore: boolean; visibleCount: number; handleShowMore: (e: MouseEvent) => void; handleShowLess: (e: MouseEvent) => void;
  agentId: string;
}>) {
  return (
    <div
      className="grid transition-[grid-template-rows] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
      style={{ gridTemplateRows: isExpanded ? "1fr" : "0fr" }}
    >
      <div className="overflow-hidden">
        <div className="py-0.5 transition-opacity duration-200" style={{ opacity: isExpanded ? 1 : 0 }}>
          <div className="relative">
            <div className={cn("pointer-events-none absolute top-0 left-0 right-0 h-6 z-[1]", "bg-gradient-to-b from-[var(--color-background)] to-transparent", "transition-opacity duration-200", canScrollUp ? "opacity-100" : "opacity-0")} />
            <div
              ref={sessionListRef}
              className={cn("flex flex-col min-w-0 pl-3 transition-[max-height] duration-200", !isShowingAll && "overflow-y-auto overscroll-contain sidebar-scroll")}
              style={{ maxHeight: isShowingAll || measuredMaxH == null ? "none" : `${measuredMaxH}px` }}
            >
              {sessions.map((session) => (
                <AgentSessionItem
                  key={session.id} session={session} activeSessionId={activeSessionId}
                  busySet={busySet} questionSet={questionSet} errorSet={errorSet} unreadSet={unreadSet}
                  editingSessionId={editingSessionId} editingTitle={editingTitle} setEditingTitle={setEditingTitle}
                  editInputRef={editInputRef} confirmRenameAction={confirmRenameAction} cancelRename={cancelRename}
                  confirmDeleteId={confirmDeleteId} startRename={startRename} requestDelete={requestDelete}
                  doDelete={doDelete} onSwitchSession={onSwitchSession}
                />
              ))}
            </div>
            <div className={cn("pointer-events-none absolute bottom-0 left-0 right-0 h-6 z-[1]", "bg-gradient-to-t from-[var(--color-background)] to-transparent", "transition-opacity duration-200", canScrollDown ? "opacity-100" : "opacity-0")} />
          </div>
          {(needsShowMore || visibleCount > MAX_VISIBLE_SESSIONS) && (
            <div className="flex items-center gap-1 mt-0.5">
              {needsShowMore && (
                <Button data-testid={`agent-show-more-${agentId}`} variant="ghost" size="sm" className="flex items-center gap-1 px-2 py-0.5 rounded-md text-xs text-muted-foreground hover:text-foreground hover:bg-muted/50 h-auto justify-start font-normal flex-1" onClick={handleShowMore}>
                  <ChevronDown className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                  <span>Mostrar mais ({sessions.length - visibleCount})</span>
                </Button>
              )}
              {visibleCount > MAX_VISIBLE_SESSIONS && (
                <Button data-testid={`agent-collapse-${agentId}`} variant="ghost" size="sm" className="flex items-center gap-1 px-2 py-0.5 rounded-md text-xs text-muted-foreground hover:text-foreground hover:bg-muted/50 h-auto justify-start font-normal" onClick={handleShowLess}>
                  <ChevronUp className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                  <span>Recolher</span>
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ── AgentSection ──────────────────────────────────────────────────── */

/**
 * A single agent card + expandable session list.
 *
 * Feature component — composes DS primitives (AgentCard, AgentCardAvatar,
 * SessionRow, Popover) with business logic (status, rename, delete, pin).
 * Memoized to skip re-renders when sibling agents change.
 */
export const AgentSection = memo(function AgentSection({
  agent,
  sessions,
  isExpanded,
  isPinned,
  busySet,
  questionSet,
  errorSet,
  unreadSet,
  activeSessionId,
  viewingAgentId,
  onAgentClick,
  onToggleExpanded,
  onTogglePinned,
  onSwitchSession,
  onNewConversation,
  onEditAgent,
  onDuplicate,
  onExport,
  onDelete,
  onRename,
  onDeleteSession,
}: AgentSectionProps) {
  const hasActiveSessions = activeSessionId != null && sessions.some((s) => s.id === activeSessionId);
  const isViewing = viewingAgentId === agent.id;
  const avatarUrl = getAgentAvatarFromAgent(agent);
  const agentFlags = resolveAgentStatus(sessions, busySet, questionSet, errorSet, unreadSet);
  const hasAnyStatus = agentFlags.error || agentFlags.question || agentFlags.busy || agentFlags.unread;

  // ── Scrollable session list with dynamic height ──
  const [visibleCount, setVisibleCount] = useState(MAX_VISIBLE_SESSIONS);
  const needsShowMore = sessions.length > visibleCount;
  const isShowingAll = visibleCount >= sessions.length;
  const sessionListRef = useRef<HTMLDivElement>(null);
  const [measuredMaxH, setMeasuredMaxH] = useState<number | null>(null);
  const [canScrollDown, setCanScrollDown] = useState(false);
  const [canScrollUp, setCanScrollUp] = useState(false);

  // Measure the combined height of the first N visible children so scroll
  // always shows exactly `visibleCount` rows.
  // A ResizeObserver re-measures when rows change height (meta appears/disappears).
  useEffect(() => {
    const el = sessionListRef.current;
    if (isShowingAll || !el) {
      setMeasuredMaxH(null);
      return;
    }

    const count = Math.min(visibleCount, el.children.length);

    const measure = () => {
      let h = 0;
      for (let i = 0; i < count; i++) {
        h += (el.children[i] as HTMLElement).offsetHeight;
      }
      setMeasuredMaxH(h);
    };

    measure();

    const ro = new ResizeObserver(measure);
    for (let i = 0; i < count; i++) {
      ro.observe(el.children[i]);
    }

    return () => ro.disconnect();
  }, [isShowingAll, visibleCount, sessions.length, isExpanded]);

  // Track scroll edges — drives top/bottom fade overlays
  useEffect(() => {
    const el = sessionListRef.current;
    if (isShowingAll || !el) {
      setCanScrollDown(false);
      setCanScrollUp(false);
      return;
    }

    const check = () => {
      setCanScrollDown(el.scrollHeight - el.scrollTop - el.clientHeight > 1);
      setCanScrollUp(el.scrollTop > 1);
    };

    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);

    return () => {
      el.removeEventListener("scroll", check);
      ro.disconnect();
    };
  }, [isShowingAll, sessions.length, isExpanded]);

  const handleShowMore = useCallback((e: MouseEvent) => {
    e.stopPropagation();
    setVisibleCount((prev) => {
      const next = prev + MAX_VISIBLE_SESSIONS;
      return next >= sessions.length ? sessions.length : next;
    });
  }, [sessions.length]);

  const handleShowLess = useCallback((e: MouseEvent) => {
    e.stopPropagation();
    setVisibleCount(MAX_VISIBLE_SESSIONS);
    // Scroll back to top when collapsing
    sessionListRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  // ── FLIP reorder animation ──
  const sessionKeys = useMemo(() => sessions.map((s) => s.id), [sessions]);
  useFlipAnimation(sessionListRef, sessionKeys);

  // ── Context menu ──
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // ── Inline rename ──
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const editInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingSessionId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingSessionId]);

  const startRename = useCallback((sessionId: string, currentTitle: string) => {
    setEditingSessionId(sessionId);
    setEditingTitle(currentTitle);
  }, []);

  const confirmRenameAction = useCallback(() => {
    if (!editingSessionId) return;
    const trimmed = editingTitle.trim();
    if (trimmed) onRename(editingSessionId, trimmed);
    setEditingSessionId(null);
    setEditingTitle("");
  }, [editingSessionId, editingTitle, onRename]);

  const cancelRename = useCallback(() => {
    setEditingSessionId(null);
    setEditingTitle("");
  }, []);

  // ── Delete confirmation ──
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const confirmDeleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const requestDelete = useCallback((sessionId: string) => {
    setConfirmDeleteId(sessionId);
    if (confirmDeleteTimerRef.current) clearTimeout(confirmDeleteTimerRef.current);
    confirmDeleteTimerRef.current = setTimeout(() => setConfirmDeleteId(null), 3000);
  }, []);

  const doDelete = useCallback((sessionId: string) => {
    onDeleteSession(sessionId);
    setConfirmDeleteId(null);
    if (confirmDeleteTimerRef.current) clearTimeout(confirmDeleteTimerRef.current);
  }, [onDeleteSession]);

  // ── Avatar (DS AgentCardAvatar) ──
  const avatarNode = (
    <AgentCardAvatar
      src={avatarUrl}
      emoji={agent.emoji}
      name={agent.name}
      status={statusToRing(agentFlags)}
      statusDot={hasAnyStatus ? (
        <StatusDot
          color={statusToDotColor(agentFlags)}
          size="lg"
          className="border-2 border-[var(--color-background)]"
        />
      ) : undefined}
      size="2.25rem"
    />
  );

  // ── Subtitle: role or spinner when busy · 📨 2 ▸ ──
  const subtitle = (
    <span className="flex items-center gap-1">
      {agentFlags.busy ? (
        <BusySpinner size={10} />
      ) : (
        <span className="truncate">{agent.role}</span>
      )}
      {sessions.length > 0 && (
        <Pressable
          className="inline-flex items-center gap-0.5 shrink-0 text-foreground hover:text-primary transition-colors cursor-pointer"
          onClick={(e: MouseEvent<HTMLElement>) => { e.stopPropagation(); onToggleExpanded(agent.id); }}
          title={`${sessions.length} ${sessions.length !== 1 ? "sessões" : "sessão"}`}
        >
          · <MessageSquare className="h-2.5 w-2.5" /> {sessions.length}
          <ChevronRight className={cn("h-2.5 w-2.5 transition-transform duration-200", isExpanded && "rotate-90")} />
        </Pressable>
      )}
    </span>
  );

  // ── Trailing: [pin/chevron swap] + new session (always visible) ──
  const trailing = (
    <AgentTrailingActions
      agentId={agent.id}
      isPinned={isPinned}
      menuOpen={menuOpen}
      setMenuOpen={setMenuOpen}
      confirmDelete={confirmDelete}
      setConfirmDelete={setConfirmDelete}
      onNewConversation={onNewConversation}
      onTogglePinned={onTogglePinned}
      onEditAgent={onEditAgent}
      onDuplicate={() => onDuplicate(agent)}
      onExport={() => onExport(agent)}
      onDelete={() => onDelete(agent.id)}
    />
  );

  return (
    <div data-testid={`agent-card-${agent.id}`}>
      {/* ── Agent header ── */}
      <AgentCard
        avatar={avatarNode}
        name={agent.name}
        subtitle={subtitle}
        trailing={trailing}
        active={hasActiveSessions}
        viewing={isViewing}
        onClick={() => onAgentClick(agent, sessions)}
        onContextMenu={(e) => { e.preventDefault(); setMenuOpen((v) => !v); }}
        data-testid={`agent-card-${agent.id}`}
      />

      {/* ── Session list — collapsible ── */}
      {sessions.length > 0 && (
        <CollapsibleSessionList
          isExpanded={isExpanded} sessions={sessions} sessionListRef={sessionListRef}
          isShowingAll={isShowingAll} measuredMaxH={measuredMaxH}
          canScrollUp={canScrollUp} canScrollDown={canScrollDown}
          activeSessionId={activeSessionId} busySet={busySet} questionSet={questionSet}
          errorSet={errorSet} unreadSet={unreadSet} editingSessionId={editingSessionId}
          editingTitle={editingTitle} setEditingTitle={setEditingTitle}
          editInputRef={editInputRef} confirmRenameAction={confirmRenameAction}
          cancelRename={cancelRename} confirmDeleteId={confirmDeleteId} startRename={startRename}
          requestDelete={requestDelete} doDelete={doDelete} onSwitchSession={onSwitchSession}
          needsShowMore={needsShowMore} visibleCount={visibleCount}
          handleShowMore={handleShowMore} handleShowLess={handleShowLess} agentId={agent.id}
        />
      )}
    </div>
  );
});
