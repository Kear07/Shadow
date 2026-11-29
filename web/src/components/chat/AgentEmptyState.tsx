"use client";
import { useState, useCallback, useRef, useEffect } from "react";
import { useChatStore } from "@/store/chatStore";
import { useAgentStore } from "@/store/agentStore";
import { useSettingsStore } from "@/store/settingsStore";
import { cn } from "@/lib/utils";
import { IconButton, Button, Skeleton, SectionHeader, TextDivider } from "@/design-system";
import { ArrowRight, Code2, Briefcase, AlertCircle } from "lucide-react";
import { fetchAgentPresets, type AgentPreset } from "@/lib/agentPresets";
import { getAgentAvatar } from "@/lib/agentAvatars";

// ── Thematic categories ────────────────────────────────────────────────────
// Each preset role is assigned to one of two visual blocks.

const ENGINEERING_ROLES = new Set([
  "Arquiteto de Software",
  "Desenvolvedor Full Stack",
  "Engenheiro DevOps",
  "Desenvolvedor Backend",
  "Desenvolvedor Frontend",
  "Engenheiro de Dados",
  "Engenheiro de Segurança",
  "SRE",
  "QA / Tester",
  "Assistente Geral",
]);

const BUSINESS_ROLES = new Set([
  "Product Manager",
  "Growth Marketing",
  "Redator / Copywriter",
  "Pesquisador",
  "Jurídico",
  "RH / People",
  "Designer",
  "Financeiro",
]);

interface PresetCategory {
  key: string;
  label: string;
  icon: React.ReactNode;
  roles: Set<string>;
}

const CATEGORIES: PresetCategory[] = [
  {
    key: "engineering",
    label: "Engenharia & Tech",
    icon: <Code2 className="h-3.5 w-3.5" />,
    roles: ENGINEERING_ROLES,
  },
  {
    key: "business",
    label: "Negócios & Operações",
    icon: <Briefcase className="h-3.5 w-3.5" />,
    roles: BUSINESS_ROLES,
  },
];

/**
 * Step 1 — Agent creation entry point.
 *
 * Two paths:
 * 1. "Crie do zero": user types a free-form description → AI generates agent → Step 2
 * 2. "Escolha um modelo": user clicks a preset card → Step 2 pre-filled
 */
export function AgentEmptyState() {
  const [description, setDescription] = useState("");
  const [presets, setPresets] = useState<AgentPreset[]>([]);
  const [presetsLoading, setPresetsLoading] = useState(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const setCreatingAgent = useChatStore((s) => s.setCreatingAgent);
  const setPendingAgentDescription = useAgentStore((s) => s.setPendingAgentDescription);
  const setPendingPreset = useAgentStore((s) => s.setPendingPreset);
  const setPendingGeneration = useAgentStore((s) => s.setPendingGeneration);
  const selectedModel = useSettingsStore((s) => s.selectedModel);

  // AI generation requires a selected model/provider
  const hasModel = Boolean(selectedModel);

  useEffect(() => {
    const timer = setTimeout(() => textareaRef.current?.focus(), 150);
    return () => clearTimeout(timer);
  }, []);

  // Fetch presets from ghost-server on mount
  useEffect(() => {
    let cancelled = false;
    void fetchAgentPresets().then((data) => {
      if (!cancelled) {
        setPresets(data);
        setPresetsLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, []);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`; // max ~4 lines
  }, [description]);

  const handleSubmitDescription = useCallback(() => {
    const trimmed = description.trim();
    if (!trimmed) return;
    setPendingPreset(null);
    setPendingAgentDescription(trimmed);
    setPendingGeneration(true); // Signal loader BEFORE mounting the form
    setCreatingAgent(true);
  }, [description, setPendingAgentDescription, setPendingPreset, setPendingGeneration, setCreatingAgent]);

  const handlePresetClick = useCallback(
    (role: string) => {
      setPendingAgentDescription("");
      setPendingGeneration(false); // Presets don't need AI generation
      setPendingPreset(role);
      setCreatingAgent(true);
    },
    [setPendingAgentDescription, setPendingGeneration, setPendingPreset, setCreatingAgent],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSubmitDescription();
      }
    },
    [handleSubmitDescription],
  );

  const canSubmit = description.trim().length > 0 && hasModel;

  // Group presets by category, preserving server order within each group.
  // Presets whose role doesn't match any category fall into the last block.
  const groupedPresets = CATEGORIES.map((cat) => ({
    ...cat,
    presets: presets.filter((p) => cat.roles.has(p.role)),
  }));

  return (
    <div data-testid="agent-empty-state" className="flex flex-col h-full overflow-y-auto">
      {/* ── Everything centered as one block ── */}
      <div className="w-full max-w-2xl mx-auto px-6 pt-[28vh] space-y-5 pb-8">
        {/* Hero headline */}
        <div className="text-center space-y-3">
          <h1 className="text-4xl sm:text-5xl font-extrabold text-foreground tracking-tight leading-[1.1]">
            Agentes de IA
            <br />
            <span className="text-primary">sob medida</span>
          </h1>
          <p className="text-sm text-muted-foreground max-w-sm mx-auto leading-relaxed">
            Descreva o agente que você precisa ou escolha um modelo pronto.
          </p>
        </div>

        {/* Textarea + inline submit */}
        <div className="relative max-w-xl mx-auto">
          <textarea // ds-guardrail-ignore
            data-testid="agent-ai-description"
            ref={textareaRef}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={hasModel
              ? "Descreva o agente que você precisa... Ex: 'um especialista em Go que foca em performance e segurança'"
              : "Selecione um modelo nas configurações para criar agentes com IA"
            }
            rows={1}
            disabled={!hasModel}
            className={cn(
              "w-full pl-4 pr-12 py-3.5 rounded-xl border text-sm resize-none",
              "bg-card/60",
              "border-border/60",
              "placeholder:text-muted-foreground/40",
              "focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40",
              "transition-colors duration-150",
              !hasModel && "opacity-50 cursor-not-allowed",
            )}
          />
          <IconButton
            data-testid="agent-ai-submit"
            onClick={handleSubmitDescription}
            disabled={!canSubmit}
            size="lg"
            variant="ghost"
            className={cn(
              "absolute right-2.5 bottom-2.5 rounded-xl",
              canSubmit
                ? "bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm"
                : "bg-muted text-muted-foreground/30 cursor-not-allowed",
            )}
            title="Criar agente com IA"
          >
            <ArrowRight className="h-4 w-4" />
          </IconButton>
        </div>
        {!hasModel && (
          <div className="flex items-center justify-center gap-1.5 text-xs text-warning/80">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>Selecione um modelo nas configurações para gerar agentes com IA. Modelos prontos abaixo funcionam normalmente.</span>
          </div>
        )}

        {/* ── Divider ── */}
        <TextDivider>ou escolha um modelo pronto</TextDivider>

        {/* ── Preset blocks ── */}
        {presetsLoading ? (
          <PresetSkeleton />
        ) : (
          <div className="space-y-4">
            {groupedPresets.map((group) => (
              <div key={group.key}>
                {/* Section header */}
                <SectionHeader size="lg" className="mb-2.5 px-0.5">
                  <span className="text-muted-foreground/60">{group.icon}</span>
                  {group.label}
                </SectionHeader>
                {/* Compact card grid */}
                <div className="flex flex-wrap gap-2">
                  {group.presets.map((preset) => (
                    <PresetPill
                      key={preset.role}
                      preset={preset}
                      onClick={() => handlePresetClick(preset.role)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Compact preset card (avatar + name pill) ──────────────────────────────

function PresetPill({
  preset,
  onClick,
}: Readonly<{
  preset: AgentPreset;
  onClick: () => void;
}>) {
  const avatarSrc = preset.avatar
    ? `/images/agents/${preset.avatar}`
    : getAgentAvatar(preset.role);

  return (
    <Button
      data-testid={`preset-${preset.role}`}
      variant="ghost"
      onClick={onClick}
      title={preset.summary}
      className={cn(
        "group flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-left h-auto",
        "border-border/40 bg-card/30 hover:bg-card/70",
        "hover:border-primary/30 hover:-translate-y-0.5 hover:shadow-sm",
      )}
    >
      {/* Avatar */}
      <div className="w-6 h-6 rounded-full overflow-hidden shrink-0 ring-1 ring-border/20 bg-muted/20">
        <img
          src={avatarSrc}
          alt={preset.role}
          className="w-full h-full object-cover"
          loading="lazy"
        />
      </div>
      {/* Name */}
      <span className="text-xs font-medium text-foreground/80 group-hover:text-foreground whitespace-nowrap transition-colors duration-150">
        {preset.role}
      </span>
    </Button>
  );
}

// ── Skeleton while loading ────────────────────────────────────────────────

function PresetSkeleton() {
  return (
    <div className="space-y-4">
      {[5, 4].map((count, gi) => (
        <div key={`group-${gi}`}>
          <Skeleton className="h-3 w-32 mb-2.5" />
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: count }).map((_, i) => (
              <div
                key={`skeleton-${gi}-${i}`}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-border/20 bg-card/20"
              >
                <Skeleton className="w-6 h-6 rounded-full" />
                <Skeleton className="h-3 w-20" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
