"use client";

/**
 * ModelTierSelector — model selector with tiers (Advanced/Daily/Basic).
 *
 * Replaces ModelSelector when the MODEL_UI_TIERS flag is active.
 * Reuses helpers exported from ModelSelector (groupByProvider, filterGroups,
 * getProviderMeta) — no duplication.
 *
 * Layout: trigger button → popover with tiers (radio group) + collapsible
 * "All models" section + footer with active model.
 */

import { useState, useRef, useCallback, useMemo, useEffect, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { getAvailableModels } from "@/lib/constants";
import { useSettingsStore } from "@/store/settingsStore";
import { useChatStore } from "@/store/chatStore";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import {
  Button,
  DropdownBackdrop,
  DropdownPanel,
  DropdownRow,
  SearchInput,
  SelectorChip,
  StatusDot,
} from "@/design-system";
import { useToastStore } from "@/store/toastStore";
import {
  groupByProvider,
  filterGroups,
  getProviderMeta,
} from "./ModelSelector";
import {
  resolveTierConfigs,
  resolveModelForTier,
  resolveTierFallback,
  detectTierForModel,
  isTierAvailable,
  type TierId,
} from "@/lib/model-tiers";
import {
  ChevronRight,
  Check,
  Lock,
  List,
} from "lucide-react";
import { getActiveBridge } from "@/store/providerStore";
import type { WolfModelRegistry } from "@/lib/providers/ghost/models";

// ─── Component ──────────────────────────────────────────────────────────────

/** Tier status trailing icon */
function TierStatusIcon({ available, active }: Readonly<{ available: boolean; active: boolean }>) {
  if (!available) return <Lock className="h-3 w-3 text-muted-foreground/40 shrink-0" />;
  if (active) return <Check className="h-3.5 w-3.5 text-primary shrink-0" />;
  return null;
}

export function ModelTierSelector() {
  const selectedTier = useSettingsStore((s) => s.selectedTier);
  const setSelectedTier = useSettingsStore((s) => s.setSelectedTier);
  const defaultModel = useSettingsStore((s) => s.selectedModel);
  const setDefaultModel = useSettingsStore((s) => s.setSelectedModel);
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const sessionsMap = useChatStore((s) => s.sessionsMap);
  const updateSessionModel = useChatStore((s) => s.updateSessionModel);
  const providerReady = useChatStore((s) => s.providerReady);

  const [isOpen, setIsOpen] = useState(false);
  const [models, setModels] = useState(getAvailableModels);
  const [searchQuery, setSearchQuery] = useState("");
  const [allModelsOpen, setAllModelsOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Effective model (session > default global)
  const sessionModel = useMemo(() => {
    if (!activeSessionId) return null;
    const session = sessionsMap.get(activeSessionId);
    if (session?.providerID && session?.modelID) {
      return `${session.providerID}/${session.modelID}`;
    }
    return null;
  }, [activeSessionId, sessionsMap]);

  const effectiveModel = sessionModel ?? defaultModel;

  // Refresh models when provider becomes ready
  useEffect(() => {
    if (providerReady) setModels(getAvailableModels());
  }, [providerReady]);

  useEffect(() => {
    setModels(getAvailableModels());
  }, [defaultModel]);

  // Sync selectedTier when model changes externally (e.g. ModelSelector, set_model action, session switch)
  useEffect(() => {
    if (!effectiveModel) return;
    const detected = detectTierForModel(effectiveModel);
    if (detected) {
      if (selectedTier !== detected) setSelectedTier(detected);
    } else {
      if (selectedTier !== 'manual') setSelectedTier('manual');
    }
  }, [effectiveModel, selectedTier, setSelectedTier]);

  // Auto-expand "all models" when tier is manual
  useEffect(() => {
    if (selectedTier === 'manual') setAllModelsOpen(true);
  }, [selectedTier]);

  // Search active state
  const isSearching = searchQuery.trim().length > 0;

  // Models used for tier resolution (original order from getAvailableModels)
  const reorderedModels = models;

  // Groups for "all models" section
  const groups = useMemo(() => groupByProvider(models), [models]);
  const filteredGroups = useMemo(
    () => filterGroups(groups, searchQuery),
    [groups, searchQuery],
  );

  // Current model info
  const currentModel = useMemo(() => {
    if (effectiveModel) {
      const found = models.find((m) => m.id === effectiveModel);
      if (found) return found;
    }
    return models[0];
  }, [models, effectiveModel]);

  // Effective tier label for the current model
  const effectiveTierLabel = useMemo(() => {
    if (!currentModel) return null;
    const detected = detectTierForModel(currentModel.id);
    if (detected) {
      const cfg = resolveTierConfigs().find((t) => t.id === detected);
      return cfg ? cfg.label : null;
    }
    return null;
  }, [currentModel]);

  // ─── Callbacks ──────────────────────────────────

  const closeDropdown = useCallback(() => {
    setIsOpen(false);
    setSearchQuery("");
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);
  useEscapeKey(closeDropdown, isOpen);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  const handleToggle = useCallback(() => {
    if (!isOpen) {
      const bridge = getActiveBridge();
      if (bridge) {
        (bridge.models as WolfModelRegistry)
          .refreshAuth?.()
          .then(() => setModels(getAvailableModels()))
          .catch(() => {});
      }
      setModels(getAvailableModels());
      requestAnimationFrame(() => searchInputRef.current?.focus());
    } else {
      setSearchQuery("");
    }
    setIsOpen(!isOpen);
  }, [isOpen]);

  const applyModel = useCallback(
    async (modelId: string) => {
      if (modelId === effectiveModel) return true;
      if (activeSessionId) {
        const ok = await updateSessionModel(activeSessionId, modelId);
        if (!ok) {
          useToastStore.getState().addToast({
            message: "Falha ao trocar modelo da sessão",
            type: "error",
          });
          return false;
        }
      } else {
        setDefaultModel(modelId);
      }
      return true;
    },
    [effectiveModel, setDefaultModel, activeSessionId, updateSessionModel],
  );

  const handleTierSelect = useCallback(
    async (tierId: TierId) => {
      if (tierId === 'manual') {
        setSelectedTier('manual');
        setAllModelsOpen(true);
        return;
      }
      const result = resolveTierFallback(tierId, reorderedModels);
      if (!result) return;

      const ok = await applyModel(result.model.id);
      if (!ok) return;

      setSelectedTier(result.actualTierId);
      // Close after 200ms delay (clear any pending timer first)
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      closeTimerRef.current = setTimeout(() => {
        closeDropdown();
      }, 200);
    },
    [reorderedModels, applyModel, setSelectedTier, closeDropdown],
  );

  const handleManualModelSelect = useCallback(
    async (modelId: string) => {
      if (modelId === effectiveModel) {
        closeDropdown();
        return;
      }
      const ok = await applyModel(modelId);
      if (!ok) return;

      setSelectedTier('manual');
      closeDropdown();
    },
    [effectiveModel, applyModel, setSelectedTier, closeDropdown],
  );

  const toggleSection = useCallback((providerId: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(providerId)) next.delete(providerId);
      else next.add(providerId);
      return next;
    });
  }, []);

  // ─── Render ─────────────────────────────────────

  // Resolved tier config for the trigger icon
  const triggerTier = useMemo(() => {
    if (currentModel) {
      const detected = detectTierForModel(currentModel.id);
      if (detected) return resolveTierConfigs().find((t) => t.id === detected);
    }
    if (selectedTier !== 'manual') {
      return resolveTierConfigs().find((t) => t.id === selectedTier);
    }
    return undefined;
  }, [selectedTier, currentModel]);

  // Trigger label (text part — icon is via SelectorChip iconNode)
  const triggerLabel = useMemo(() => {
    if (triggerTier) {
      const modelName = currentModel?.label;
      return modelName
        ? `${triggerTier.label} · ${modelName}`
        : triggerTier.label;
    }
    return currentModel?.label ?? "...";
  }, [triggerTier, currentModel]);

  // Footer text
  const footerText = useMemo(() => {
    if (!currentModel) return undefined;
    const base = `Ativo: ${currentModel.label}`;
    return effectiveTierLabel ? `${base} [${effectiveTierLabel}]` : base;
  }, [currentModel, effectiveTierLabel]);

  return (
    <div ref={dropdownRef} data-testid="model-tier-selector" className="relative">
      {/* ─── Trigger ─── */}
      <SelectorChip
        data-testid="model-tier-selector-btn"
        iconNode={triggerTier ? <triggerTier.icon className="h-3 w-3" /> : undefined}
        label={triggerLabel}
        active={isOpen || selectedTier !== 'basic'}
        color="info"
        open={isOpen}
        chevronDirection="down"
        onClick={handleToggle}
        title="Selecionar modelo"
      />

      {isOpen && (
        <>
          <DropdownBackdrop onClose={closeDropdown} />

          {/* ─── Dropdown ─── */}
          <div data-testid="model-tier-dropdown">
            <DropdownPanel
              direction="up"
              width="md"
              className="right-0"
              footer={footerText}
              search={
                <SearchInput
                  ref={searchInputRef}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onClear={() => setSearchQuery("")}
                  placeholder="Buscar modelo..."
                  aria-label="Buscar modelo"
                  compact
                />
              }
            >
              {/* ─── Tier radio group (hidden during search) ─── */}
              {!isSearching && (
                <div role="radiogroup" aria-label="Tier de modelo" className="pt-1 pb-0.5 space-y-0.5">
                  {resolveTierConfigs().map((tier) => {
                    const available = isTierAvailable(tier.id, reorderedModels);
                    const isActive = selectedTier === tier.id;
                    const resolvedModel = resolveModelForTier(tier.id, reorderedModels);

                    return (
                      <button // ds-guardrail-ignore — radio group item, no DS equivalent
                        key={tier.id}
                        role="radio"
                        aria-checked={isActive}
                        disabled={!available}
                        onClick={() => handleTierSelect(tier.id)}
                        className={cn(
                          "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-left transition-colors",
                          available
                            ? "hover:bg-muted/50 cursor-pointer"
                            : "opacity-40 cursor-not-allowed",
                          isActive && "bg-primary/5 ring-1 ring-primary/20",
                        )}
                      >
                        <tier.icon className="h-4 w-4 shrink-0" aria-hidden="true" />

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-medium text-foreground">
                              {tier.label}
                            </span>
                            {resolvedModel && (
                              <span className="text-xs text-muted-foreground/50 font-normal truncate">
                                · {resolvedModel.label}
                              </span>
                            )}
                            {tier.tags.map((tag) => (
                              <span
                                key={tag}
                                className="text-xs px-1 py-px rounded bg-primary/10 text-primary/70 font-medium shrink-0"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                          <p className="text-xs text-muted-foreground/70 mt-0.5 line-clamp-1">
                            {tier.description}
                          </p>
                        </div>

                        <TierStatusIcon available={available} active={isActive} />
                      </button>
                    );
                  })}
                </div>
              )}

              {/* ─── "Todos os modelos" collapsible ──── */}
              {!isSearching && (
                <div className="border-t border-border/40 mt-1">
                  <Button
                    variant="ghost"
                    onClick={() => setAllModelsOpen(!allModelsOpen)}
                    className={cn(
                      "w-full flex items-center gap-1.5 px-2.5 py-1.5 h-auto",
                      "text-xs font-semibold uppercase tracking-wider", // ds-guardrail-ignore — interactive toggle button
                      "text-muted-foreground/70 hover:text-muted-foreground",
                      "select-none",
                    )}
                  >
                    <List className="h-3 w-3" />
                    <span>Todos os modelos</span>
                    <span className="ml-auto text-xs font-normal tabular-nums opacity-60">
                      {models.length}
                    </span>
                    <ChevronRight
                      className={cn(
                        "h-2.5 w-2.5 transition-transform duration-150",
                        allModelsOpen && "rotate-90",
                      )}
                    />
                  </Button>

                  {/* Animated expand */}
                  <div
                    className="tier-models-expand"
                    data-open={allModelsOpen}
                  >
                    <div className="tier-models-expand-inner">
                      <ModelList
                        groups={groups}
                        collapsed={collapsed}
                        effectiveModel={effectiveModel}
                        onSelect={handleManualModelSelect}
                        onToggleSection={toggleSection}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* ─── Search results (replaces tiers) ── */}
              {isSearching && (
                <ModelList
                  groups={filteredGroups}
                  collapsed={collapsed}
                  effectiveModel={effectiveModel}
                  onSelect={handleManualModelSelect}
                  onToggleSection={toggleSection}
                />
              )}
            </DropdownPanel>
          </div>
        </>
      )}
    </div>
  );
}

// ─── ModelList (shared between "all models" and search results) ─────────────

interface ModelListProps {
  groups: ReturnType<typeof groupByProvider>;
  collapsed: Set<string>;
  effectiveModel: string;
  onSelect: (modelId: string) => void;
  onToggleSection: (providerId: string) => void;
}

function ModelList({
  groups,
  collapsed,
  effectiveModel,
  onSelect,
  onToggleSection,
}: Readonly<ModelListProps>) {
  if (groups.length === 0) {
    return (
      <div className="px-3 py-6 text-center text-xs text-muted-foreground/60">
        Nenhum modelo encontrado
      </div>
    );
  }

  return (
    <div className="py-1">
      {groups.map((group, gi) => {
        const isCollapsed = collapsed.has(group.id);
        const hasSelected = group.models.some((m) => m.id === effectiveModel);

        return (
          <div key={group.id}>
            {gi > 0 && <div className="mx-2 my-1 border-t border-border/40" />}

            {/* Provider section header */}
            <Button
              variant="ghost"
              onClick={() => onToggleSection(group.id)}
              className={cn(
                "w-full flex items-center gap-1.5 px-2.5 py-1.5 h-auto",
                "text-xs font-semibold uppercase tracking-wider", // ds-guardrail-ignore — interactive toggle button
                "text-muted-foreground/70 hover:text-muted-foreground",
                "select-none",
              )}
            >
              <ChevronRight
                className={cn(
                  "h-2.5 w-2.5 transition-transform duration-150",
                  !isCollapsed && "rotate-90",
                )}
              />
              <span>{group.label}</span>
              <span className="ml-auto text-xs font-normal tabular-nums opacity-60">
                {group.models.length}
              </span>
              {hasSelected && isCollapsed && (
                <StatusDot color="primary" />
              )}
            </Button>

            {/* Model rows */}
            {!isCollapsed && (
              <div className="px-1">
                {group.models.map((model) => {
                  const GroupIcon = getProviderMeta(group.id).icon;
                  return (
                    <DropdownRow
                      key={model.id}
                      icon={<GroupIcon className="h-3.5 w-3.5" />}
                      label={model.thinking ? `${model.label} · thinking` : model.label}
                      description={model.description}
                      active={model.id === effectiveModel}
                      onClick={() => onSelect(model.id)}
                      trailing={
                        model.id === effectiveModel
                          ? <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                          : undefined
                      }
                    />
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
