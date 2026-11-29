"use client";

import { useState, useRef, useCallback, useMemo, useEffect } from "react";
import { cn } from "@/lib/utils";
import { getAvailableModels } from "@/lib/constants";
import type { AvailableModel } from "@/lib/constants";
import { useSettingsStore } from "@/store/settingsStore";
import { useChatStore } from "@/store/chatStore";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { Button, DropdownBackdrop, DropdownPanel, SearchInput, SelectorChip, StatusDot } from "@/design-system";
import { useToastStore } from "@/store/toastStore";
import {
  ChevronRight,
  Cpu,
  Check,
  Search,
} from "lucide-react";
import { GitHubIcon } from "@/components/icons/GitHubIcon";
import { GeminiIcon } from "@/components/icons/GeminiIcon";
import { OllamaIcon } from "@/components/icons/OllamaIcon";
import { OpenAIIcon } from "@/components/icons/OpenAIIcon";
import { getActiveBridge } from "@/store/providerStore";
import type { WolfModelRegistry } from "@/lib/providers/ghost/models";

// ─── AWS Bedrock icon (SVG inline) ──────────────────────────────────────────

import { BedrockIcon } from "@/components/icons/BedrockIcon";

// ─── Provider display metadata ──────────────────────────────────────────────

interface ProviderMeta {
  label: string;
  /** Sort weight — lower = higher in list */
  order: number;
  icon: React.ComponentType<{ className?: string }>;
}

const PROVIDER_META: Record<string, ProviderMeta> = {
  "github-copilot": { label: "GitHub Copilot", order: 0, icon: GitHubIcon },
  "copilot-sdk": { label: "Copilot SDK (CLI)", order: 1, icon: GitHubIcon },
  anthropic: { label: "Anthropic", order: 2, icon: BedrockIcon },
  openai: { label: "OpenAI", order: 3, icon: OpenAIIcon },
  google: { label: "Google", order: 4, icon: GeminiIcon },
  ollama: { label: "Ollama", order: 5, icon: OllamaIcon },
};

export function getProviderMeta(providerId: string): ProviderMeta {
  return PROVIDER_META[providerId] ?? { label: providerId, order: 99, icon: Cpu };
}

/** Extrai a parte do provider de um ID composto ("provider/model"). */
export function providerOf(modelId: string): string {
  const slash = modelId.indexOf("/");
  return slash >= 0 ? modelId.slice(0, slash) : "unknown";
}

// ─── Grouping helper ────────────────────────────────────────────────────────

export interface ProviderGroup {
  id: string;
  label: string;
  order: number;
  models: AvailableModel[];
}

export function groupByProvider(models: AvailableModel[]): ProviderGroup[] {
  const map = new Map<string, AvailableModel[]>();
  for (const m of models) {
    const pid = providerOf(m.id);
    const arr = map.get(pid);
    if (arr) arr.push(m);
    else map.set(pid, [m]);
  }
  return Array.from(map.entries())
    .map(([id, models]) => {
      const meta = getProviderMeta(id);
      return { id, label: meta.label, order: meta.order, models };
    })
    .sort((a, b) => a.order - b.order);
}

/** Filtra grupos de modelos por query de busca (case-insensitive, match em label, description ou nome do provider). */
export function filterGroups(groups: ProviderGroup[], query: string): ProviderGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return groups;
  return groups
    .map((group) => ({
      ...group,
      models: group.models.filter(
        (m) =>
          m.label.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q) ||
          group.label.toLowerCase().includes(q),
      ),
    }))
    .filter((group) => group.models.length > 0);
}

// ─── Component ──────────────────────────────────────────────────────────────

interface ModelSelectorProps {
  /** Direção de abertura do dropdown (default: 'up' — abre acima do botão). */
  dropDirection?: "up" | "down";
  /** Variante de tamanho: 'default' para chips bar, 'compact' para context bar. */
  size?: "default" | "compact";
}

/**
 * Dropdown selector de modelo AI.
 *
 * Modelos são agrupados por provider em seções collapsible.
 * Troca o modelo a qualquer momento — funciona mid-session.
 *
 * Usado no ChatInput (chips bar, dropDirection="up") e na context bar
 * do ChatPanel (dropDirection="down", size="compact").
 */
export function ModelSelector({ dropDirection = "up", size = "default" }: Readonly<ModelSelectorProps>) {
  const defaultModel = useSettingsStore((s) => s.selectedModel);
  const setDefaultModel = useSettingsStore((s) => s.setSelectedModel);
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const sessionsMap = useChatStore((s) => s.sessionsMap);
  const updateSessionModel = useChatStore((s) => s.updateSessionModel);
  const providerReady = useChatStore((s) => s.providerReady);

  const [isOpen, setIsOpen] = useState(false);
  const [models, setModels] = useState(getAvailableModels);
  const [searchQuery, setSearchQuery] = useState("");
  // Track which provider sections are expanded (all open by default)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Modelo efetivo: sessão ativa tem precedência sobre default global
  const sessionModel = useMemo(() => {
    if (!activeSessionId) return null;
    const session = sessionsMap.get(activeSessionId);
    if (session?.providerID && session?.modelID) {
      return `${session.providerID}/${session.modelID}`;
    }
    return null;
  }, [activeSessionId, sessionsMap]);

  const effectiveModel = sessionModel ?? defaultModel;

  // Atualizar modelos quando provider fica pronto
  useEffect(() => {
    if (providerReady) {
      setModels(getAvailableModels());
    }
  }, [providerReady]);

  // Sincronizar models locais quando ModelsTab (ou outro) faz refresh no bridge.
  // Nota: a validação do default global (model inválido → fallback) é feita
  // por validateAndFixSelectedModel() no chatStore na init do provider.
  // NÃO validar aqui — causa race condition quando o user seleciona um modelo
  // que existe no bridge atualizado mas não no models local (stale).
  useEffect(() => {
    // Re-ler do bridge sempre que defaultModel mudar, pra manter a lista fresh
    setModels(getAvailableModels());
  }, [defaultModel]);

  const groups = useMemo(() => groupByProvider(models), [models]);

  // Filtra grupos com base na busca
  const filteredGroups = useMemo(
    () => filterGroups(groups, searchQuery),
    [groups, searchQuery],
  );

  // Encontra o modelo efetivo na lista
  const current = useMemo(() => {
    if (effectiveModel) {
      const found = models.find((m) => m.id === effectiveModel);
      if (found) return found;
    }
    return models[0];
  }, [models, effectiveModel]);

  // ─── Callbacks ──────────────────────────────────

  const closeDropdown = useCallback(() => {
    setIsOpen(false);
    setSearchQuery("");
  }, []);
  useEscapeKey(closeDropdown, isOpen);

  const toggleSection = useCallback((providerId: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(providerId)) next.delete(providerId);
      else next.add(providerId);
      return next;
    });
  }, []);

  const handleSelectModel = useCallback(
    async (modelId: string) => {
      if (modelId === effectiveModel) {
        setIsOpen(false);
        setSearchQuery("");
        return;
      }
      if (activeSessionId) {
        // Sessão ativa: atualizar modelo da sessão (não muda default global)
        const ok = await updateSessionModel(activeSessionId, modelId);
        if (!ok) {
          useToastStore.getState().addToast({
            message: "Falha ao trocar modelo da sessão",
            type: "error",
          });
          return; // mantém dropdown aberto
        }
      } else {
        // Sem sessão: atualizar default global (será usado na próxima sessão)
        setDefaultModel(modelId);
      }
      setIsOpen(false);
      setSearchQuery("");
    },
    [effectiveModel, setDefaultModel, activeSessionId, updateSessionModel],
  );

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
      // Auto-focus no input de busca após abrir
      requestAnimationFrame(() => searchInputRef.current?.focus());
    } else {
      setSearchQuery("");
    }
    setIsOpen(!isOpen);
  }, [isOpen]);

  // ─── Render ─────────────────────────────────────

  const providerMeta = current ? getProviderMeta(providerOf(current.id)) : null;
  const ProviderIcon = providerMeta?.icon ?? Cpu;

  return (
    <div ref={dropdownRef} data-testid="model-selector" className="relative">
      <SelectorChip
        data-testid="model-selector-btn"
        iconNode={<ProviderIcon className="h-3 w-3" />}
        label={current?.label ?? "..."}
        active={isOpen}
        color="muted"
        open={isOpen}
        chevronDirection="down"
        onClick={handleToggle}
        title="Selecionar modelo"
      />

      {isOpen && (
        <>
          <DropdownBackdrop onClose={closeDropdown} className="z-30" />
          {/* ─── Dropdown de seleção de modelo ─── */}
          <div data-testid="model-dropdown">
            <DropdownPanel
              direction={dropDirection}
              width="md"
              className="right-0"
              search={
                <SearchInput
                    ref={searchInputRef}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onClear={() => setSearchQuery('')}
                    placeholder="Buscar modelo..."
                    aria-label="Buscar modelo"
                    compact
                  />
              }
            >
              {filteredGroups.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-muted-foreground/60">
                  Nenhum modelo encontrado
                </div>
              ) : (
              filteredGroups.map((group, gi) => {
                const isCollapsed = collapsed.has(group.id);
                const hasSelected = group.models.some(
                  (m) => m.id === effectiveModel,
                );

                return (
                  <div key={group.id}>
                    {/* Separador entre grupos */}
                    {gi > 0 && (
                      <div className="mx-2 my-1 border-t border-border/40" />
                    )}

                    {/* Header da seção do provider */}
                    <Button
                      variant="ghost"
                      onClick={() => toggleSection(group.id)}
                      className={cn(
                        "w-full flex items-center gap-1.5 px-2.5 py-1.5 h-auto",
                        "text-xs font-semibold uppercase tracking-wider", // ds-guardrail-ignore — interactive toggle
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

                    {/* Itens do modelo */}
                    {!isCollapsed && (
                      <div className="px-1">
                        {group.models.map((model) => (
                          <Button
                            key={model.id}
                            variant="ghost"
                            onClick={() => handleSelectModel(model.id)}
                            className={cn(
                              "w-full flex items-center gap-2.5 px-2.5 py-1.5 h-auto rounded-md text-left justify-start",
                              "hover:bg-muted/50",
                              model.id === effectiveModel && "bg-primary/5",
                            )}
                          >
                            {(() => {
                              const GroupIcon = getProviderMeta(group.id).icon;
                              return <GroupIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50" />;
                            })()}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-sm font-medium text-foreground">
                                  {model.label}
                                </span>
                                {model.thinking && (
                                  <span className="text-xs text-primary/60 font-medium">
                                    thinking
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-muted-foreground/70 mt-0.5 line-clamp-1">
                                {model.description}
                              </p>
                            </div>
                            {model.id === effectiveModel && (
                              <Check className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
                            )}
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              }))}
            </DropdownPanel>
          </div>
        </>
      )}
    </div>
  );
}
