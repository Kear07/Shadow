"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useGhostConfigStore } from "@/store/ghostConfigStore";
import { cn } from "@/lib/utils";
import { getAvailableModels } from "@/lib/constants";
import type { AvailableModel } from "@/lib/constants";
import { ghostClient } from "@/lib/http";
import {
  providerOf,
  getProviderMeta,
  groupByProvider,
} from "@/components/chat/ModelSelector";
import type {
  HeartbeatConfig,
  HeartbeatRun,
} from "@/lib/ghost-defaults";
import {
  Activity,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Globe,
  SlidersHorizontal,
  Timer,
  Zap,
} from "lucide-react";
import {
  Badge,
  Button,
  Collapsible,
  Divider,
  EmptyState,
  ErrorBanner,
  FormField,
  Input,
  PopoverItem,
  SearchInput,
  SectionHeader,
  Select,
  SettingsPageLayout,
  SettingsRow,
  Spinner,
  StatusDot,
} from "@/design-system";

// ─── Constantes ─────────────────────────────────────────────────

/**
 * Tipo de patch para heartbeat config.
 * Aceita Partial<HeartbeatConfig> + null em campos opcionais para merge-patch
 * (ex: { activeHours: null } remove a restrição de horário via JSON Merge Patch).
 */
type HeartbeatPatch = {
  [K in keyof HeartbeatConfig]?: HeartbeatConfig[K] | null;
};

const INTERVAL_OPTIONS = [
  { value: "15m", label: "15 min" },
  { value: "30m", label: "30 min" },
  { value: "1h", label: "1 hora" },
  { value: "2h", label: "2 horas" },
  { value: "4h", label: "4 horas" },
] as const;

// ─── HeartbeatTab (settings — apenas configuração) ──────────────

/**
 * Settings tab do Heartbeat — configuração "configura uma vez e esquece".
 * A superfície principal (checklist + histórico) vive na sidebar.
 */
export function HeartbeatTab() {
  const { config, loadFromDisk } = useGhostConfigStore();

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const heartbeatConfig = config?.heartbeat;

  // ─── Estado otimista do toggle principal ───────────────────────
  // O valor do servidor só chega depois do PATCH + loadFromDisk; sem isso
  // o switch volta sozinho por alguns instantes a cada clique.
  const serverEnabled = heartbeatConfig?.enabled ?? false;
  const [optimisticEnabled, setOptimisticEnabled] = useState<boolean | null>(
    null,
  );
  const isEnabled = optimisticEnabled ?? serverEnabled;

  useEffect(() => {
    if (optimisticEnabled !== null && serverEnabled === optimisticEnabled) {
      setOptimisticEnabled(null);
    }
  }, [serverEnabled, optimisticEnabled]);

  // ─── Helper para patch de config ───────────────────────────────

  const patchHeartbeat = useCallback(
    async (patch: HeartbeatPatch) => {
      setSaving(true);
      setError(null);
      try {
        const current = heartbeatConfig || {
          enabled: false,
          interval: "4h",
          ackMaxChars: 300,
        };
        const updated = { ...current, ...patch };
        const res = await ghostClient.fetch(`/config`, {
          method: "PATCH",
          headers: { "Content-Type": "application/merge-patch+json" },
          body: JSON.stringify({ heartbeat: updated }),
        });
        if (!res.ok) throw new Error(`PATCH /config: ${res.status}`);
        await loadFromDisk();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setSaving(false);
      }
    },
    [heartbeatConfig, loadFromDisk],
  );

  const interval = heartbeatConfig?.interval ?? "4h";

  const handleToggleEnabled = useCallback(() => {
    const next = !isEnabled;
    setOptimisticEnabled(next);
    void patchHeartbeat({ enabled: next }).finally(() => {
      setOptimisticEnabled(null);
    });
  }, [isEnabled, patchHeartbeat]);

  return (
    <SettingsPageLayout
      title="Heartbeat"
      subtitle="O agente verifica periodicamente um checklist e alerta quando algo precisa de atenção. O checklist e histórico ficam na aba Heartbeat da sidebar."
      error={error}
      onDismissError={() => setError(null)}
    >

      {/* ─── Configuração ───────────────────────────────── */}
      <section>
        <SectionHeader size="sm" className="px-3 mb-2">
          Configuração
        </SectionHeader>
        <div className="space-y-1 px-1">
          {/* Toggle principal */}
          <SettingsRow
            label="Heartbeat ativo"
            description="O agente acorda periodicamente para verificar o checklist"
            icon={Activity}
            checked={isEnabled}
            onChange={handleToggleEnabled}
          />

          {/* Intervalo */}
          <div className="flex items-start gap-3 px-3 py-2.5">
            <Timer className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-xs text-foreground">Intervalo</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Frequência entre cada verificação
              </p>
            </div>
            <Select
              value={interval}
              onChange={(e) => patchHeartbeat({ interval: e.target.value })}
              disabled={saving || !isEnabled}
              selectSize="sm"
            >
              {INTERVAL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>

          {/* Horário ativo */}
          <ActiveHoursSection
            config={heartbeatConfig}
            enabled={isEnabled}
            saving={saving}
            onPatch={patchHeartbeat}
          />
        </div>
      </section>

      {/* ─── Avançado ───────────────────────────────────── */}
      <AdvancedSection
        config={heartbeatConfig}
        enabled={isEnabled}
        saving={saving}
        onPatch={patchHeartbeat}
      />
    </SettingsPageLayout>
  );
}

// ─── Seção Avançado (colapsável) ─────────────────────────────────

function AdvancedSection({
  config,
  enabled,
  saving,
  onPatch,
}: Readonly<{
  config: HeartbeatConfig | undefined;
  enabled: boolean;
  saving: boolean;
  onPatch: (patch: Partial<HeartbeatConfig>) => Promise<void>;
}>) {
  return (
    <Collapsible
      title="Avançado"
      icon={SlidersHorizontal}
      defaultOpen={false}
    >
      <div className="space-y-4">
        {/* Modelo */}
        <HeartbeatModelSelector
          model={config?.model}
          allowedModels={config?.allowedModels}
          enabled={enabled}
          saving={saving}
          onPatch={onPatch}
        />

        {/* Detalhes de consumo de tokens */}
        <TokenUsageDetails />
      </div>
    </Collapsible>
  );
}

// ─── Seletor de Modelo (compacto, dentro de Avançado) ────────────

function filterAllowedModels(
  allModels: AvailableModel[],
  allowedModels: string[] | undefined,
): AvailableModel[] {
  if (!allowedModels || allowedModels.length === 0) return allModels;
  const allowed = new Set(allowedModels);
  return allModels.filter((m) => allowed.has(m.id));
}

function HeartbeatModelSelector({
  model,
  allowedModels,
  enabled,
  saving,
  onPatch,
}: Readonly<{
  model: string | undefined;
  allowedModels: string[] | undefined;
  enabled: boolean;
  saving: boolean;
  onPatch: (patch: Partial<HeartbeatConfig>) => Promise<void>;
}>) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const searchRef = useCallback((node: HTMLInputElement | null) => {
    if (node) node.focus();
  }, []);

  const allModels = useMemo(() => getAvailableModels(), []);
  const filtered = useMemo(
    () => filterAllowedModels(allModels, allowedModels),
    [allModels, allowedModels],
  );
  const groups = useMemo(() => groupByProvider(filtered), [filtered]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        models: g.models.filter(
          (m) =>
            m.label.toLowerCase().includes(q) ||
            m.description.toLowerCase().includes(q) ||
            g.label.toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.models.length > 0);
  }, [groups, searchQuery]);

  // Modelo selecionado — null quando nenhum override configurado (usa padrão do sistema)
  const current = useMemo(() => {
    if (!model) return null;
    return filtered.find((m) => m.id === model) ?? null;
  }, [model, filtered]);

  const handleSelect = useCallback(
    (modelId: string) => {
      void onPatch({ model: modelId });
      setIsOpen(false);
      setSearchQuery("");
    },
    [onPatch],
  );

  const toggleSection = useCallback((providerId: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(providerId)) next.delete(providerId);
      else next.add(providerId);
      return next;
    });
  }, []);

  const providerMeta = current ? getProviderMeta(providerOf(current.id)) : null;
  const ProviderIcon = providerMeta?.icon ?? Bot;

  if (filtered.length === 0) {
    return (
      <div className="flex items-start gap-2">
        <Bot className="h-3.5 w-3.5 text-muted-foreground mt-0.5 shrink-0" />
        <p className="text-xs text-muted-foreground">
          Nenhum modelo permitido configurado.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Bot className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        <div className="flex-1">
          <p className="text-xs text-foreground">Modelo</p>
          <p className="text-xs text-muted-foreground">
            Modelo usado nas verificações do heartbeat
          </p>
        </div>
      </div>

      <div className="relative">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            if (!enabled || saving) return;
            setIsOpen(!isOpen);
            if (isOpen) setSearchQuery("");
          }}
          disabled={saving || !enabled}
          className="w-full justify-start gap-1.5"
        >
          <ProviderIcon className="h-3.5 w-3.5 shrink-0" />
          <span className="flex-1 text-left truncate">
            {current?.label ?? "Padrão do sistema"}
          </span>
          <ChevronDown
            className={cn(
              "h-3 w-3 transition-transform duration-fast",
              isOpen && "rotate-180",
            )}
          />
        </Button>

        {isOpen && (
          <>
            {/* Overlay backdrop para fechar dropdown */}
            <div
              role="presentation"
              className="fixed inset-0 z-30"
              onClick={() => {
                setIsOpen(false);
                setSearchQuery("");
              }}
            />

            <div className="absolute left-0 top-full mt-1 w-full max-h-[320px] overflow-hidden rounded-lg bg-popover ds-popover z-50 flex flex-col">
              {filtered.length > 3 && (
                <div className="sticky top-0 bg-popover px-2 pt-2 pb-1 border-b border-border/40">
                  <SearchInput
                    ref={searchRef}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onClear={() => setSearchQuery("")}
                    placeholder="Buscar modelo..."
                    compact
                  />
                </div>
              )}

              <div className="overflow-y-auto flex-1 py-1">
                {filteredGroups.length === 0 ? (
                  <div className="px-3 py-6 text-center text-xs text-muted-foreground/60">
                    Nenhum modelo encontrado
                  </div>
                ) : (
                  filteredGroups.map((group, gi) => {
                    const isCollapsed = collapsed.has(group.id);
                    const hasSelected = group.models.some((m) => m.id === model);

                    return (
                      <div key={group.id}>
                        {gi > 0 && <Divider className="mx-2 my-1" />}

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => toggleSection(group.id)}
                          className="w-full justify-start gap-1.5 px-2.5 py-1.5 h-auto text-xs font-semibold uppercase tracking-wider text-muted-foreground/70 hover:text-muted-foreground select-none" // ds-guardrail-ignore — interactive toggle
                        >
                          <ChevronRight
                            className={cn(
                              "h-2.5 w-2.5 transition-transform duration-fast",
                              !isCollapsed && "rotate-90",
                            )}
                          />
                          <span>{group.label}</span>
                          <span className="ml-auto text-xs font-normal tabular-nums opacity-60">
                            {group.models.length}
                          </span>
                          {hasSelected && isCollapsed && (
                            <StatusDot color="primary" size="xs" />
                          )}
                        </Button>

                        {!isCollapsed && (
                          <div className="px-1">
                            {group.models.map((m) => {
                              const GroupIcon = getProviderMeta(group.id).icon;
                              return (
                                <PopoverItem
                                  key={m.id}
                                  icon={<GroupIcon className="h-3.5 w-3.5" />}
                                  label={m.label}
                                  description={m.description}
                                  selected={m.id === model}
                                  onClick={() => handleSelect(m.id)}
                                  compact
                                  trailing={
                                    <>
                                      {m.thinking && (
                                        <Badge variant="default" className="text-xs px-1 py-0">
                                          raciocínio
                                        </Badge>
                                      )}
                                      {m.id === model && (
                                        <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                                      )}
                                    </>
                                  }
                                />
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Sub-componente Horário Ativo ────────────────────────────────

function ActiveHoursSection({
  config,
  enabled,
  saving,
  onPatch,
}: Readonly<{
  config: HeartbeatConfig | undefined;
  enabled: boolean;
  saving: boolean;
  onPatch: (patch: HeartbeatPatch) => Promise<void>;
}>) {
  const activeHours = config?.activeHours;
  const serverHasActiveHours = !!activeHours;

  // Estado otimista: o switch responde no clique, sem esperar o PATCH + reload.
  const [optimisticActiveHours, setOptimisticActiveHours] = useState<
    boolean | null
  >(null);
  const hasActiveHours = optimisticActiveHours ?? serverHasActiveHours;

  useEffect(() => {
    if (
      optimisticActiveHours !== null &&
      serverHasActiveHours === optimisticActiveHours
    ) {
      setOptimisticActiveHours(null);
    }
  }, [serverHasActiveHours, optimisticActiveHours]);

  const toggleActiveHours = () => {
    const next = !hasActiveHours;
    setOptimisticActiveHours(next);
    const patch: HeartbeatPatch = next
      ? {
          activeHours: {
            start: "08:00",
            end: "22:00",
            timezone:
              Intl.DateTimeFormat().resolvedOptions().timeZone ||
              "America/Sao_Paulo",
          },
        }
      : { activeHours: null };
    void onPatch(patch).finally(() => setOptimisticActiveHours(null));
  };

  return (
    <>
      <SettingsRow
        label="Horário ativo"
        description="Restringir execuções a um período do dia"
        icon={Clock}
        checked={hasActiveHours}
        onChange={toggleActiveHours}
      />

      {hasActiveHours && activeHours && (
        <div className="ml-10 mr-3 p-3 rounded-lg bg-muted/10 border border-border/50 space-y-2">
          <div className="flex items-center gap-3">
            <FormField label="Início" className="flex-1">
              <Input
                type="time"
                value={activeHours.start}
                onChange={(e) =>
                  onPatch({
                    activeHours: { ...activeHours, start: e.target.value },
                  })
                }
                disabled={saving || !enabled}
                className="h-8 text-xs"
              />
            </FormField>
            <FormField label="Fim" className="flex-1">
              <Input
                type="time"
                value={activeHours.end}
                onChange={(e) =>
                  onPatch({
                    activeHours: { ...activeHours, end: e.target.value },
                  })
                }
                disabled={saving || !enabled}
                className="h-8 text-xs"
              />
            </FormField>
          </div>
          <div className="flex items-center gap-1.5">
            <Globe className="h-3 w-3 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">
              {activeHours.timezone}
            </span>
          </div>
        </div>
      )}
    </>
  );
}

// ─── Detalhes de Consumo de Tokens (dentro de Avançado) ──────────

function TokenUsageDetails() {
  const [history, setHistory] = useState<HeartbeatRun[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const res = await ghostClient.fetch(
          `/heartbeat/history?limit=50`,
        );
        if (res.ok) setHistory(await res.json());
      } catch {
        // silent
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-2">
        <Spinner size={12} />
        <span className="text-xs text-muted-foreground">
          Carregando consumo…
        </span>
      </div>
    );
  }

  // Filtra runs que consumiram tokens LLM (inclui confused, que também faz chamada)
  const executedRuns = history.filter(
    (r) =>
      r.result === "ok" ||
      r.result === "alerted" ||
      r.result === "error" ||
      r.result === "confused",
  );

  if (executedRuns.length === 0) {
    return (
      <div className="flex items-start gap-2">
        <Zap className="h-3.5 w-3.5 text-muted-foreground mt-0.5 shrink-0" />
        <p className="text-xs text-muted-foreground">
          Nenhuma execução registrada ainda.
        </p>
      </div>
    );
  }

  const totals = executedRuns.reduce(
    (acc, run) => ({
      input: acc.input + (run.tokensInput ?? 0),
      output: acc.output + (run.tokensOutput ?? 0),
      cached: acc.cached + (run.cacheReadTokens ?? 0),
    }),
    { input: 0, output: 0, cached: 0 },
  );
  const totalTokens = totals.input + totals.output;

  // Média por execução
  const avgInput = Math.round(totals.input / executedRuns.length);
  const avgOutput = Math.round(totals.output / executedRuns.length);
  const avgTotal = avgInput + avgOutput;

  // Taxa de acerto do cache
  const cacheRate =
    totals.input > 0
      ? Math.round((totals.cached / (totals.input + totals.cached)) * 100)
      : 0;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Zap className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        <div>
          <p className="text-xs text-foreground">Consumo de tokens</p>
          <p className="text-xs text-muted-foreground">
            Últimas {executedRuns.length} execuções
          </p>
        </div>
      </div>

      <div className="p-3 rounded-lg bg-muted/10 border border-border/50 space-y-2">
        {/* Total */}
        <div className="flex justify-between text-xs">
          <span className="text-muted-foreground">Total consumido</span>
          <span className="font-mono font-medium text-foreground">
            {totalTokens.toLocaleString("pt-BR")}
          </span>
        </div>

        {/* Detalhamento */}
        <div className="space-y-1 pl-2 border-l-2 border-border/30">
          <div className="flex justify-between text-xs">
            <span className="text-muted-foreground">Entrada</span>
            <span className="font-mono text-muted-foreground">
              {totals.input.toLocaleString("pt-BR")}
            </span>
          </div>
          <div className="flex justify-between text-xs">
            <span className="text-muted-foreground">Saída</span>
            <span className="font-mono text-muted-foreground">
              {totals.output.toLocaleString("pt-BR")}
            </span>
          </div>
          {totals.cached > 0 && (
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground">Cache hit</span>
              <span className="font-mono text-success">
                {totals.cached.toLocaleString("pt-BR")} ({cacheRate}%)
              </span>
            </div>
          )}
        </div>

        {/* Divisor */}
        <Divider />

        {/* Média por execução */}
        <div className="flex justify-between text-xs">
          <span className="text-muted-foreground">Média por execução</span>
          <span className="font-mono text-muted-foreground">
            ~{avgTotal.toLocaleString("pt-BR")}
          </span>
        </div>
        <div className="space-y-0.5 pl-2 border-l-2 border-border/30">
          <div className="flex justify-between text-xs">
            <span className="text-muted-foreground/70">Entrada / run</span>
            <span className="font-mono text-muted-foreground/70">
              ~{avgInput.toLocaleString("pt-BR")}
            </span>
          </div>
          <div className="flex justify-between text-xs">
            <span className="text-muted-foreground/70">Saída / run</span>
            <span className="font-mono text-muted-foreground/70">
              ~{avgOutput.toLocaleString("pt-BR")}
            </span>
          </div>
        </div>

        {/* Dica */}
        <p className="text-xs text-muted-foreground/50 pt-1">
          Menos itens no checklist = menos tokens por execução. Use modelos baratos (Haiku) para economizar.
        </p>
      </div>
    </div>
  );
}
