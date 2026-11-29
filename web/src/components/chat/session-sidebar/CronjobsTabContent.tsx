"use client";

import { useCallback, useEffect, useState } from "react";
import { useCronjobStore } from "@/store/cronjobStore";
import { useChatStore } from "@/store/chatStore";
import type { CronjobStatus, CronjobRun } from "@/lib/ghost-defaults";
import { cn } from "@/lib/utils";
import {
  Clock,
  Play,
  Pause,
  Trash2,
  ChevronDown,
  Plus,
  Pencil,
  MoreHorizontal,
} from "lucide-react";
import {
  Button,
  EmptyState,
  SidebarFooter,
  Spinner,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverItem,
  Divider,
} from "@/design-system";

// Stable empty array reference to avoid Zustand infinite re-render loop.
// `s.runs[id] ?? []` creates a new [] on every selector call when undefined,
// triggering "getSnapshot should be cached" error.
const EMPTY_RUNS: CronjobRun[] = [];

// ─── Schedule presets (human-readable) ─────────────────────────────

function humanizeSchedule(schedule: string): string {
  if (schedule.startsWith("@every ")) return `A cada ${schedule.slice(7)}`;

  const parts = schedule.split(" ");
  if (parts.length !== 5) return schedule;

  const [minute, hour, , , dow] = parts;

  const dowNames: Record<string, string> = {
    "0": "dom",
    "1": "seg",
    "2": "ter",
    "3": "qua",
    "4": "qui",
    "5": "sex",
    "6": "sáb",
    "*": "",
    "1-5": "dias úteis",
    "0,6": "fins de semana",
  };

  const time = `${hour?.padStart(2, "0")}:${minute?.padStart(2, "0")}`;

  if (minute?.startsWith("*/"))
    return `A cada ${minute.slice(2)}min`;
  if (hour?.startsWith("*/"))
    return `A cada ${hour.slice(2)}h`;

  if (dow === "*") return `Diário ${time}`;
  if (dow === "1-5") return `Úteis ${time}`;
  if (dow === "0,6") return `Fds ${time}`;

  const days = dow
    ?.split(",")
    .map((d) => dowNames[d] ?? d)
    .join(", ");
  return `${days} ${time}`;
}

function formatRelative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "agora";
  if (mins < 60) return `${mins}min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

function formatFuture(iso: string): string {
  const diff = new Date(iso).getTime() - Date.now();
  if (diff < 0) return "agora";
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "em breve";
  if (mins < 60) return `em ${mins}min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `em ${hours}h`;
  const days = Math.floor(hours / 24);
  return `em ${days}d`;
}

// Status dot color classes (no Badge, just inline dot + text)
const statusDotColor: Record<string, string> = {
  running:   "bg-info",
  completed: "bg-success",
  error:     "bg-destructive",
  timeout:   "bg-warning",
  skipped:   "bg-muted-foreground/40",
};

const statusLabel: Record<string, string> = {
  running:   "Executando",
  completed: "Concluído",
  error:     "Erro",
  timeout:   "Timeout",
  skipped:   "Pulado",
};

// ─── Run History Item ──────────────────────────────────────────────

function RunItem({ run }: Readonly<{ run: CronjobRun }>) {
  const dot = statusDotColor[run.status] ?? statusDotColor.skipped;
  const label = statusLabel[run.status] ?? "Pulado";
  const switchSession = useChatStore((s) => s.switchSession);
  const hasSession = run.sessionId && run.status === "completed";

  const handleClick = useCallback(() => {
    if (hasSession) {
      void switchSession(run.sessionId!);
    }
  }, [hasSession, run.sessionId, switchSession]);

  const sharedClassName = cn(
    "flex items-center gap-1.5 px-2.5 py-1 text-[11px] leading-tight", // ds-guardrail-ignore — sidebar compact item, matches SessionItem density
    hasSession && "cursor-pointer hover:bg-muted/50 transition-colors rounded",
  );

  const children = (
    <>
      <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", dot)} aria-hidden="true" />
      <span className="text-muted-foreground truncate">{label}</span>
      <span className="text-muted-foreground/50 shrink-0">{formatRelative(run.startedAt)}</span>
      {run.durationMs > 0 && (
        <span className="text-muted-foreground/40 tabular-nums shrink-0">
          {(run.durationMs / 1000).toFixed(1)}s
        </span>
      )}
      {run.resultSummary && (
        <span className="text-muted-foreground/50 truncate ml-auto">{run.resultSummary}</span>
      )}
    </>
  );

  if (hasSession) {
    return (
      <button // ds-guardrail-ignore — semantic button replacing div[role=button], no DS equivalent for list item wrapper
        type="button"
        onClick={handleClick}
        className={sharedClassName}
        aria-label="Abrir sessão"
      >
        {children}
      </button>
    );
  }

  return (
    <div className={sharedClassName}>
      {children}
    </div>
  );
}

// ─── Cronjob Card ──────────────────────────────────────────────────

function CronjobCard({
  job,
  onEdit,
  onToggle,
  onRun,
  onDelete,
}: Readonly<{
  job: CronjobStatus;
  onEdit: () => void;
  onToggle: () => void;
  onRun: () => void;
  onDelete: () => void;
}>) {
  const [expanded, setExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const runsOrUndef = useCronjobStore((s) => s.runs[job.id]);
  const runs = runsOrUndef ?? EMPTY_RUNS;
  const fetchRuns = useCronjobStore((s) => s.fetchRuns);

  const handleExpand = useCallback(() => {
    setExpanded((prev) => {
      if (!prev) void fetchRuns(job.id, 10);
      return !prev;
    });
  }, [fetchRuns, job.id]);

  const handleDeleteClick = useCallback(() => {
    if (confirmDelete) {
      onDelete();
      setConfirmDelete(false);
    } else {
      setConfirmDelete(true);
      setTimeout(() => setConfirmDelete(false), 3000);
    }
  }, [confirmDelete, onDelete]);

  // Resolve status dot for last run (collapsed view)
  const lastRunDot = job.lastRun ? statusDotColor[job.lastRun.status] ?? statusDotColor.skipped : null;

  return (
    <div
      className={cn(
        "group/card mx-1 mb-0.5 rounded-lg transition-colors duration-150",
        expanded
          ? "bg-card border border-border"
          : "border border-transparent hover:bg-muted/40",
      )}
    >
      {/* Header: single row */}
      <div className="flex items-center gap-1.5 px-2 py-1.5 min-h-[36px]">
        {/* Expand chevron */}
        <button // ds-guardrail-ignore — a11y-native expand toggle, no DS equivalent for icon-only chevron
          onClick={handleExpand}
          className={cn(
            "shrink-0 text-muted-foreground/50 hover:text-foreground",
            "transition-colors duration-150",
            "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded",
          )}
          aria-expanded={expanded}
          aria-label={expanded ? "Recolher histórico" : "Expandir histórico"}
        >
          <ChevronDown
            className={cn(
              "h-3 w-3 transition-transform duration-200",
              !expanded && "-rotate-90",
            )}
          />
        </button>

        {/* Name + meta */}
        <button type="button" className="min-w-0 flex-1 text-left bg-transparent border-none p-0" onClick={handleExpand}> {/* ds-guardrail-ignore — inline expand trigger, not a standalone action button */}
          {/* Line 1: emoji + name */}
          <div className="flex items-center gap-1 min-w-0">
            {job.agentEmoji && <span className="text-xs shrink-0">{job.agentEmoji}</span>}
            <span className={cn(
              "text-xs font-medium truncate leading-tight",
              job.enabled ? "text-foreground" : "text-muted-foreground",
            )}>
              {job.name}
            </span>
            {!job.enabled && (
              // ds-guardrail-ignore — inline badge, not section header
              <span className="text-[9px] text-muted-foreground/60 uppercase tracking-wider shrink-0">off</span>
            )}
          </div>
          {/* Line 2: schedule + next run */}
          <div className="flex items-center gap-1 mt-px min-w-0">
            <Clock className="h-2.5 w-2.5 text-muted-foreground/40 shrink-0" aria-hidden="true" />
            <span className="text-[11px] text-muted-foreground truncate">{humanizeSchedule(job.schedule)}</span>{/* ds-guardrail-ignore — sidebar compact metadata */}
            {job.nextRun && job.enabled && (
              <span className="text-[11px] text-muted-foreground/40 shrink-0">{/* ds-guardrail-ignore — sidebar compact metadata */}
                · {formatFuture(job.nextRun)}
              </span>
            )}
          </div>
        </button>

        {/* Status dot (collapsed) */}
        {lastRunDot && !expanded && (
          <span className={cn("h-2 w-2 rounded-full shrink-0", lastRunDot)} aria-label={`Último: ${statusLabel[job.lastRun!.status]}`} />
        )}

        {/* Actions (popover menu, like SessionItem) */}
        <div className="shrink-0 opacity-0 group-hover/card:opacity-100 focus-within:opacity-100 transition-opacity">
          <Popover placement="bottom-end" onOpenChange={(open) => { if (!open) setConfirmDelete(false); }}>
            {({ setOpen }) => (
              <>
                <PopoverTrigger asChild>
                  <button // ds-guardrail-ignore — PopoverTrigger child, must be raw element for asChild
                    type="button"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center justify-center h-6 w-6 rounded-md hover:bg-muted text-muted-foreground/50 hover:text-foreground cursor-pointer"
                    aria-label="Ações do cronjob"
                  >
                    <MoreHorizontal className="h-3.5 w-3.5" />
                  </button>
                </PopoverTrigger>
                <PopoverContent width="xs">
                  <PopoverItem
                    icon={<Pencil className="h-3.5 w-3.5" />}
                    label="Editar"
                    compact
                    onClick={() => { onEdit(); setOpen(false); }}
                  />
                  <PopoverItem
                    icon={<Play className="h-3.5 w-3.5" />}
                    label="Executar agora"
                    compact
                    onClick={() => { onRun(); setOpen(false); }}
                  />
                  <PopoverItem
                    icon={<Pause className="h-3.5 w-3.5" />}
                    label={job.enabled ? "Pausar" : "Ativar"}
                    compact
                    onClick={() => { onToggle(); setOpen(false); }}
                  />
                  <Divider className="mx-2 my-0.5" />
                  {confirmDelete ? (
                    <div className="flex items-center gap-1 px-3 py-1.5">
                      <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); handleDeleteClick(); setOpen(false); }} className="px-2 py-0.5 rounded text-xs font-medium bg-destructive/15 text-destructive hover:bg-destructive/25 h-auto">Confirmar</Button>
                      <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); setConfirmDelete(false); }} className="px-2 py-0.5 rounded text-xs text-muted-foreground hover:text-foreground hover:bg-muted h-auto">Não</Button>
                    </div>
                  ) : (
                    <PopoverItem
                      icon={<Trash2 className="h-3.5 w-3.5" />}
                      label="Excluir"
                      variant="destructive"
                      compact
                      onClick={() => setConfirmDelete(true)}
                    />
                  )}
                </PopoverContent>
              </>
            )}
          </Popover>
        </div>
      </div>

      {/* Expanded: run history */}
      <div
        className="grid transition-[grid-template-rows] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
        style={{ gridTemplateRows: expanded ? "1fr" : "0fr" }}
      >
        <div className="overflow-hidden">
          <div className={cn(
            "border-t border-border/50 bg-muted/20 rounded-b-lg",
            "transition-opacity duration-150",
            expanded ? "opacity-100" : "opacity-0",
          )}>
            {runs.length === 0 ? (
              <p className="px-2.5 py-2 text-[11px] text-muted-foreground/50 text-center">{/* ds-guardrail-ignore — sidebar empty state, matches density */}
                Nenhuma execução ainda
              </p>
            ) : (
              <div className="py-0.5">
                {runs.map((r) => <RunItem key={r.id} run={r} />)}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Main Tab Content ──────────────────────────────────────────────

export function CronjobsTabContent() {
  const cronjobs = useCronjobStore((s) => s.cronjobs);
  const loading = useCronjobStore((s) => s.loading);
  const fetchCronjobs = useCronjobStore((s) => s.fetchCronjobs);
  const updateCronjob = useCronjobStore((s) => s.updateCronjob);
  const deleteCronjob = useCronjobStore((s) => s.deleteCronjob);
  const triggerRun = useCronjobStore((s) => s.triggerRun);

  useEffect(() => {
    void fetchCronjobs();
  }, [fetchCronjobs]);

  // Listen for SSE refresh events
  useEffect(() => {
    const handler = () => void fetchCronjobs();
    globalThis.addEventListener("cronjob-refresh", handler);
    return () => globalThis.removeEventListener("cronjob-refresh", handler);
  }, [fetchCronjobs]);

  const handleEdit = useCallback(
    (job: CronjobStatus) => {
      globalThis.dispatchEvent(new CustomEvent("cronjob-edit", { detail: job }));
    },
    [],
  );

  const handleToggle = useCallback(
    (job: CronjobStatus) => {
      void updateCronjob(job.id, { enabled: !job.enabled });
    },
    [updateCronjob],
  );

  const handleDelete = useCallback(
    (id: string) => {
      void deleteCronjob(id);
    },
    [deleteCronjob],
  );

  const handleRun = useCallback(
    (id: string) => {
      void triggerRun(id);
    },
    [triggerRun],
  );

  if (loading && cronjobs.length === 0) {
    return (
      <div className="flex items-center justify-center h-32">
        <Spinner size={16} />
      </div>
    );
  }

  if (cronjobs.length === 0) {
    return (
      <EmptyState
        icon={Clock}
        title="Nenhum cronjob configurado"
        description="Crie uma tarefa agendada para que um agente execute automaticamente."
        className="py-12 px-6"
        action={
          <Button
            onClick={() => globalThis.dispatchEvent(new Event("cronjob-create"))}
            variant="ghost"
            size="sm"
            className="mt-1 text-xs text-primary hover:text-primary/80 font-medium h-auto"
          >
            <Plus className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
            Novo Cronjob
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="overflow-y-auto flex-1 min-h-0 sidebar-scroll pt-1">
        {cronjobs.map((job) => (
          <CronjobCard
            key={job.id}
            job={job}
            onEdit={() => handleEdit(job)}
            onToggle={() => handleToggle(job)}
            onRun={() => handleRun(job.id)}
            onDelete={() => handleDelete(job.id)}
          />
        ))}
      </div>

      <SidebarFooter>
        {cronjobs.length} {cronjobs.length === 1 ? "cronjob" : "cronjobs"}
      </SidebarFooter>
    </div>
  );
}
