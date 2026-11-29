"use client";

import { useState, useRef, useEffect } from "react";
import { NodeViewWrapper } from "@tiptap/react";
import type { NodeViewProps } from "@tiptap/react";
import { createPortal } from "react-dom";
import { useAgentStore } from "@/store/agentStore";
import { useSkillsStore } from "@/store/skillsStore";
import { getAgentAvatarFromAgent } from "@/lib/agentAvatars";
import { Badge } from "@/design-system";
import { Sparkles } from "lucide-react";
import type { MentionKind } from "./mention-node";

// ─── Visual config — matches MarkdownRenderer ─────────────────────

const KIND_COLORS: Record<string, string> = {
  agent: "bg-primary/12 text-primary",
  skill: "bg-purple/12 text-purple",
  mcp: "bg-info/12 text-info",
  tool: "bg-info/12 text-info",
  file: "bg-warning/10 text-warning",
  folder: "bg-warning/10 text-warning",
};

const KIND_PREFIX: Record<string, string> = {
  agent: "@", skill: "/", mcp: "/", tool: "@", file: "/", folder: "/",
};

const KIND_LABEL: Record<string, string> = {
  agent: "Agent", skill: "Skill", mcp: "MCP Server", tool: "Tool", file: "Arquivo", folder: "Pasta",
};

// ─── Main component ─────────────────────────────────────────────────

export function MentionChipView({ node }: Readonly<NodeViewProps>) {
  const kind = (node.attrs.kind as MentionKind) || "agent";
  const label = node.attrs.label || node.attrs.id || "";
  const id = node.attrs.id || "";
  const colors = KIND_COLORS[kind] || KIND_COLORS.agent;
  const prefix = KIND_PREFIX[kind] || "@";

  const chipRef = useRef<HTMLSpanElement>(null);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Native DOM listeners — ProseMirror blocks React synthetic events
  useEffect(() => {
    const el = chipRef.current;
    if (!el) return;

    const onEnter = () => {
      timerRef.current = setTimeout(() => {
        setAnchorRect(el.getBoundingClientRect());
      }, 300);
    };
    const onLeave = () => {
      clearTimeout(timerRef.current);
      setAnchorRect(null);
    };

    el.addEventListener("mouseenter", onEnter);
    el.addEventListener("mouseleave", onLeave);
    return () => {
      clearTimeout(timerRef.current);
      el.removeEventListener("mouseenter", onEnter);
      el.removeEventListener("mouseleave", onLeave);
    };
  }, []);

  return (
    <NodeViewWrapper as="span" className="inline">
      <span
        ref={chipRef}
        className={`inline-flex items-center gap-0.5 px-1.5 rounded text-[0.8125em] font-medium ${colors} align-baseline whitespace-nowrap cursor-default`}
      >
        <span className="opacity-50 font-normal">{prefix}</span>
        {label}
      </span>
      {anchorRect && createPortal(
        <MentionTooltip kind={kind} id={id} label={label} anchorRect={anchorRect} />,
        document.body,
      )}
    </NodeViewWrapper>
  );
}

// ─── Tooltip (portaled to body) ─────────────────────────────────────

/** Resolve tooltip body by kind */
function MentionTooltipBody({ kind, id, label, agentInfo, skillInfo, skillNames }: Readonly<{
  kind: string; id: string; label: string; agentInfo: AgentInfo | null; skillInfo: SkillInfo | null; skillNames: string[];
}>) {
  if (kind === "agent" && agentInfo) return <AgentTooltipContent info={agentInfo} skillNames={skillNames} />;
  if (kind === "skill" && skillInfo) return <SkillTooltipContent info={skillInfo} />;
  const kindLabel = KIND_LABEL[kind] || kind;
  return (
    <div className="px-3 py-2">
      <div className="text-xs font-medium text-foreground truncate">{label}</div>
      <div className="text-xs text-muted-foreground/50 mt-0.5">{kindLabel}</div>
    </div>
  );
}

function MentionTooltip({ kind, id, label, anchorRect }: Readonly<{
  kind: string; id: string; label: string; anchorRect: DOMRect;
}>) {
  const agentInfo = useAgentInfo(kind, id);
  const skillInfo = useSkillInfo(kind, id);
  const skillNames = useSkillNames(kind, agentInfo?.skillSlugs);

  const tooltipRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: -9999, left: -9999 });

  useEffect(() => {
    const el = tooltipRef.current;
    if (!el) return;
    const w = el.offsetWidth;
    setPos({
      top: anchorRect.top - el.offsetHeight - 8,
      left: Math.max(8, anchorRect.left + anchorRect.width / 2 - w / 2),
    });
  }, [anchorRect]);

  return (
    <div
      ref={tooltipRef}
      className="fixed z-70 pointer-events-none"
      style={{ top: pos.top, left: pos.left }}
    >
      <div className="bg-popover rounded-lg ds-popover overflow-hidden max-w-[260px]">
        <MentionTooltipBody kind={kind} id={id} label={label} agentInfo={agentInfo} skillInfo={skillInfo} skillNames={skillNames} />
      </div>
    </div>
  );
}

// ─── Agent tooltip content ──────────────────────────────────────────

interface AgentInfo {
  name: string;
  role?: string;
  avatarUrl?: string;
  emoji?: string;
  skillSlugs: string[];
  tone?: string;
}

function AgentTooltipContent({ info, skillNames }: Readonly<{ info: AgentInfo; skillNames: string[] }>) {
  return (
    <>
      {/* Header with avatar */}
      <div className="flex items-center gap-2.5 px-3 pt-2.5 pb-2">
        {info.avatarUrl ? (
          <img src={info.avatarUrl} alt="" className="h-8 w-8 rounded-full object-cover shrink-0 ring-1 ring-border/20" />
        ) : null}
        {!info.avatarUrl && info.emoji ? (
          <span className="text-xl shrink-0 h-8 w-8 flex items-center justify-center">{info.emoji}</span>
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-foreground truncate">{info.name}</div>
          {info.role && (
            <div className="text-xs text-muted-foreground/60 line-clamp-1 mt-0.5">{info.role}</div>
          )}
        </div>
      </div>

      {/* Skills */}
      {skillNames.length > 0 && (
        <div className="px-3 pb-2 border-t border-border/30 pt-1.5">
          <div className="flex items-center gap-1 mb-1">
            <Sparkles className="h-2.5 w-2.5 text-muted-foreground/40" />
            <span className="text-xs text-muted-foreground/40 font-medium">Skills</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {skillNames.slice(0, 4).map((name) => (
              <Badge key={name} className="text-xs text-purple/80 bg-purple/8 px-1.5 py-0.5 rounded border-transparent">
                {name}
              </Badge>
            ))}
            {skillNames.length > 4 && (
              <span className="text-xs text-muted-foreground/40 px-1">
                +{skillNames.length - 4}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Footer */}
      <div className="px-3 py-1 bg-muted/30 border-t border-border/20">
        <span className="text-xs text-muted-foreground/40 font-medium">Agent</span>
        {info.tone && (
          <span className="text-xs text-muted-foreground/30 ml-2">· {info.tone}</span>
        )}
      </div>
    </>
  );
}

// ─── Data hooks ─────────────────────────────────────────────────────

function useAgentInfo(kind: string, id: string): AgentInfo | null {
  const agents = useAgentStore((s) => s.agents);
  if (kind !== "agent") return null;
  const agentId = id.startsWith("agent:") ? id.slice(6) : id;
  const agent = agents.find((a) => a.id === agentId);
  if (!agent) return { name: id, role: undefined, avatarUrl: undefined, emoji: undefined, skillSlugs: [], tone: undefined };
  return {
    name: agent.name,
    role: agent.role || undefined,
    avatarUrl: getAgentAvatarFromAgent(agent) || undefined,
    emoji: agent.emoji || undefined,
    skillSlugs: agent.skillSlugs || [],
    tone: agent.tone || undefined,
  };
}

function useSkillNames(kind: string, slugs?: string[]): string[] {
  const skills = useSkillsStore((s) => s.skills);
  if (kind !== "agent" || !slugs?.length) return [];
  return slugs
    .map((slug) => skills.find((s) => s.slug === slug)?.name || slug)
    .filter(Boolean);
}

// ─── Skill info ─────────────────────────────────────────────────────

interface SkillInfo {
  name: string;
  slug: string;
  description?: string;
}

function useSkillInfo(kind: string, id: string): SkillInfo | null {
  const skills = useSkillsStore((s) => s.skills);
  if (kind !== "skill") return null;
  const slug = id.startsWith("skill:") ? id.slice(6) : id;
  const skill = skills.find((s) => s.slug === slug);
  if (!skill) return { name: slug, slug, description: undefined };
  return {
    name: skill.name,
    slug: skill.slug,
    description: skill.description || undefined,
  };
}

// ─── Skill tooltip content ──────────────────────────────────────────

function SkillTooltipContent({ info }: Readonly<{ info: SkillInfo }>) {
  return (
    <>
      <div className="px-3 pt-2.5 pb-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-3 w-3 text-purple shrink-0" />
          <span className="text-sm font-semibold text-foreground truncate">{info.name}</span>
        </div>
        {info.description && (
          <p className="text-xs text-muted-foreground/60 leading-snug mt-1 line-clamp-3">
            {info.description}
          </p>
        )}
      </div>
      <div className="px-3 py-1 bg-muted/30 border-t border-border/20 flex items-center justify-between">
        <span className="text-xs text-muted-foreground/40 font-medium">Skill</span>
        <span className="text-xs text-muted-foreground/30 font-mono">{info.slug}</span>
      </div>
    </>
  );
}
