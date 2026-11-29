"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCronjobStore } from "@/store/cronjobStore";
import { useAgentStore } from "@/store/agentStore";
import { Dialog, Button, Input, Textarea, Select, FormField } from "@/design-system";
import { cn } from "@/lib/utils";
import { getAvailableModels } from "@/lib/constants";
import type { CreateCronjobInput, CronjobStatus } from "@/lib/ghost-defaults";

// ─── Schedule Presets ─────────────────────────────────────────────

type PresetType = "daily" | "weekdays" | "specific" | "interval" | "custom";

interface SchedulePreset {
  type: PresetType;
  label: string;
  build: (params: Record<string, string>) => string;
}

const PRESETS: SchedulePreset[] = [
  { type: "daily", label: "Todo dia", build: (p) => `${p.minute ?? "0"} ${p.hour ?? "9"} * * *` },
  { type: "weekdays", label: "Dias úteis", build: (p) => `${p.minute ?? "0"} ${p.hour ?? "9"} * * 1-5` },
  { type: "specific", label: "Específicos", build: (p) => `${p.minute ?? "0"} ${p.hour ?? "9"} * * ${p.days || "1"}` },
  { type: "interval", label: "Intervalo", build: (p) => `*/${p.interval ?? "30"} * * * *` },
  { type: "custom", label: "Cron", build: (p) => p.cron ?? "0 9 * * *" },
];

const DOW_OPTIONS = [
  { value: "0", label: "Domingo", short: "Dom" },
  { value: "1", label: "Segunda", short: "Seg" },
  { value: "2", label: "Terça", short: "Ter" },
  { value: "3", label: "Quarta", short: "Qua" },
  { value: "4", label: "Quinta", short: "Qui" },
  { value: "5", label: "Sexta", short: "Sex" },
  { value: "6", label: "Sábado", short: "Sáb" },
];

function parseScheduleToState(schedule: string) {
  const parts = schedule.split(" ");
  if (parts.length !== 5) {
    return { presetType: "custom" as PresetType, hour: "9", minute: "0", selectedDays: ["1"], intervalMinutes: "30", customCron: schedule };
  }

  const [m, h, , , dow] = parts;

  if (m?.startsWith("*/")) {
    return { presetType: "interval" as PresetType, hour: "9", minute: "0", selectedDays: ["1"], intervalMinutes: m.slice(2), customCron: schedule };
  }
  if (dow === "*") {
    return { presetType: "daily" as PresetType, hour: h ?? "9", minute: m ?? "0", selectedDays: ["1"], intervalMinutes: "30", customCron: schedule };
  }
  if (dow === "1-5") {
    return { presetType: "weekdays" as PresetType, hour: h ?? "9", minute: m ?? "0", selectedDays: ["1"], intervalMinutes: "30", customCron: schedule };
  }
  return { presetType: "specific" as PresetType, hour: h ?? "9", minute: m ?? "0", selectedDays: dow?.split(",") ?? ["1"], intervalMinutes: "30", customCron: schedule };
}

// ─── Dialog ───────────────────────────────────────────────────────

interface CronjobDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly editJob?: CronjobStatus;
}

export function CronjobDialog({ open, onClose, editJob }: CronjobDialogProps) {
  const createCronjob = useCronjobStore((s) => s.createCronjob);
  const updateCronjob = useCronjobStore((s) => s.updateCronjob);
  const agents = useAgentStore((s) => s.agents);
  const fetchAgents = useAgentStore((s) => s.fetchAgents);

  // Form state
  const [name, setName] = useState("");
  const [agentId, setAgentId] = useState("");
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState("");
  const [presetType, setPresetType] = useState<PresetType>("daily");
  const [hour, setHour] = useState("9");
  const [minute, setMinute] = useState("0");
  const [selectedDays, setSelectedDays] = useState<string[]>(["1"]);
  const [intervalMinutes, setIntervalMinutes] = useState("30");
  const [customCron, setCustomCron] = useState("0 9 * * *");
  const [saving, setSaving] = useState(false);

  // Track previous open state to detect open transitions
  const prevOpenRef = useRef(false);
  const agentsFetchedRef = useRef(false);

  // Load agents once if not loaded
  useEffect(() => {
    if (agents.length === 0 && !agentsFetchedRef.current) {
      agentsFetchedRef.current = true;
      void fetchAgents();
    }
  }, [agents.length, fetchAgents]);

  // When agents load after dialog is already open (race condition),
  // set agentId to the first agent if still empty.
  useEffect(() => {
    if (open && !editJob && agentId === "" && agents.length > 0) {
      setAgentId(agents[0].id);
    }
  }, [open, editJob, agentId, agents]);

  // FIX: Reset/populate form ONLY when the dialog transitions to open.
  // Previous code had [editJob, agents] as deps which caused infinite loops
  // because agents array reference changes on every fetchCronjobs (which
  // updateCronjob calls after save, re-triggering this effect, re-setting
  // state, causing re-render, ad infinitum).
  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;

    if (!justOpened) return;

    if (editJob) {
      setName(editJob.name);
      setAgentId(editJob.agentId);
      setPrompt(editJob.prompt);
      setModel(editJob.model ?? "");
      const parsed = parseScheduleToState(editJob.schedule);
      setPresetType(parsed.presetType);
      setHour(parsed.hour);
      setMinute(parsed.minute);
      setSelectedDays(parsed.selectedDays);
      setIntervalMinutes(parsed.intervalMinutes);
      setCustomCron(parsed.customCron);
    } else {
      setName("");
      setAgentId(useAgentStore.getState().agents[0]?.id ?? "");
      setPrompt("");
      setModel("");
      setPresetType("daily");
      setHour("9");
      setMinute("0");
      setSelectedDays(["1"]);
      setIntervalMinutes("30");
      setCustomCron("0 9 * * *");
    }
  }, [open, editJob]);

  // Build schedule from preset params
  const schedule = useMemo(() => {
    const preset = PRESETS.find((p) => p.type === presetType);
    if (!preset) return "0 9 * * *";
    return preset.build({
      hour,
      minute,
      days: selectedDays.join(","),
      interval: intervalMinutes,
      cron: customCron,
    });
  }, [presetType, hour, minute, selectedDays, intervalMinutes, customCron]);

  const toggleDay = useCallback((day: string) => {
    setSelectedDays((prev) => {
      if (prev.includes(day)) {
        return prev.length > 1 ? prev.filter((d) => d !== day) : prev;
      }
      return [...prev, day];
    });
  }, []);

  const handleSubmit = useCallback(async () => {
    if (!name.trim() || !agentId || !prompt.trim()) return;
    setSaving(true);

    let success = false;
    if (editJob) {
      success = await updateCronjob(editJob.id, {
        name: name.trim(),
        agentId,
        prompt: prompt.trim(),
        schedule,
        model: model || undefined,
      });
    } else {
      const data: CreateCronjobInput = {
        name: name.trim(),
        agentId,
        prompt: prompt.trim(),
        schedule,
        enabled: true,
        model: model || undefined,
      };
      const created = await createCronjob(data);
      success = created !== null;
    }

    setSaving(false);
    if (success) onClose();
  }, [name, agentId, prompt, schedule, model, editJob, createCronjob, updateCronjob, onClose]);

  const isValid = name.trim() && agentId && prompt.trim();

  const agentOptions = useMemo(
    () =>
      agents
        .filter((a) => !a.archived)
        .map((a) => ({
          value: a.id,
          label: `${a.emoji ?? ""} ${a.name}`.trim(),
        })),
    [agents],
  );

  const modelOptions = useMemo(() => getAvailableModels(), []);

  const showTimePicker = presetType === "daily" || presetType === "weekdays" || presetType === "specific";
  const actionLabel = editJob ? "Salvar" : "Criar";
  const submitLabel = saving ? "Salvando..." : actionLabel;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editJob ? "Editar Cronjob" : "Novo Cronjob"}
      size="md"
    >
      <div className="flex flex-col gap-3 p-4">
        {/* Name */}
        <FormField label="Nome" required>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="ex: Relatório diário, Health check"
          />
        </FormField>

        {/* Agent */}
        <FormField label="Agente" required>
          <Select
            value={agentId}
            onChange={(e) => setAgentId(e.target.value)}
          >
            {agentOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </Select>
        </FormField>

        {/* Model */}
        <FormField label="Modelo" description="Modelo AI usado na execução. Vazio herda o padrão do sistema.">
          <Select
            value={model}
            onChange={(e) => setModel(e.target.value)}
          >
            <option value="">Padrão do sistema</option>
            {modelOptions.map((m) => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </Select>
        </FormField>

        {/* Prompt */}
        <FormField label="Tarefa" required description="O que o agente deve fazer a cada execução">
          <Textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="ex: Verifique se o endpoint /health está retornando 200 e reporte o resultado"
            rows={2}
          />
        </FormField>

        {/* Schedule section */}
        <div className="space-y-2.5">
          <label className="text-xs font-medium text-muted-foreground block">{/* ds-guardrail-ignore — FormField wraps single input, this labels a group of controls */}
            Agendamento
          </label>

          {/* Preset buttons (no icons) */}
          <fieldset className="flex flex-wrap gap-1" aria-label="Tipo de agendamento">
            {PRESETS.map((p) => {
              const isActive = presetType === p.type;
              return (
                <button // ds-guardrail-ignore — radio group item, no DS equivalent for inline radio chips
                  key={p.type}
                  onClick={() => setPresetType(p.type)}
                  role="radio"
                  aria-checked={isActive}
                  className={cn(
                    "px-2.5 py-1 text-xs font-medium rounded-md",
                    "transition-all duration-150",
                    "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    isActive
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "bg-secondary text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </fieldset>

          {/* Time picker (inline) */}
          {showTimePicker && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">às</span>
              <Input
                type="number"
                min={0}
                max={23}
                value={hour}
                onChange={(e) => setHour(e.target.value)}
                className="w-14 text-center tabular-nums text-xs"
                aria-label="Hora"
              />
              <span className="text-muted-foreground font-medium text-xs">:</span>
              <Input
                type="number"
                min={0}
                max={59}
                value={minute}
                onChange={(e) => setMinute(e.target.value)}
                className="w-14 text-center tabular-nums text-xs"
                aria-label="Minuto"
              />
            </div>
          )}

          {/* Day-of-week selector */}
          {presetType === "specific" && (
            <fieldset className="flex gap-1" aria-label="Dias da semana">
              {DOW_OPTIONS.map((d) => {
                const isActive = selectedDays.includes(d.value);
                return (
                  <button // ds-guardrail-ignore — toggle button group item, no DS equivalent for compact DOW selector
                    key={d.value}
                    onClick={() => toggleDay(d.value)}
                    aria-pressed={isActive}
                    aria-label={d.label}
                    className={cn(
                      "h-7 min-w-[2rem] px-1.5 rounded-full text-[10px] font-medium", // ds-guardrail-ignore — DOW button, compact by design
                      "transition-all duration-150",
                      "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                      isActive
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "bg-secondary text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                    )}
                  >
                    {d.short}
                  </button>
                );
              })}
            </fieldset>
          )}

          {/* Interval picker (inline, no icon) */}
          {presetType === "interval" && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">A cada</span>
              <Input
                type="number"
                min={1}
                max={1440}
                value={intervalMinutes}
                onChange={(e) => setIntervalMinutes(e.target.value)}
                className="w-16 text-center tabular-nums text-xs"
                aria-label="Intervalo em minutos"
              />
              <span className="text-xs text-muted-foreground">minutos</span>
            </div>
          )}

          {/* Custom cron input */}
          {presetType === "custom" && (
            <Input
              value={customCron}
              onChange={(e) => setCustomCron(e.target.value)}
              placeholder="0 9 * * 1-5"
              className="font-mono text-xs"
              aria-label="Expressão cron"
            />
          )}

          {/* Cron preview (subtle, no border/background) */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground/50">cron:</span>{/* ds-guardrail-ignore — inline technical label */}
            <code className="text-[11px] font-mono text-muted-foreground tracking-wide">{/* ds-guardrail-ignore — cron expression display */}
              {schedule}
            </code>
          </div>
        </div>

        {/* Actions */}
        <div className="flex justify-end gap-2 pt-1 border-t border-border">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={handleSubmit} disabled={!isValid || saving}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
