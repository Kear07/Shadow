"use client";

import { memo, useState, useMemo, useCallback } from "react";
import {
  Button,
  HoverDetail,
  InfoHint,
  SearchInput,
  SelectionCard,
  Spinner,
} from "@/design-system";
import { cn } from "@/lib/utils";
import { Zap, ChevronDown, ChevronUp, Check, FolderOpen, ExternalLink } from "lucide-react";
import type { Skill } from "@/store/skillsStore";

/** How many skills to show before "Mostrar mais" */
const INITIAL_VISIBLE = 8;

interface SkillsPickerSectionProps {
  skills: Skill[];
  loading: boolean;
  selected: string[];
  onChange: (slugs: string[]) => void;
}

export const SkillsPickerSection = memo(function SkillsPickerSection({
  skills,
  loading,
  selected,
  onChange,
}: Readonly<SkillsPickerSectionProps>) {
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(false);

  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const filteredSkills = useMemo(() => {
    if (!search.trim()) return skills;
    const q = search.toLowerCase();
    return skills.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        (s.description ?? "").toLowerCase().includes(q),
    );
  }, [skills, search]);

  // Sort selected first ONLY on initial render (edit mode with pre-existing selection).
  // After that, keep original order so toggling doesn't reorder the list.
  const [initialSelected] = useState(() => new Set(selected));

  const sortedSkills = useMemo(() => {
    if (initialSelected.size === 0) return filteredSkills;
    const sel = filteredSkills.filter((s) => initialSelected.has(s.slug));
    const rest = filteredSkills.filter((s) => !initialSelected.has(s.slug));
    return [...sel, ...rest];
  }, [filteredSkills, initialSelected]);

  const isSearching = search.trim().length > 0;
  const needsTruncation =
    !isSearching && !showAll && sortedSkills.length > INITIAL_VISIBLE;
  const visibleSkills = needsTruncation
    ? sortedSkills.slice(0, INITIAL_VISIBLE)
    : sortedSkills;
  const hiddenCount = sortedSkills.length - visibleSkills.length;

  const handleToggle = useCallback(
    (slug: string) => {
      onChange(
        selectedSet.has(slug)
          ? selected.filter((s) => s !== slug)
          : [...selected, slug],
      );
    },
    [selected, selectedSet, onChange],
  );

  if (loading) {
    return (
      <div className="flex flex-col items-center gap-2 py-6">
        <Spinner size={14} className="text-muted-foreground/30" />
        <p className="text-xs text-muted-foreground">Carregando skills...</p>
      </div>
    );
  }

  if (skills.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-6 text-center">
        <Zap className="h-6 w-6 text-muted-foreground/20" />
        <p className="text-sm text-muted-foreground">
          Nenhuma skill disponível
        </p>
        <p className="text-xs text-muted-foreground/40">
          Instale skills em Configurações → Skills
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {/* Onboarding hint */}
      {selected.length === 0 && (
        <InfoHint>
          Skills dão{" "}
          <span className="text-foreground font-medium">
            habilidades extras
          </span>{" "}
          ao agente.
          <span className="text-muted-foreground/50">
            {" "}
            Passe o mouse pra ver detalhes.
          </span>
        </InfoHint>
      )}

      {/* Search */}
      {skills.length > INITIAL_VISIBLE && (
        <SearchInput
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setShowAll(true);
          }}
          onClear={() => {
            setSearch("");
            setShowAll(false);
          }}
          placeholder="Buscar skills..."
          compact
          ghost
        />
      )}

      {/* Skills grid — 2 columns */}
      <div className="grid grid-cols-2 gap-1">
        {visibleSkills.map((skill) => {
          const isSelected = selectedSet.has(skill.slug);
          const card = (
            <SelectionCard
              selected={isSelected}
              onClick={() => handleToggle(skill.slug)}
              className="flex items-center gap-2 w-full px-2 py-1.5 text-left"
            >
              <div
                className={cn(
                  "h-3.5 w-3.5 shrink-0 rounded border-[1.5px] flex items-center justify-center transition-colors",
                  isSelected
                    ? "bg-primary border-primary"
                    : "border-muted-foreground/40",
                )}
              >
                {isSelected && (
                  <Check className="h-2.5 w-2.5 text-primary-foreground" />
                )}
              </div>
              <span
                className={cn(
                  "text-sm truncate",
                  isSelected
                    ? "text-foreground font-medium"
                    : "text-muted-foreground",
                )}
              >
                {skill.name}
              </span>
            </SelectionCard>
          );

          if (skill.description) {
            return (
              <HoverDetail
                key={skill.slug}
                detail={<SkillHoverCard skill={skill} />}
                delay={400}
                width="w-72"
                maxHeight="max-h-[26rem]"
                scroll={false}
              >
                {card}
              </HoverDetail>
            );
          }

          return <div key={skill.slug}>{card}</div>;
        })}
      </div>

      {/* Show more / less */}
      {needsTruncation && (
        <Button
          variant="ghost"
          onClick={() => setShowAll(true)}
          className="w-full flex items-center justify-center gap-1 text-xs text-muted-foreground hover:text-foreground h-auto py-1"
        >
          <ChevronDown className="h-3 w-3" />
          Mais {hiddenCount} skills
        </Button>
      )}
      {showAll && !isSearching && sortedSkills.length > INITIAL_VISIBLE && (
        <Button
          variant="ghost"
          onClick={() => setShowAll(false)}
          className="w-full flex items-center justify-center gap-1 text-xs text-muted-foreground hover:text-foreground h-auto py-1"
        >
          <ChevronUp className="h-3 w-3" />
          Mostrar menos
        </Button>
      )}

      {/* No results */}
      {isSearching && filteredSkills.length === 0 && (
        <p className="text-xs text-muted-foreground/50 py-3 text-center">
          Nenhuma skill pra &quot;{search}&quot;
        </p>
      )}
    </div>
  );
});

// ── Rich hover card for skill details ──

const SOURCE_LABELS: Record<string, string> = {
  agent: "Agente",
  project: "Projeto",
  global: "Global",
};

function SkillHoverCard({ skill }: Readonly<{ skill: Skill }>) {
  return (
    <div className="px-3 py-2.5 space-y-2">
      {/* Name + source badge — always visible, never scrolls */}
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium text-foreground">{skill.name}</span>
        <span className="text-xs text-muted-foreground/50 bg-muted/40 px-1.5 py-0.5 rounded">
          {SOURCE_LABELS[skill.source] ?? skill.source}
        </span>
      </div>

      {/* Description — scrollable area */}
      <div className="max-h-60 overflow-y-auto overscroll-contain">
        <p className="text-sm text-muted-foreground leading-relaxed">
          {skill.description}
        </p>
      </div>

      {/* Metadata row — always visible */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 border-t border-border/20">
        {skill.source && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground/50">
            <FolderOpen className="h-3 w-3" />
            <span>{skill.source}</span>
          </div>
        )}
        {skill.githubSource && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground/50">
            <ExternalLink className="h-3 w-3" />
            <span className="truncate max-w-[160px]">{skill.githubSource}</span>
          </div>
        )}
        {skill.hasScripts && (
          <span className="text-xs text-muted-foreground/50">com scripts</span>
        )}
      </div>
    </div>
  );
}
