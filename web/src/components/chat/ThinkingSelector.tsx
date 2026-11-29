"use client";

import { useState, useCallback } from "react";
import { cn } from "@/lib/utils";
import { useSettingsStore, type ThinkingBudget } from "@/store/settingsStore";
import { useChatStore } from "@/store/chatStore";
import { getAvailableModels } from "@/lib/constants";
import {
  SelectorChip,
  DropdownBackdrop,
  DropdownPanel,
  DropdownRow,
} from "@/design-system";
import { setSessionThinkingBudget, PENDING_SESSION_KEY } from "@/lib/session-helpers";
import { useFlagsStore } from "@/store/flagsStore";
import { FLAGS } from "@/lib/flag-keys";
import { trackLog, trackMetric } from "@/lib/telemetry";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { Brain, Check } from "lucide-react";

type ThinkingOption = {
  id: ThinkingBudget;
  label: string;
  description: string;
  chipColor: 'primary' | 'warning' | 'info' | 'muted';
  dotColor: string;
};

const THINKING_OPTIONS_FULL: ThinkingOption[] = [
  { id: "off",    label: "Off",  description: "Sem análise estendida",                chipColor: "muted",   dotColor: "bg-muted-foreground/30" },
  { id: "low",    label: "Low",  description: "Análise concisa e direta",             chipColor: "info",    dotColor: "bg-info/70" },
  { id: "medium", label: "Med",  description: "Análise moderada antes de responder",  chipColor: "warning", dotColor: "bg-warning/70" },
  { id: "high",   label: "High", description: "Análise profunda e completa",          chipColor: "primary", dotColor: "bg-primary/70" },
];

/** Copilot API only supports adaptive thinking (no budget levels). */
const THINKING_OPTIONS_ADAPTIVE: ThinkingOption[] = [
  { id: "off",    label: "Off",  description: "Sem análise estendida",                chipColor: "muted",   dotColor: "bg-muted-foreground/30" },
  { id: "high",   label: "On",   description: "Thinking adaptativo",                  chipColor: "primary", dotColor: "bg-primary/70" },
];

/**
 * Seletor de nível de thinking — exibido na SelectorBar acima do input.
 * Mesmo padrão visual dos dropdowns de Skills e MCP (DropdownPanel + DropdownRow).
 */
export function ThinkingSelector() {
  const thinkingBudget = useSettingsStore((s) => s.thinkingBudget);
  const setThinkingBudget = useSettingsStore((s) => s.setThinkingBudget);
  const selectedModel = useSettingsStore((s) => s.selectedModel);
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const sessionsMap = useChatStore((s) => s.sessionsMap);
  // Subscribe to providerReady to force re-render when models become available
  const _providerReady = useChatStore((s) => s.providerReady);

  const sessionModel = activeSessionId ? sessionsMap.get(activeSessionId) : null;
  const effectiveModel =
    sessionModel?.providerID && sessionModel?.modelID
      ? `${sessionModel.providerID}/${sessionModel.modelID}`
      : selectedModel;

  const models = getAvailableModels();
  const modelDef = models.find((m) => m.id === effectiveModel);
  const supportsNativeThinking = modelDef?.thinking ?? false;

  // Copilot models use adaptive thinking (no budget levels).
  const isCopilot = effectiveModel.startsWith("github-copilot/");
  const thinkingOptions = isCopilot ? THINKING_OPTIONS_ADAPTIVE : THINKING_OPTIONS_FULL;

  const current = thinkingOptions.find((o) => o.id === thinkingBudget) ?? thinkingOptions[0];

  const [open, setOpen] = useState(false);

  const closeDropdown = useCallback(() => setOpen(false), []);
  useEscapeKey(closeDropdown, open);

  const handleSelect = useCallback(
    (option: ThinkingOption) => {
      setThinkingBudget(option.id);
      const perSessionEnabled = useFlagsStore.getState().isEnabled(FLAGS.PER_SESSION_CONFIG.key);
      if (perSessionEnabled) {
        const sessionId = useChatStore.getState().activeSessionId;
        const effectiveId = sessionId || PENDING_SESSION_KEY;
        setSessionThinkingBudget(effectiveId, option.id);
        trackLog("per_session.thinking_changed", "INFO", { budget: option.id }, sessionId ?? undefined, "per-session");
        trackMetric("per_session.thinking_changed", "count", 1, { budget: option.id });
      }
      setOpen(false);
    },
    [setThinkingBudget],
  );

  if (!supportsNativeThinking) return null;

  return (
    <div className="relative">
      {/* Chip */}
      <SelectorChip
        icon={Brain}
        label={thinkingBudget !== "off" ? current.label : ""}
        active={open || thinkingBudget !== "off"}
        color={current.chipColor}
        open={open}
        showChevron
        onClick={() => setOpen(!open)}
        title={`Thinking: ${current.label} — ${current.description}`}
      />

      {/* Dropdown — abre para cima */}
      {open && (
        <>
          <DropdownBackdrop onClose={closeDropdown} className="z-30" />
          <DropdownPanel
            title="Nível de análise"
            subtitle={supportsNativeThinking ? "Thinking nativo" : "Via prompt"}
            direction="up"
            width="md"
            className="right-0"
          >
            {thinkingOptions.map((option) => (
              <DropdownRow
                key={option.id}
                icon={<div className={cn("h-2.5 w-2.5 rounded-full", option.dotColor)} />}
                label={option.label}
                description={option.description}
                active={option.id === thinkingBudget}
                trailing={
                  option.id === thinkingBudget
                    ? <Check className="h-3.5 w-3.5 text-primary" />
                    : undefined
                }
                onClick={() => handleSelect(option)}
              />
            ))}
          </DropdownPanel>
        </>
      )}
    </div>
  );
}
