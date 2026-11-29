"use client";

import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import {
  Activity,
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  HelpCircle,
  Info,
  Plus,
  RefreshCw,
  Settings,
  SkipForward,
  Trash2,
  X,
} from "lucide-react";
import { useGhostConfigStore } from "@/store/ghostConfigStore";
import { openSettings as openSettingsEvent } from "@/lib/settings-events";
import { Button, EmptyState, IconButton, Input, SectionHeader, Spinner } from "@/design-system";
import type {
  ChecklistItem,
  HeartbeatRun,
  HeartbeatStatus,
} from "@/lib/ghost-defaults";
import { GHOST_URL } from "@/lib/ghost-url";

/**
 * Conteúdo da tab "Heartbeat" na sidebar.
 *
 * Superfície principal do Heartbeat:
 * - Checklist editável (o que o agente verifica)
 * - Histórico compacto (o que aconteceu)
 * - Footer com status (próxima execução)
 *
 * Se heartbeat desabilitado → empty state com CTA pra Settings.
 */
export function NotificationsTabContent() {
  const config = useGhostConfigStore((s) => s.config);
  const heartbeatConfig = config?.heartbeat;
  const isEnabled = heartbeatConfig?.enabled ?? false;

  if (isEnabled) {
    return <HeartbeatContent />;
  }

  return <DisabledState />;
}

// ─── Estado Desabilitado ─────────────────────────────────────────

function DisabledState() {
  const [reason, setReason] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${GHOST_URL}/heartbeat/status`)
      .then((r) => (r.ok ? r.json() : null))
      .then((st: HeartbeatStatus | null) => {
        setReason(st?.disabledReason ?? null);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="flex flex-col h-full">
      {/* Disclaimer + banner sempre visíveis no topo */}
      <div className="shrink-0">
        <HeartbeatDisclaimer />

        {reason === "confused-auto-disable" && (
          <div className="mx-3 mt-2 flex items-start gap-2 px-2.5 py-2 rounded-lg bg-warning/10 border border-warning/30">
            <HelpCircle className="h-3.5 w-3.5 text-warning shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-warning">
                Desligado automaticamente
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                3 execuções seguidas não encontraram itens válidos no checklist.
                Revise seus itens e reative nas configurações.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Empty state genérico */}
      <div className="flex-1 flex items-center justify-center">
        <EmptyState
          icon={Activity}
          title="Heartbeat desativado"
          description="O agente pode verificar periodicamente um checklist que você define e alertar quando algo precisa de atenção."
          className="px-6"
          action={
            <Button
              onClick={() => openSettingsEvent("heartbeat")}
              variant="ghost"
              size="sm"
              className="flex items-center gap-1.5 text-xs font-medium text-primary hover:text-primary/80 h-auto"
            >
              <Settings className="h-3.5 w-3.5" />
              Ativar nas Configurações
            </Button>
          }
        />
      </div>
    </div>
  );
}

// ─── Conteúdo Principal (habilitado) ─────────────────────────────

function HeartbeatContent() {
  const config = useGhostConfigStore((s) => s.config);
  const heartbeatConfig = config?.heartbeat;

  const [status, setStatus] = useState<HeartbeatStatus | null>(null);
  const [history, setHistory] = useState<HeartbeatRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [alertsOnly, setAlertsOnly] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [st, hist] = await Promise.all([
        fetch(`${GHOST_URL}/heartbeat/status`).then((r) =>
          r.ok ? r.json() : null,
        ),
        fetch(`${GHOST_URL}/heartbeat/history?limit=20`).then((r) =>
          r.ok ? r.json() : [],
        ),
      ]);
      setStatus(st);
      setHistory(hist ?? []);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  const runNow = useCallback(async () => {
    try {
      await fetch(`${GHOST_URL}/heartbeat/run`, { method: "POST" });
      // SSE heartbeat.started/completed controla o estado da UI
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Re-busca quando a config do heartbeat muda (ex: intervalo, modelo, edição de checklist em Settings)
  const configFingerprint = JSON.stringify(heartbeatConfig ?? {});
  useEffect(() => {
    void refresh();
  }, [configFingerprint, refresh]);

  // Escuta eventos dos botões do header da sidebar + ciclo de vida SSE
  useEffect(() => {
    const onRefresh = () => {
      setRunning(false);
      void refresh();
    };
    const onRun = () => void runNow();
    const onStarted = () => setRunning(true);
    globalThis.addEventListener("heartbeat-refresh", onRefresh);
    globalThis.addEventListener("heartbeat-run", onRun);
    globalThis.addEventListener("heartbeat-started", onStarted);
    return () => {
      globalThis.removeEventListener("heartbeat-refresh", onRefresh);
      globalThis.removeEventListener("heartbeat-run", onRun);
      globalThis.removeEventListener("heartbeat-started", onStarted);
    };
  }, [refresh, runNow]);

  const checklist = status?.checklist ?? [];
  const filteredHistory = alertsOnly
    ? history.filter((r) => r.result === "alerted")
    : history;
  const visibleHistory = showAllHistory
    ? filteredHistory
    : filteredHistory.slice(0, 5);

  // Calcula totais de tokens para tooltip informativo
  const tokenTotals = history.reduce(
    (acc, run) => ({
      input: acc.input + (run.tokensInput ?? 0),
      output: acc.output + (run.tokensOutput ?? 0),
      cached: acc.cached + (run.cacheReadTokens ?? 0),
    }),
    { input: 0, output: 0, cached: 0 },
  );

  return (
    <div className="flex flex-col h-full">
      {loading && !status ? (
        <div className="flex items-center justify-center py-12">
          <RefreshCw className="h-4 w-4 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          {/* Indicador de execução */}
          {running && (
            <div className="mx-3 mt-2 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-primary/15 border border-primary/30 shrink-0">
              <Spinner size={12} className="text-primary" />
              <span className="text-xs font-medium text-primary">
                Executando heartbeat…
              </span>
            </div>
          )}

          {/* Conteúdo rolável */}
          <div className="flex-1 overflow-y-auto">
            {/* ─── Aviso ──────────────────────────────── */}
            <HeartbeatDisclaimer />

            {/* ─── Barra de status ─────────────────────── */}
            <StatusBar status={status} tokenTotals={tokenTotals} runCount={history.length} />

            {/* ─── Checklist ─────────────────────────────── */}
            <ChecklistSection
              items={checklist}
              onUpdate={async (items) => {
                const res = await fetch(
                  `${GHOST_URL}/heartbeat/checklist`,
                  {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(items),
                  },
                );
                if (res.ok) {
                  const updated: HeartbeatStatus = await res.json();
                  setStatus(updated);
                }
              }}
            />

            {/* ─── Histórico ─────────────────────────────── */}
            <HistorySection
              history={history}
              filteredHistory={filteredHistory}
              visibleHistory={visibleHistory}
              alertsOnly={alertsOnly}
              showAllHistory={showAllHistory}
              onToggleAlertsOnly={() => setAlertsOnly((v) => !v)}
              onToggleShowAll={() => setShowAllHistory((v) => !v)}
            />
          </div>
        </>
      )}
    </div>
  );
}

// ─── Seção de Histórico (extraída para reduzir complexidade cognitiva) ───

function HistorySection({
  history,
  filteredHistory,
  visibleHistory,
  alertsOnly,
  showAllHistory,
  onToggleAlertsOnly,
  onToggleShowAll,
}: Readonly<{
  history: HeartbeatRun[];
  filteredHistory: HeartbeatRun[];
  visibleHistory: HeartbeatRun[];
  alertsOnly: boolean;
  showAllHistory: boolean;
  onToggleAlertsOnly: () => void;
  onToggleShowAll: () => void;
}>) {
  const [selectedRun, setSelectedRun] = useState<HeartbeatRun | null>(null);

  return (
    <section className="px-3 mt-3">
      <div className="flex items-center justify-between mb-1.5">
        <div className="flex items-center gap-2">
          <SectionHeader size="sm">Últimas execuções</SectionHeader>
          {history.some((r) => r.result === "alerted") && (
            <Button
              onClick={onToggleAlertsOnly}
              variant="ghost"
              size="sm"
              className={cn(
                "text-xs px-1.5 py-0.5 rounded-full border h-auto font-normal",
                alertsOnly
                  ? "bg-warning/10 border-warning/30 text-warning font-medium"
                  : "border-border/50 text-muted-foreground/60 hover:text-muted-foreground hover:border-border",
              )}
            >
              {alertsOnly ? "Alertas" : "Só alertas"}
            </Button>
          )}
        </div>
      </div>

      {filteredHistory.length === 0 ? (
        <HistoryEmptyState alertsOnly={alertsOnly} />
      ) : (
        <div className="space-y-0.5">
          {visibleHistory.map((run) => (
            <HistoryRow key={run.id} run={run} onSelect={setSelectedRun} />
          ))}

          {filteredHistory.length > 5 && (
            <Button
              onClick={onToggleShowAll}
              variant="ghost"
              size="sm"
              className="w-full text-center text-xs text-muted-foreground/60 hover:text-muted-foreground py-1.5 h-auto font-normal"
            >
              {showAllHistory
                ? "mostrar menos"
                : `mostrar mais (${filteredHistory.length - 5})`}
            </Button>
          )}
        </div>
      )}

      {/* Diálogo de detalhe do alerta */}
      {selectedRun && (
        <AlertDialog
          run={selectedRun}
          previousRun={findPreviousRun(history, selectedRun)}
          onClose={() => setSelectedRun(null)}
        />
      )}
    </section>
  );
}

function HistoryEmptyState({ alertsOnly }: Readonly<{ alertsOnly: boolean }>) {
  return (
    <EmptyState
      icon={alertsOnly ? Bell : Activity}
      title={alertsOnly ? "Nenhum alerta registrado" : "Sem execuções ainda"}
      description={alertsOnly ? undefined : "Adicione itens ao checklist e aguarde o próximo ciclo"}
      className="py-4"
    />
  );
}

// ─── Badge de Info de Tokens ─────────────────────────────────────

function TokenInfoBadge({
  totals,
  runCount,
}: Readonly<{
  totals: { input: number; output: number; cached: number };
  runCount: number;
}>) {
  const [showTooltip, setShowTooltip] = useState(false);
  const totalTokens = totals.input + totals.output;

  if (totalTokens === 0) return null;

  return (
    <div className="relative">
      <Button
        variant="ghost"
        size="sm"
        onMouseEnter={() => setShowTooltip(true)}
        onMouseLeave={() => setShowTooltip(false)}
        className="flex items-center gap-1 text-xs text-muted-foreground/50 hover:text-muted-foreground h-auto px-1 py-0 font-normal"
      >
        <Info className="h-2.5 w-2.5" />
        <span>{formatTokenCount(totalTokens)} tokens</span>
      </Button>

      {showTooltip && (
        <div className="absolute right-0 top-full mt-1 z-50 w-48 p-2 rounded-lg bg-popover border border-border shadow-lg">
          <p className="text-xs font-medium text-foreground mb-1.5">
            Consumo das últimas {runCount} execuções
          </p>
          <div className="space-y-1 text-xs text-muted-foreground">
            <div className="flex justify-between">
              <span>Tokens de entrada</span>
              <span className="font-mono">{totals.input.toLocaleString("pt-BR")}</span>
            </div>
            <div className="flex justify-between">
              <span>Tokens de saída</span>
              <span className="font-mono">{totals.output.toLocaleString("pt-BR")}</span>
            </div>
            {totals.cached > 0 && (
              <div className="flex justify-between">
                <span>Cache (economia)</span>
                <span className="font-mono text-success">{totals.cached.toLocaleString("pt-BR")}</span>
              </div>
            )}
            <div className="pt-1 border-t border-border/30 flex justify-between font-medium text-foreground">
              <span>Total</span>
              <span className="font-mono">{totalTokens.toLocaleString("pt-BR")}</span>
            </div>
          </div>
          <p className="text-xs text-muted-foreground/50 mt-1.5">
            Mais itens no checklist = mais tokens por execução.
          </p>
        </div>
      )}
    </div>
  );
}

// ─── Aviso ──────────────────────────────────────────────────────

function HeartbeatDisclaimer() {
  return (
    <div className="mx-3 mt-2 px-2.5 py-2 rounded-lg bg-muted/20 border border-border/40 text-xs text-muted-foreground leading-relaxed">
      <p>
        O Heartbeat <b className="text-foreground/70">monitora e avisa</b> — não executa ações.
        Ideal pra ficar de olho em logs, CI, status de serviços, etc.
      </p>
      <p className="mt-1 text-muted-foreground/60">
        Cada execução consome tokens. Quanto mais itens no checklist e menor o intervalo, maior o consumo.
      </p>
    </div>
  );
}

// ─── ChecklistSection ────────────────────────────────────────────

function ChecklistSection({
  items,
  onUpdate,
}: Readonly<{
  items: ChecklistItem[];
  onUpdate: (items: ChecklistItem[]) => Promise<void>;
}>) {
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [adding, setAdding] = useState(false);
  const [addText, setAddText] = useState("");
  const [saving, setSaving] = useState(false);

  const save = useCallback(
    async (newItems: ChecklistItem[]) => {
      setSaving(true);
      try {
        await onUpdate(newItems);
      } finally {
        setSaving(false);
      }
    },
    [onUpdate],
  );

  const handleToggle = useCallback(
    (idx: number) => {
      const next = items.map((item, i) =>
        i === idx ? { ...item, enabled: !item.enabled } : item,
      );
      void save(next);
    },
    [items, save],
  );

  const handleDelete = useCallback(
    (idx: number) => {
      const next = items.filter((_, i) => i !== idx);
      void save(next);
    },
    [items, save],
  );

  const handleEditStart = useCallback(
    (idx: number) => {
      setEditingIdx(idx);
      setEditText(items[idx].text);
    },
    [items],
  );

  const handleEditSave = useCallback(() => {
    if (editingIdx === null) return;
    const trimmed = editText.trim();
    if (trimmed) {
      const next = items.map((item, i) =>
        i === editingIdx ? { ...item, text: trimmed } : item,
      );
      void save(next);
    } else {
      handleDelete(editingIdx);
    }
    setEditingIdx(null);
    setEditText("");
  }, [editingIdx, editText, items, save, handleDelete]);

  const handleEditCancel = useCallback(() => {
    setEditingIdx(null);
    setEditText("");
  }, []);

  const handleAdd = useCallback(() => {
    const trimmed = addText.trim();
    if (!trimmed) {
      setAdding(false);
      return;
    }
    const next = [...items, { text: trimmed, enabled: true }];
    void save(next);
    setAddText("");
    setAdding(false);
  }, [addText, items, save]);

  return (
    <section className="px-3 pt-2">
      <div className="flex items-center justify-between mb-1.5">
        <SectionHeader size="sm">
          Checklist
        </SectionHeader>
        {!adding && (
          <IconButton
            onClick={() => setAdding(true)}
            size="xs"
            title="Adicionar item"
          >
            <Plus className="h-3 w-3" />
          </IconButton>
        )}
      </div>

      {items.length === 0 && !adding ? (
        <Button
          onClick={() => setAdding(true)}
          variant="ghost"
          size="sm"
          className="w-full text-left text-xs text-muted-foreground/60 italic hover:text-muted-foreground py-1 h-auto font-normal justify-start"
        >
          Nenhum item — clique para adicionar
        </Button>
      ) : (
        <ul className="space-y-0.5">
          {items.map((item, i) => (
            <li
              key={`${item.text}-${i}`}
              className="group flex items-start gap-1.5 rounded-md hover:bg-muted/30 px-1 py-0.5 -mx-1"
            >
              {/* Alternar habilitado/desabilitado */}
              <IconButton
                onClick={() => handleToggle(i)}
                disabled={saving}
                size="xs"
                className={cn(
                  "shrink-0 mt-0.5 w-3.5 h-3.5 rounded border flex items-center justify-center",
                  item.enabled
                    ? "bg-accent border-accent text-accent-foreground"
                    : "border-muted-foreground/30 hover:border-muted-foreground/50",
                )}
                title={item.enabled ? "Desabilitar" : "Habilitar"}
              >
                {item.enabled && <Check className="h-2.5 w-2.5" />}
              </IconButton>

              {/* Texto */}
              {editingIdx === i ? (
                <Input
                  type="text"
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleEditSave();
                    if (e.key === "Escape") handleEditCancel();
                  }}
                  onBlur={handleEditSave}
                  ref={(el) => el?.focus()}
                  className="flex-1 text-xs bg-transparent border-b border-accent/50 outline-none text-foreground py-0 h-auto rounded-none border-t-0 border-l-0 border-r-0"
                />
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => handleEditStart(i)}
                  className={cn(
                    "flex-1 text-xs leading-relaxed cursor-text bg-transparent border-none p-0 text-left h-auto justify-start font-normal",
                    item.enabled
                      ? "text-foreground/80"
                      : "text-muted-foreground/40 line-through",
                  )}
                >
                  {item.text}
                </Button>
              )}

              {/* Remover */}
              <IconButton
                onClick={() => handleDelete(i)}
                size="xs"
                variant="destructive"
                className="shrink-0 mt-0.5 opacity-0 group-hover:opacity-100 transition-[opacity,color]"
                title="Remover"
              >
                <Trash2 className="h-2.5 w-2.5" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}

      {/* Campo de adição */}
      {adding && (
        <div className="flex items-center gap-1 mt-1 px-1 -mx-1">
          <span className="shrink-0 w-3.5 h-3.5 rounded border border-accent/30 flex items-center justify-center">
            <Plus className="h-2 w-2 text-accent/50" />
          </span>
          <Input
            type="text"
            value={addText}
            onChange={(e) => setAddText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleAdd();
              if (e.key === "Escape") {
                setAdding(false);
                setAddText("");
              }
            }}
            onBlur={handleAdd}
            ref={(el) => { if (el) el.focus(); }}
            placeholder="Novo item do checklist…"
            className="flex-1 text-xs bg-transparent border-b border-accent/50 outline-none text-foreground placeholder:text-muted-foreground/40 py-0.5 h-auto rounded-none border-t-0 border-l-0 border-r-0"
          />
          <IconButton
            onClick={() => {
              setAdding(false);
              setAddText("");
            }}
            size="xs"
            className="shrink-0"
          >
            <X className="h-2.5 w-2.5" />
          </IconButton>
        </div>
      )}
    </section>
  );
}

// ─── Linha do Histórico (estilo notificação compacta) ────────────

function HistoryRow({
  run,
  onSelect,
}: Readonly<{
  run: HeartbeatRun;
  onSelect: (run: HeartbeatRun) => void;
}>) {
  const r = resultLabel(run.result);
  const isAlert = run.result === "alerted";
  const isConfused = run.result === "confused";
  const isSkipped = run.result === "skipped";
  const hasDetail = ((isAlert || isConfused) && !!run.message) || run.result === "error";

  const label = isSkipped
    ? skipReasonLabel(run.skipReason || "")
    : r.text;

  return (
    <Button
      variant="ghost"
      onClick={() => hasDetail && onSelect(run)}
      className={cn(
        "flex items-center gap-2 px-1.5 py-1 w-full text-left rounded-md h-auto font-normal justify-start",
        hasDetail
          ? "cursor-pointer hover:bg-muted/30"
          : "cursor-default hover:bg-muted/20",
      )}
    >
      {/* Ícone */}
      <r.Icon className={cn("h-3 w-3 shrink-0", r.color)} />

      {/* Label do status */}
      <span className={cn("text-xs flex-1", r.color)}>
        {label}
      </span>

      {/* Timestamp relativo */}
      <span className="text-xs text-muted-foreground/50 shrink-0">
        {formatTimestamp(run.timestamp)}
      </span>
    </Button>
  );
}

// ─── Barra de Status (acima do checklist) ────────────────────────

function StatusBar({
  status,
  tokenTotals,
  runCount,
}: Readonly<{
  status: HeartbeatStatus | null;
  tokenTotals: { input: number; output: number; cached: number };
  runCount: number;
}>) {
  if (!status) return null;

  const interval = status.interval || status.config?.interval || "30m";

  return (
    <div className="mx-3 mt-2 flex items-center justify-between text-xs text-muted-foreground">
      <div className="flex items-center gap-1.5">
        <Activity className="h-2.5 w-2.5 shrink-0" />
        <span>
          A cada {formatInterval(interval)}
          {status.nextRun && (
            <> · Próximo: {formatTimestamp(status.nextRun)}</>
          )}
        </span>
      </div>
      <TokenInfoBadge totals={tokenTotals} runCount={runCount} />
    </div>
  );
}

// ─── Diálogo de Detalhe do Alerta ────────────────────────────────

function AlertDialog({
  run,
  previousRun,
  onClose,
}: Readonly<{
  run: HeartbeatRun;
  previousRun: HeartbeatRun | null;
  onClose: () => void;
}>) {
  const r = resultLabel(run.result);
  const tokens = (run.tokensInput ?? 0) + (run.tokensOutput ?? 0);
  const prevTokens = previousRun
    ? (previousRun.tokensInput ?? 0) + (previousRun.tokensOutput ?? 0)
    : 0;
  const delta = prevTokens > 0 ? tokens - prevTokens : 0;

  return (
    <div // ds-guardrail-ignore
      role="presentation"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-overlay m-0 w-full h-full border-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-xl bg-popover border border-border shadow-2xl overflow-hidden">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2">
            <div className={cn("p-1 rounded-full", r.bg)}>
              <r.Icon className={cn("h-3.5 w-3.5", r.color)} />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">
                {r.text}
              </p>
              <p className="text-xs text-muted-foreground">
                {formatTimestamp(run.timestamp)}
                {run.durationMs > 0 && ` · ${formatDuration(run.durationMs)}`}
              </p>
            </div>
          </div>
          <IconButton
            onClick={onClose}
            size="sm"
          >
            <X className="h-4 w-4" />
          </IconButton>
        </div>

        {/* Corpo */}
        <div className="p-4 max-h-[60vh] overflow-y-auto">
          {run.message ? (
            <p className="text-xs text-foreground/85 leading-relaxed whitespace-pre-wrap break-words">
              {run.message}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground italic">
              Sem detalhes disponíveis.
            </p>
          )}
        </div>

        {/* Rodapé com info de tokens + delta */}
        {tokens > 0 && (
          <div className="px-4 py-2 border-t border-border/50 flex items-center gap-3 text-xs text-muted-foreground/60">
            <span>↓ {(run.tokensInput ?? 0).toLocaleString("pt-BR")}</span>
            <span>↑ {(run.tokensOutput ?? 0).toLocaleString("pt-BR")}</span>
            {(run.cacheReadTokens ?? 0) > 0 && (
              <span>
                cache {(run.cacheReadTokens ?? 0).toLocaleString("pt-BR")}
              </span>
            )}
            {delta !== 0 && (
              <span className={delta > 0 ? "text-warning" : "text-success"}>
                {delta > 0 ? "+" : ""}{delta.toLocaleString("pt-BR")} vs anterior
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Auxiliares ──────────────────────────────────────────────────

function findPreviousRun(
  history: HeartbeatRun[],
  current: HeartbeatRun,
): HeartbeatRun | null {
  const idx = history.findIndex((r) => r.id === current.id);
  return idx >= 0 && idx < history.length - 1 ? history[idx + 1] : null;
}

function resultLabel(result: HeartbeatRun["result"]): {
  text: string;
  Icon: typeof CheckCircle2;
  color: string;
  bg: string;
} {
  switch (result) {
    case "ok":
      return {
        text: "OK",
        Icon: CheckCircle2,
        color: "text-success",
        bg: "bg-success/10",
      };
    case "alerted":
      return {
        text: "Alerta",
        Icon: Bell,
        color: "text-warning",
        bg: "bg-warning/10",
      };
    case "confused":
      return {
        text: "Itens imprecisos",
        Icon: HelpCircle,
        color: "text-warning",
        bg: "bg-warning/10",
      };
    case "skipped":
      return {
        text: "Pulado",
        Icon: SkipForward,
        color: "text-muted-foreground",
        bg: "bg-muted/30",
      };
    case "error":
      return {
        text: "Erro",
        Icon: AlertCircle,
        color: "text-destructive",
        bg: "bg-destructive/10",
      };
    default:
      return {
        text: result,
        Icon: Info,
        color: "text-muted-foreground",
        bg: "bg-muted/20",
      };
  }
}

function skipReasonLabel(reason: string): string {
  switch (reason) {
    case "outside_active_hours":
    case "quiet-hours":
      return "Fora do horário ativo";
    case "empty_checklist":
    case "empty-heartbeat-file":
      return "Sem tarefas no checklist";
    case "disabled":
      return "Heartbeat desativado";
    case "engine-busy":
      return "Agente ocupado";
    case "already-executing":
      return "Já em execução";
    case "suppressed_duplicate":
      return "Suprimido (duplicado)";
    default:
      return reason || "Motivo desconhecido";
  }
}

function formatTimestamp(ts: string | Date): string {
  const now = Date.now();
  const t = typeof ts === "string" ? new Date(ts).getTime() : ts.getTime();
  const diffMin = Math.floor((now - t) / 60000);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffMin < 1) return "agora";
  if (diffMin < 60) return `há ${diffMin} min`;
  if (diffHour < 3) {
    const remainMin = diffMin % 60;
    return remainMin > 0
      ? `há ${diffHour}h ${remainMin}min`
      : `há ${diffHour}h`;
  }
  if (diffHour < 24) return `há ${diffHour}h`;
  if (diffDay < 7) return `há ${diffDay}d`;

  return new Date(ts).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
  });
}

function formatDuration(ms: number): string {
  if (ms <= 0) return "";
  if (ms < 1000) return `${ms}ms`;
  const s = ms / 1000;
  return s < 60
    ? `${s.toFixed(1)}s`
    : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}

function formatInterval(interval: string): string {
  const match = /^(\d+)([mh])$/.exec(interval);
  if (!match) return interval;
  const [, num, unit] = match;
  if (unit === "m") return `${num}min`;
  if (unit === "h") return Number(num) === 1 ? "1 hora" : `${num}h`;
  return interval;
}

function formatTokenCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1000000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1000000).toFixed(1)}M`;
}
