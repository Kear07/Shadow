"use client";

import { useMemo } from "react";
import { useAgentStore } from "@/store/agentStore";
import { useChatStore } from "@/store/chatStore";
import { getAgentAvatarFromAgent } from "@/lib/agentAvatars";
import { cn } from "@/lib/utils";
import { Badge, StatusDot } from "@/design-system";
import { Sparkles } from "lucide-react";

/**
 * Agent welcome page — shown when user clicks an agent card
 * but hasn't started a conversation yet.
 *
 * Shows avatar, name, role, and a brief behavior summary.
 * The ChatInput (rendered by ChatPanel) stays visible for the user to type.
 * First message triggers session creation.
 */
export function AgentWelcome() {
  const viewingAgentId = useChatStore((s) => s.viewingAgentId);
  const agent = useAgentStore((s) => s.agents.find((a) => a.id === viewingAgentId));

  const avatarUrl = useMemo(
    () => (agent ? getAgentAvatarFromAgent(agent) : null),
    [agent],
  );

  // Extract a short summary from the behavior field (first non-empty line, max 200 chars)
  const behaviorSummary = useMemo(() => {
    if (!agent?.behavior) return null;
    const lines = agent.behavior.split("\n").filter((l) => l.trim());
    // Skip markdown headers and take first paragraph-like line
    const first = lines.find((l) => !l.startsWith("#") && l.trim().length > 10);
    if (!first) return lines[0]?.trim() ?? null;
    const clean = first.trim();
    return clean.length > 200 ? clean.slice(0, 200).trim() + "…" : clean;
  }, [agent?.behavior]);

  // Extract skill slugs for display
  const skills = agent?.skillSlugs?.filter(Boolean) ?? [];

  if (!agent) return null;

  return (
    <div className="flex flex-col items-center justify-center h-full px-6 animate-chat-area-enter">
      <div className="w-full max-w-md -mt-16 space-y-8">
        {/* Avatar + Identity */}
        <div className="flex flex-col items-center space-y-4">
          {/* Avatar circle */}
          <div className="relative">
            <div
              className={cn(
                "w-20 h-20 rounded-full ring-2 ring-primary/20 overflow-hidden",
                "bg-muted flex items-center justify-center",
                "shadow-lg shadow-primary/10",
              )}
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={agent.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-3xl">{agent.emoji}</span>
              )}
            </div>
            {/* Online-style indicator */}
            <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-background flex items-center justify-center">
              <StatusDot color="primary" size="md" pulse />
            </div>
          </div>

          {/* Name + Role */}
          <div className="text-center space-y-1.5">
            <h1 className="text-2xl font-bold text-foreground tracking-tight">
              {agent.name}
            </h1>
            {agent.role && (
              <p className="text-sm text-muted-foreground font-medium">
                {agent.role}
              </p>
            )}
          </div>
        </div>

        {/* Behavior description */}
        {behaviorSummary && (
          <div
            className={cn(
              "px-4 py-3 rounded-xl",
              "bg-card/40 border border-border/40",
              "text-sm text-muted-foreground leading-relaxed text-center",
            )}
          >
            {behaviorSummary}
          </div>
        )}

        {/* Skills pills */}
        {skills.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <Sparkles className="h-3 w-3 text-primary/60 mr-0.5" />
            {skills.slice(0, 6).map((slug) => (
              <Badge
                key={slug}
                className="rounded-md px-2 py-0.5 text-xs bg-primary/8 text-primary/70 border-primary/10"
              >
                {slug}
              </Badge>
            ))}
            {skills.length > 6 && (
              <span className="text-xs text-muted-foreground/50">
                +{skills.length - 6}
              </span>
            )}
          </div>
        )}

        {/* Call to action hint */}
        <p className="text-center text-xs text-muted-foreground/40">
          Digite uma mensagem para iniciar uma conversa
        </p>
      </div>
    </div>
  );
}
