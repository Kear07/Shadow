"use client";
import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useChatStore } from "@/store/chatStore";
import { useAgentStore } from "@/store/agentStore";
import { useSkillsStore } from "@/store/skillsStore";
import { useSettingsStore } from "@/store/settingsStore";
import { cn } from "@/lib/utils";
import { ArrowLeft, Sparkles } from "lucide-react";
import { Button, IconButton, Spinner, Tabs } from "@/design-system";
import type { BehaviorSliders, CustomAgent } from "@shadow/shared";
import { DEFAULT_BEHAVIOR_SLIDERS } from "@shadow/shared";
import { getAgentAvatar } from "@/lib/agentAvatars";
import { generateAgentFromDescription, type GeneratedAgent } from "@/lib/agentCreator";
import { getAgentPreset, fetchAgentPresets } from "@/lib/agentPresets";
import {
  EMPTY_SECTIONS,
  parseBehavior,
  serializeBehavior,
  type BehaviorSections,
} from "@/lib/agentBehavior";
import {
  hasNonDefaultSliders,
  buildAgentMetadata,
  deserializeSliders,
  parseAgentMetadata,
} from "@/lib/behaviorSliders";

import {
  AgentPreviewCard,
  AgentGenerationLoader,
  BehaviorDomainSection,
  PersonalitySlidersSection,
  SkillsPickerSection,
} from "./agent-form";

// ── Constants ────────────────────────────────────────────────────────────────

/** Resolve user-facing error message from AI generation failure */
function resolveGenerationErrorMessage(err: unknown): string {
  if (err instanceof TypeError && err.message === "Failed to fetch") {
    return "Não foi possível conectar ao servidor. Verifique se o ghost-server está rodando.";
  }
  if (err instanceof Error) return err.message;
  return "Erro desconhecido ao gerar agente.";
}

/** Timeout for AI agent generation in milliseconds (30 s) */
const GENERATION_TIMEOUT_MS = 30_000;

// ── Tabs ─────────────────────────────────────────────────────────────────────

const FORM_TABS = [
  { id: "domain", label: "Domínio" },
  { id: "personality", label: "Personalidade" },
  { id: "skills", label: "Skills" },
] as const;

type FormTabId = (typeof FORM_TABS)[number]["id"];

// ── Component ────────────────────────────────────────────────────────────────

/**
 * Step 2 — Agent editor with inline-editable preview card.
 *
 * Entry paths:
 * 1. From description (AI-generated): pendingAgentDescription is set → calls /agent/generate
 * 2. From preset: pendingPreset is set → pre-fills with hardcoded data
 * 3. From duplicate: pendingDuplicateAgent is set → pre-fills from existing agent
 */
export function AgentCreationForm() {
  const setViewingAgent = useChatStore((s) => s.setViewingAgent);
  const setCreatingAgent = useChatStore((s) => s.setCreatingAgent);
  const createAgentOnServer = useAgentStore((s) => s.createAgent);
  const updateAgentOnServer = useAgentStore((s) => s.updateAgent);
  const editingAgentId = useAgentStore((s) => s.editingAgentId);
  const setEditingAgent = useAgentStore((s) => s.setEditingAgent);
  const editingAgent = useAgentStore((s) =>
    s.editingAgentId ? s.agents.find((a) => a.id === s.editingAgentId) : undefined,
  );
  const pendingDescription = useAgentStore((s) => s.pendingAgentDescription);
  const pendingPreset = useAgentStore((s) => s.pendingPreset);
  const pendingGeneration = useAgentStore((s) => s.pendingGeneration);
  const pendingDuplicate = useAgentStore((s) => s.pendingDuplicateAgent);
  const setPendingDescription = useAgentStore((s) => s.setPendingAgentDescription);
  const setPendingPreset = useAgentStore((s) => s.setPendingPreset);
  const setPendingGeneration = useAgentStore((s) => s.setPendingGeneration);
  const setPendingDuplicateAgent = useAgentStore((s) => s.setPendingDuplicateAgent);
  const { skills, loading: loadingSkills, fetchSkills } = useSkillsStore();

  const isEditMode = !!editingAgentId;

  // ── Form state ──
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [emoji, setEmoji] = useState("🤖");
  const [avatar, setAvatar] = useState(getAgentAvatar("Assistente Geral"));
  const [summary, setSummary] = useState("");
  const [behaviorSections, setBehaviorSections] = useState<BehaviorSections>({
    ...EMPTY_SECTIONS,
  });
  const [sliders, setSliders] = useState<BehaviorSliders>({ ...DEFAULT_BEHAVIOR_SLIDERS });
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);

  // ── UI state ──
  const [isGenerating, setIsGenerating] = useState(() => pendingGeneration);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [activeTab, setActiveTab] = useState<FormTabId>("domain");
  const [showValidation, setShowValidation] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  // Capture initial values in refs so Strict Mode double-mount doesn't lose them
  const initialDescriptionRef = useRef(pendingDescription);
  const initialDuplicateRef = useRef(pendingDuplicate);
  const initialPresetRef = useRef(pendingPreset);

  // ── Load skills ──
  useEffect(() => {
    if (skills.length === 0) void fetchSkills();
  }, [skills.length, fetchSkills]);

  const enabledSkills = useMemo(
    () =>
      skills
        .filter((s) => s.enabled)
        .filter((s, i, arr) => arr.findIndex((x) => x.slug === s.slug) === i),
    [skills],
  );

  // ── Pre-fill helpers ──

  /** Pre-fill form from a duplicated agent */
  const prefillFromDuplicate = useCallback((dup: CustomAgent) => {
    setName(dup.name);
    setRole(dup.role ?? "");
    setEmoji(dup.emoji ?? "🤖");
    setAvatar(dup.avatar || getAgentAvatar(dup.role ?? "Assistente Geral"));
    setBehaviorSections(dup.behavior ? parseBehavior(dup.behavior) : { ...EMPTY_SECTIONS });
    setSelectedSkills(dup.skillSlugs ?? []);
    const meta = dup.metadata ? parseAgentMetadata(dup.metadata) : null;
    if (meta?.sliders) setSliders({ ...DEFAULT_BEHAVIOR_SLIDERS, ...meta.sliders });
    setSummary(meta?.summary ?? "");
  }, []);

  /** Pre-fill form from a preset role */
  const prefillFromPreset = useCallback((preset: string) => {
    const applyPreset = (presetRole: string) => {
      const presetData = getAgentPreset(presetRole);
      if (presetData) {
        setName(presetData.name);
        setRole(presetData.role);
        setAvatar(presetData.avatar ? `/images/agents/${presetData.avatar}` : getAgentAvatar(presetData.role));
        setEmoji(presetData.emoji ?? "🤖");
        setSummary(presetData.summary);
        setBehaviorSections(parseBehavior(presetData.behavior));
        setSliders(deserializeSliders(presetData.sliders));
      } else {
        setName(presetRole);
        setRole(presetRole);
        setEmoji("🤖");
        setAvatar(getAgentAvatar(presetRole));
        setSummary("");
        setBehaviorSections({ ...EMPTY_SECTIONS });
        setSliders({ ...DEFAULT_BEHAVIOR_SLIDERS });
      }
    };

    if (getAgentPreset(preset)) {
      applyPreset(preset);
    } else {
      void fetchAgentPresets().then(() => applyPreset(preset));
    }
  }, []);

  // ── Pre-fill form when editing an existing agent ──
  useEffect(() => {
    if (!editingAgent) return;
    setName(editingAgent.name);
    setRole(editingAgent.role ?? "");
    setEmoji(editingAgent.emoji ?? "🤖");
    setAvatar(editingAgent.avatar || getAgentAvatar(editingAgent.role ?? "Assistente Geral"));
    setBehaviorSections(editingAgent.behavior ? parseBehavior(editingAgent.behavior) : { ...EMPTY_SECTIONS });
    setSelectedSkills(editingAgent.skillSlugs ?? []);

    const meta = editingAgent.metadata ? parseAgentMetadata(editingAgent.metadata) : null;
    if (meta?.sliders) {
      setSliders({ ...DEFAULT_BEHAVIOR_SLIDERS, ...meta.sliders });
    } else {
      setSliders({ ...DEFAULT_BEHAVIOR_SLIDERS });
    }
    setSummary(meta?.summary ?? "");
  }, [editingAgent]);

  // ── Run AI generation ──
  const runGeneration = useCallback(
    (description: string) => {
      abortRef.current?.abort();

      setIsGenerating(true);
      setGenerationError(null);

      const abort = new AbortController();
      abortRef.current = abort;

      const timeout = setTimeout(() => abort.abort(), GENERATION_TIMEOUT_MS);

      const selectedModel = useSettingsStore.getState().selectedModel ?? "";
      const [providerID, ...rest] = selectedModel.split("/");
      const modelID = rest.join("/");

      generateAgentFromDescription(
        description,
        abort.signal,
        providerID && modelID ? { providerID, modelID } : undefined,
      )
        .then((generated: GeneratedAgent) => {
          if (abort.signal.aborted) return;
          setName(generated.name);
          setRole(generated.role);
          setEmoji(generated.emoji ?? "🤖");
          setAvatar(generated.avatar || getAgentAvatar(generated.role));
          setSummary(generated.summary);
          setBehaviorSections(parseBehavior(generated.behavior));
          setSliders(deserializeSliders(generated.sliders));
          setIsGenerating(false);
          setPendingGeneration(false);
        })
        .catch((err) => {
          if (abort.signal.aborted) {
            if (abortRef.current === abort) {
              setGenerationError("A geração demorou mais de 30 segundos. Tente novamente.");
              setIsGenerating(false);
              setPendingGeneration(false);
            }
            return;
          }
          console.error("[AgentCreationForm] AI generation failed:", err);
          setGenerationError(resolveGenerationErrorMessage(err));
          setIsGenerating(false);
          setPendingGeneration(false);
        })
        .finally(() => {
          clearTimeout(timeout);
          if (abortRef.current === abort) abortRef.current = null;
        });
    },
    [setPendingGeneration],
  );

  // ── Handle entry: duplicate vs preset vs AI generation ──
  useEffect(() => {
    const dup = initialDuplicateRef.current;
    const preset = initialPresetRef.current;

    if (dup) {
      prefillFromDuplicate(dup);
      setPendingDuplicateAgent(null);
      return;
    }

    if (preset) {
      prefillFromPreset(preset);
      setPendingPreset(null);
      setPendingDescription("");
      return;
    }

    const description = initialDescriptionRef.current;
    if (!description) return;

    runGeneration(description);
    setPendingDescription("");

    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [runGeneration, setPendingDescription, setPendingDuplicateAgent, setPendingPreset, prefillFromDuplicate, prefillFromPreset]);

  // ── Retry handler ──
  const handleRetry = useCallback(() => {
    const description = initialDescriptionRef.current;
    if (!description) return;
    runGeneration(description);
  }, [runGeneration]);

  // ── Handlers ──

  const handleSkillsChange = useCallback((slugs: string[]) => {
    setSelectedSkills(slugs);
  }, []);

  const handleSlidersChange = useCallback((next: BehaviorSliders) => {
    setSliders(next);
  }, []);

  const canCreate = name.trim().length > 0 && role.trim().length > 0;

  const handleCreate = async () => {
    if (!canCreate || isCreating) {
      setShowValidation(true);
      return;
    }
    setIsCreating(true);

    const behavior = serializeBehavior(behaviorSections);
    const metadata = buildAgentMetadata(summary, sliders);
    const payload = {
      name: name.trim(), role: role.trim(), emoji, avatar,
      behavior: behavior.trim() || undefined,
      skillSlugs: selectedSkills,
      metadata: metadata || undefined,
    };

    try {
      const resultId = isEditMode && editingAgentId
        ? (await updateAgentOnServer(editingAgentId, payload)).id
        : (await createAgentOnServer({ id: crypto.randomUUID(), ...payload })).id;

      if (isEditMode) setEditingAgent(null);
      setViewingAgent(resultId);
    } catch (err) {
      console.error(isEditMode ? "Erro ao atualizar agente:" : "Erro ao criar agente:", err);
      setIsCreating(false);
    }
  };

  const handleBack = () => {
    abortRef.current?.abort();
    setPendingDescription("");
    setPendingPreset(null);

    if (isEditMode) {
      setEditingAgent(null);
      useChatStore.setState({
        creatingAgent: false,
        viewingAgentId: null,
        settingsOpen: true,
        settingsTab: "agents",
      });
    } else {
      setEditingAgent(null);
      setCreatingAgent(false);
    }
  };

  // ── Tab badges ──
  const personalityBadge = hasNonDefaultSliders(sliders) ? "customizado" : undefined;
  const skillsBadge = selectedSkills.length > 0 ? String(selectedSkills.length) : undefined;
  const tabBadgeMap: Record<string, string | undefined> = {
    personality: personalityBadge,
    skills: skillsBadge,
  };

  // ── Render ──

  if (!isEditMode && (isGenerating || generationError)) {
    return (
      <AgentGenerationLoader
        error={generationError}
        onRetry={handleRetry}
        onCancel={handleBack}
      />
    );
  }

  return (
    <div data-testid="agent-creation-form" className="flex flex-col items-center h-full px-6 py-8 overflow-y-auto animate-chat-area-enter">
      <div className="w-full max-w-2xl space-y-6">
        {/* ── Header ── */}
        <div className="flex items-center gap-3">
          <IconButton
            data-testid="agent-form-back"
            onClick={handleBack}
            size="md"
            variant="ghost"
            className="rounded-lg"
            title="Voltar"
          >
            <ArrowLeft className="h-4 w-4" />
          </IconButton>
          <div>
            <h2 className="text-base font-semibold text-foreground">
              {isEditMode ? "Editar Agente" : "Novo Agente"}
            </h2>
            <p className="text-xs text-muted-foreground">
              {isEditMode ? "Altere o que precisar e salve" : "Revise e customize antes de criar"}
            </p>
          </div>
        </div>

        {/* ── Preview Card (identity) ── */}
        <AgentPreviewCard
          name={name}
          onNameChange={setName}
          role={role}
          onRoleChange={setRole}
          avatar={avatar}
          onAvatarChange={setAvatar}
          summary={summary}
          onSummaryChange={setSummary}
          showValidation={showValidation}
        />

        {/* ── Tabs: Domínio / Personalidade / Skills ── */}
        <Tabs
          items={FORM_TABS.map((tab) => {
            const badge = tabBadgeMap[tab.id];

            return {
              id: tab.id,
              label: tab.label,
              badge: badge ? (
                <span
                  title={String(badge)}
                  className="inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-muted px-1.5 py-0.5 text-xs font-medium leading-none text-muted-foreground"
                >
                  {badge}
                </span>
              ) : undefined,
            };
          })}
          activeId={activeTab}
          onTabChange={(id) => setActiveTab(id as FormTabId)}
        />

        {/* ── Tab Content ── */}
        <div className="min-h-[200px]">
          {activeTab === "domain" && (
            <BehaviorDomainSection
              sections={behaviorSections}
              onChange={setBehaviorSections}
            />
          )}

          {activeTab === "personality" && (
            <PersonalitySlidersSection
              sliders={sliders}
              onChange={handleSlidersChange}
            />
          )}

          {activeTab === "skills" && (
            <SkillsPickerSection
              skills={enabledSkills}
              loading={loadingSkills}
              selected={selectedSkills}
              onChange={handleSkillsChange}
            />
          )}
        </div>

        {/* ── Save Button ── */}
        <Button
          data-testid="agent-save-btn"
          onClick={handleCreate}
          disabled={isCreating}
          className={cn(
            "w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-medium h-auto",
            canCreate && !isCreating
              ? "bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm"
              : "bg-muted text-muted-foreground cursor-not-allowed",
          )}
        >
          {isCreating ? (
            <>
              <Spinner size={14} className="text-primary-foreground" />
              {isEditMode ? "Atualizando..." : "Criando..."}
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" />
              {isEditMode ? "Atualizar Agente" : "Criar Agente"}
            </>
          )}
        </Button>

        {/* Bottom padding for scroll */}
        <div className="h-4" />
      </div>
    </div>
  );
}
