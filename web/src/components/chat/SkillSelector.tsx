"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { cn } from "@/lib/utils";
import { useSkillsStore, type Skill } from "@/store/skillsStore";
import { useChatStore } from "@/store/chatStore";
import { useFlagsStore } from "@/store/flagsStore";
import { FLAGS } from "@/lib/flag-keys";
import { getSessionDisabledSkills, toggleSessionSkill, PENDING_SESSION_KEY, SESSION_BLOCKLIST_CHANGED } from "@/lib/session-helpers";
import { trackLog, trackMetric } from "@/lib/telemetry";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { Toggle, DropdownBackdrop, SelectorChip, IconButton, SearchInput, SourceToolDot, DropdownPanel, DropdownRow, Spinner, SectionHeader } from "@/design-system";
import {
  Zap,
  ChevronRight,
  Package,
  FolderOpen,
  X,
  FileCode,
} from "lucide-react";
import { SEARCH_THRESHOLD, filterSkillsFull, isSkillEffectivelyEnabled } from "@/components/chat/utils";

/* ─── Category grouping config ─── */

/** Renders the skill row icon based on hasScripts */
function SkillRowIcon({ hasScripts }: Readonly<{ hasScripts?: boolean }>) {
  return hasScripts ? <FileCode className="h-3.5 w-3.5" /> : <Zap className="h-3.5 w-3.5" />;
}

/** Renders agent skills grouped by category or flat */
function AgentSkillsSection({ agentSkillsByCategory, agentSkills, collapsedCategories, toggleCollapse, renderTrailing }: Readonly<{
  agentSkillsByCategory: { cat: string; label: string; items: Skill[] }[] | null;
  agentSkills: Skill[];
  collapsedCategories: Set<string>;
  toggleCollapse: (cat: string) => void;
  renderTrailing: (skill: Skill, uniqueKey: string) => React.ReactNode;
}>) {
  if (agentSkillsByCategory) {
    return (
      <div className="pb-0">
        {agentSkillsByCategory.map((group) => (
          <div key={group.cat}>
            <button // ds-guardrail-ignore
              type="button"
              onClick={() => toggleCollapse(group.cat)}
              className="w-full"
            >
              <SectionHeader
                size="sm"
                icon={Package}
                className="px-2.5 pb-1 pt-1.5 cursor-pointer"
                trailing={
                  <ChevronRight className={cn(
                    "h-3 w-3 text-muted-foreground/40 transition-transform duration-150",
                    !collapsedCategories.has(group.cat) && "rotate-90",
                  )} />
                }
              >
                {group.label}
                <span className="text-muted-foreground/40 ml-0.5 normal-case tracking-normal">{group.items.length}</span>
              </SectionHeader>
            </button>
            {!collapsedCategories.has(group.cat) &&
              group.items.map((skill) => {
                const uniqueKey = `${skill.source}:${skill.slug}`;
                return (
                  <DropdownRow
                    key={uniqueKey}
                    icon={<SkillRowIcon hasScripts={skill.hasScripts} />}
                    label={skill.name}
                    description={skill.description}
                    trailing={renderTrailing(skill, uniqueKey)}
                    title={skill.path}
                  />
                );
              })}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="pb-0">
      <SectionHeader size="sm" icon={Package} className="px-2.5 pb-1 pt-1.5">
        Agent
      </SectionHeader>
      {agentSkills.map((skill) => {
        const uniqueKey = `${skill.source}:${skill.slug}`;
        return (
          <DropdownRow
            key={uniqueKey}
            icon={<SkillRowIcon hasScripts={skill.hasScripts} />}
            label={skill.name}
            description={skill.description}
            trailing={renderTrailing(skill, uniqueKey)}
            title={skill.path}
          />
        );
      })}
    </div>
  );
}

const CATEGORY_LABELS: Record<string, string> = {
  development: "Desenvolvimento",
  security: "Segurança",
  data: "Dados",
  design: "Design",
  devops: "DevOps",
  testing: "Testes",
  qa: "QA",
  documentation: "Documentação",
  "shadow": "Shadow",
  product: "Produto",
  productivity: "Produtividade",
  support: "Suporte",
};

const CATEGORY_ORDER: string[] = [
  "development", "data", "security", "devops", "testing", "qa",
  "design", "product", "productivity", "support", "documentation", "shadow",
];

function getCategoryLabel(cat: string): string {
  if (cat === "_other") return "Outras";
  return CATEGORY_LABELS[cat] || cat.charAt(0).toUpperCase() + cat.slice(1);
}

/** Skill list body — loading/empty/content */
function SkillListContent({ loading, skills, filteredSkills, search, agentSkills, agentSkillsByCategory, collapsedCategories, toggleCollapse, renderTrailing, projectSkills }: Readonly<{
  loading: boolean; skills: Skill[]; filteredSkills: Skill[]; search: string;
  agentSkills: Skill[]; agentSkillsByCategory: { cat: string; label: string; items: Skill[] }[] | null;
  collapsedCategories: Set<string>; toggleCollapse: (cat: string) => void;
  renderTrailing: (skill: Skill, uniqueKey: string) => React.ReactNode;
  projectSkills: Skill[];
}>) {
  if (loading && skills.length === 0) {
    return (
      <div className="flex items-center justify-center py-6 gap-2">
        <Spinner size={14} />
        <span className="text-xs text-muted-foreground">Carregando...</span>
      </div>
    );
  }
  if (filteredSkills.length === 0) {
    return (
      <div className="py-6 text-center">
        <p className="text-xs text-muted-foreground/60">
          {search ? "Nenhum resultado encontrado" : "Nenhuma skill disponível"}
        </p>
      </div>
    );
  }
  return (
    <>
      {agentSkills.length > 0 && (
        <AgentSkillsSection
          agentSkillsByCategory={agentSkillsByCategory} agentSkills={agentSkills}
          collapsedCategories={collapsedCategories} toggleCollapse={toggleCollapse} renderTrailing={renderTrailing}
        />
      )}
      {projectSkills.length > 0 && (
        <div className="pt-0.5">
          <SectionHeader size="sm" icon={FolderOpen} className="px-2.5 pb-1 pt-1.5">Projeto</SectionHeader>
          {projectSkills.map((skill) => {
            const uniqueKey = `${skill.source}:${skill.slug}`;
            return (
              <DropdownRow
                key={uniqueKey}
                icon={skill.hasScripts ? <FileCode className="h-3.5 w-3.5" /> : <Zap className="h-3.5 w-3.5" />}
                label={skill.name} description={skill.description}
                trailing={renderTrailing(skill, uniqueKey)} title={skill.path}
              />
            );
          })}
        </div>
      )}
    </>
  );
}

/**
 * Chip/dropdown de seleção de Skills.
 *
 * Fica acima do input de texto, ao lado do McpSelector.
 * Lista skills agent + project com toggles on/off.
 * Permite remover skills individuais com botão X.
 * Se houver mais de 5 skills, exibe barra de pesquisa.
 * Backend é source of truth — mudanças via ghost-server.
 */
export function SkillSelector() {
  const { skills, loading, removing, toggleSkill, removeSkill, fetchSkills } =
    useSkillsStore();

  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const perSessionEnabled = useFlagsStore((s) => s.isEnabled(FLAGS.PER_SESSION_CONFIG.key));

  // Per-session blocklist — only used when feature flag is ON
  const [sessionDisabled, setSessionDisabled] = useState<string[]>([]);

  // Sync session blocklist when session changes or flag toggles
  useEffect(() => {
    if (perSessionEnabled) {
      const effectiveId = activeSessionId || PENDING_SESSION_KEY;
      setSessionDisabled(getSessionDisabledSkills(effectiveId));
    } else {
      setSessionDisabled([]);
    }
  }, [perSessionEnabled, activeSessionId]);

  // Re-sync when blocklist is modified elsewhere (e.g. future chat-actions skill_session_toggle)
  useEffect(() => {
    if (!perSessionEnabled) return;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.kind !== "skills") return;
      const effectiveId = activeSessionId || PENDING_SESSION_KEY;
      if (detail.sessionId === effectiveId) {
        setSessionDisabled(getSessionDisabledSkills(effectiveId));
      }
    };
    window.addEventListener(SESSION_BLOCKLIST_CHANGED, handler);
    return () => window.removeEventListener(SESSION_BLOCKLIST_CHANGED, handler);
  }, [perSessionEnabled, activeSessionId]);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  // Category filter — null means "Tudo" (all selected)
  const [selectedCategories, setSelectedCategories] = useState<Set<string> | null>(null);

  // Lock list height on first render to prevent layout jump when filtering/searching
  const listRef = useRef<HTMLDivElement>(null);
  const [listMinHeight, setListMinHeight] = useState<number | undefined>(undefined);

  // Collapsed category groups
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(new Set());

  // Load on mount
  useEffect(() => {
    void fetchSkills();
  }, [fetchSkills]);

  // Re-fetch on open
  useEffect(() => {
    if (open) void fetchSkills();
  }, [open, fetchSkills]);

  // Focus search on open
  useEffect(() => {
    if (open && skills.length > SEARCH_THRESHOLD) {
      const t = setTimeout(() => searchRef.current?.focus(), 50);
      return () => clearTimeout(t);
    }
    if (!open) {
      setSearch("");
      setSelectedCategories(null);
      setCollapsedCategories(new Set());
      setListMinHeight(undefined);
    }
  }, [open, skills.length]);

  // Lock the list height after first paint so filtering/searching doesn't shrink the dropdown
  useEffect(() => {
    if (open && listMinHeight === undefined && listRef.current) {
      const h = listRef.current.scrollHeight;
      if (h > 0) setListMinHeight(h);
    }
  }, [open, listMinHeight, skills.length]);

  const closeDropdown = useCallback(() => setOpen(false), []);
  useEscapeKey(closeDropdown, open);

  // Compute effective enabled state: globally enabled AND not session-blocked
  const isEffectivelyEnabled = useCallback(
    (skill: { slug: string; source: string; enabled: boolean }) =>
      isSkillEffectivelyEnabled(skill, perSessionEnabled, sessionDisabled),
    [perSessionEnabled, sessionDisabled],
  );

  const handleToggle = useCallback(
    (skill: Skill) => {
      if (perSessionEnabled) {
        const effectiveId = activeSessionId || PENDING_SESSION_KEY;
        const uniqueId = `${skill.source}:${skill.slug}`;
        toggleSessionSkill(effectiveId, uniqueId);
        const updated = getSessionDisabledSkills(effectiveId);
        const nowDisabled = updated.includes(uniqueId);
        setSessionDisabled(updated);
        trackLog("per_session.skill_toggled", "INFO", {
          action: nowDisabled ? "disabled" : "enabled",
          skill_id: uniqueId,
          skill_source: skill.source,
        }, activeSessionId ?? undefined, "per-session");
        trackMetric("per_session.skill_toggled", "count", 1, {
          action: nowDisabled ? "disabled" : "enabled",
          skill_source: skill.source,
        });
      } else {
        void toggleSkill(skill.slug, skill.source, !skill.enabled);
      }
    },
    [perSessionEnabled, activeSessionId, toggleSkill],
  );

  const activeCount = skills.filter((s) => isEffectivelyEnabled(s)).length;
  const showSearch = skills.length > SEARCH_THRESHOLD;

  // Available categories from skills (sorted by CATEGORY_ORDER)
  const availableCategories = useMemo(() => {
    const cats = new Set<string>();
    for (const s of skills) {
      if (s.source === "agent") {
        cats.add(s.metadata?.category || "_other");
      }
    }
    return [...cats].sort((a, b) => {
      if (a === "_other") return 1;
      if (b === "_other") return -1;
      const ai = CATEGORY_ORDER.indexOf(a);
      const bi = CATEGORY_ORDER.indexOf(b);
      if (ai !== -1 && bi !== -1) return ai - bi;
      if (ai !== -1) return -1;
      if (bi !== -1) return 1;
      return a.localeCompare(b);
    });
  }, [skills]);

  const showCategoryFilter = availableCategories.length > 1;

  const handleCategoryToggle = useCallback((cat: string) => {
    setSelectedCategories((prev) => {
      if (cat === "__all__") {
        return prev === null ? new Set<string>() : null;
      }
      if (prev === null) {
        return new Set([cat]);
      }
      const current = new Set([...prev].filter((c) => availableCategories.includes(c)));
      if (current.has(cat)) {
        current.delete(cat);
      } else {
        current.add(cat);
      }
      if (current.size >= availableCategories.length) return null;
      return current;
    });
  }, [availableCategories]);

  const toggleCollapse = useCallback((cat: string) => {
    setCollapsedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  }, []);

  // Filter skills by search + category
  const filteredSkills = useMemo(() => {
    let result = filterSkillsFull(skills, search);
    if (selectedCategories !== null) {
      const validSelected = new Set([...selectedCategories].filter((c) => availableCategories.includes(c)));
      result = result.filter((s) => {
        if (s.source !== "agent") return true;
        const cat = s.metadata?.category || "_other";
        return validSelected.has(cat);
      });
    }
    return result;
  }, [skills, search, selectedCategories, availableCategories]);

  // Group filtered skills by source
  const agentSkills = useMemo(
    () => filteredSkills.filter((s) => s.source === "agent"),
    [filteredSkills],
  );
  const projectSkills = useMemo(
    () => filteredSkills.filter((s) => s.source === "project"),
    [filteredSkills],
  );

  // Sub-group agent skills by category when multiple categories exist
  const agentSkillsByCategory = useMemo(() => {
    const byCat = new Map<string, Skill[]>();
    for (const s of agentSkills) {
      const cat = s.metadata?.category || "_other";
      const arr = byCat.get(cat);
      if (arr) arr.push(s);
      else byCat.set(cat, [s]);
    }
    if (byCat.size <= 1) return null;
    const sorted = [...byCat.entries()].sort(([a], [b]) => {
      if (a === "_other") return 1;
      if (b === "_other") return -1;
      const ai = CATEGORY_ORDER.indexOf(a);
      const bi = CATEGORY_ORDER.indexOf(b);
      if (ai !== -1 && bi !== -1) return ai - bi;
      if (ai !== -1) return -1;
      if (bi !== -1) return 1;
      return a.localeCompare(b);
    });
    return sorted.map(([cat, items]) => ({
      cat,
      label: getCategoryLabel(cat),
      items,
    }));
  }, [agentSkills]);

  // Hide if no skills
  if (skills.length === 0 && !loading) return null;

  /** Render trailing controls for a skill row */
  const renderTrailing = (skill: Skill, uniqueKey: string) => {
    const isRemoving = removing === uniqueKey;
    return (
      <>
        <SourceToolDot tool={skill.sourceTool} showAbbr />
        <IconButton
          variant="destructive"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            void removeSkill(skill.slug, skill.source);
          }}
          disabled={isRemoving}
          className={cn(
            "opacity-0 group-hover:opacity-100",
            isRemoving && "opacity-100 cursor-wait",
          )}
          title={`Remover ${skill.name}`}
        >
          {isRemoving ? <Spinner size={14} /> : <X className="h-3.5 w-3.5" />}
        </IconButton>
        <Toggle
          checked={isEffectivelyEnabled(skill)}
          onChange={() => handleToggle(skill)}
          color="warning"
          label={`Ativar/desativar ${skill.name}`}
        />
      </>
    );
  };

  return (
    <div ref={dropdownRef} className="relative">
      {/* Chip */}
      <SelectorChip
        icon={Zap}
        label="Skills"
        count={activeCount}
        color="warning"
        open={open}
        onClick={() => setOpen(!open)}
      />

      {/* Dropdown — opens upward */}
      {open && (
        <>
          <DropdownBackdrop onClose={() => setOpen(false)} className="z-30" />
          <DropdownPanel
            title="Skills"
            subtitle={`${activeCount} de ${skills.length} ativa${activeCount !== 1 ? "s" : ""} — afeta o system prompt`}
            search={showSearch || showCategoryFilter ? (
              <div className="space-y-1.5">
                {showSearch && (
                  <SearchInput
                    ref={searchRef}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onClear={() => setSearch("")}
                    placeholder="Buscar skill..."
                    compact
                  />
                )}
                {showCategoryFilter && (
                  <div className="flex flex-wrap gap-1 max-h-[48px] overflow-y-auto scrollbar-none">
                    <button // ds-guardrail-ignore
                      onClick={() => handleCategoryToggle("__all__")}
                      className={cn(
                        "px-2 py-0.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap",
                        selectedCategories === null
                          ? "bg-warning/15 text-warning"
                          : "bg-muted/50 text-muted-foreground/50 hover:text-foreground hover:bg-muted/80",
                      )}
                    >
                      Tudo
                    </button>
                    {availableCategories.map((cat) => (
                      <button // ds-guardrail-ignore
                        key={cat}
                        onClick={() => handleCategoryToggle(cat)}
                        className={cn(
                          "px-2 py-0.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap",
                          (selectedCategories === null || selectedCategories.has(cat))
                            ? "bg-warning/15 text-warning"
                            : "bg-muted/50 text-muted-foreground/50 hover:text-foreground hover:bg-muted/80",
                        )}
                      >
                        {getCategoryLabel(cat)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : undefined}
            footer="Skills com scripts/ viram ferramentas"
            direction="up"
            width="lg"
          >
            <div ref={listRef} style={listMinHeight ? { minHeight: listMinHeight } : undefined}>
              <SkillListContent loading={loading} skills={skills} filteredSkills={filteredSkills} search={search} agentSkills={agentSkills} agentSkillsByCategory={agentSkillsByCategory} collapsedCategories={collapsedCategories} toggleCollapse={toggleCollapse} renderTrailing={renderTrailing} projectSkills={projectSkills} />
            </div>
          </DropdownPanel>
        </>
      )}
    </div>
  );
}
