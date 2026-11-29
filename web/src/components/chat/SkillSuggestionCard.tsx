"use client";

import { useState, useCallback, useEffect } from "react";
import { cn } from "@/lib/utils";
import { BookOpen, Download, Check, AlertCircle, Sparkles } from "lucide-react";
import { useSkillsStore } from "@/store/skillsStore";
import { Button, Spinner } from "@/design-system";

interface SkillSuggestionData {
  skillId: string;
  name: string;
  description: string;
  version: string;
  author?: string;
  category?: string;
  downloadUrl: string;
  reason: string;
}

/**
 * State machine for skill install (simpler than plugin — no MCP enabling):
 *   idle → installing → ready
 *              ↘ error
 */
type InstallState = "idle" | "installing" | "ready" | "error";

/** Resolve card border color by install state */
function skillCardBorderColor(state: string): string {
  if (state === "ready") return "border-success/30 bg-success/5";
  if (state === "error") return "border-destructive/30";
  return "border-border/40 hover:border-border/60";
}

interface SkillSuggestionCardProps {
  data: SkillSuggestionData;
}

export function SkillSuggestionCard({ data }: Readonly<SkillSuggestionCardProps>) {
  const [installState, setInstallState] = useState<InstallState>("idle");
  const [errorMsg, setErrorMsg] = useState("");

  const installFromRegistry = useSkillsStore((s) => s.installFromRegistry);
  const skills = useSkillsStore((s) => s.skills);
  const registryError = useSkillsStore((s) => s.registryError);

  // Check if already installed by matching slug
  const alreadyInstalled = skills.some((s) => s.slug === data.skillId);

  // Watch for install completion via store state (skill appeared in list)
  useEffect(() => {
    if (installState === "installing" && alreadyInstalled) {
      setInstallState("ready");
    }
  }, [installState, alreadyInstalled]);

  // Watch for install failure via store registryError
  useEffect(() => {
    if (installState === "installing" && registryError) {
      setInstallState("error");
      setErrorMsg(registryError);
    }
  }, [installState, registryError]);

  // Reset to idle if skill is uninstalled
  useEffect(() => {
    if (!alreadyInstalled && installState === "ready") {
      setInstallState("idle");
      setErrorMsg("");
    }
  }, [alreadyInstalled, installState]);

  const handleInstall = useCallback(async () => {
    if (installState === "installing" || installState === "ready" || alreadyInstalled) return;

    setInstallState("installing");
    setErrorMsg("");

    // Store never rejects — error is surfaced via registryError state
    await installFromRegistry(data.skillId);
  }, [data.skillId, installFromRegistry, installState, alreadyInstalled]);

  const handleRetry = useCallback(() => {
    setInstallState("idle");
    setErrorMsg("");
  }, []);

  const effectiveState = alreadyInstalled && installState === "idle" ? "ready" : installState;

  return (
    <div
      className={cn(
        "rounded-xl border transition-[border-color,box-shadow] duration-150 max-w-sm",
        "bg-card/80 overflow-hidden",
        skillCardBorderColor(effectiveState),
      )}
    >
      {/* Header: icon + name + version + category */}
      <div className="flex items-center gap-2.5 px-3.5 pt-3 pb-1.5">
        <div
          className={cn(
            "flex items-center justify-center w-8 h-8 rounded-lg shrink-0",
            effectiveState === "ready"
              ? "bg-success/15 text-success"
              : "bg-primary/10 text-primary",
          )}
        >
          {effectiveState === "ready" ? (
            <Check className="w-4 h-4" />
          ) : (
            <BookOpen className="w-4 h-4" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm text-foreground truncate">
              {data.name}
            </span>
            <span className="text-xs text-muted-foreground/50 font-mono shrink-0">
              v{data.version}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {data.author && (
              <span className="text-xs text-muted-foreground/60">
                por {data.author}
              </span>
            )}
            {data.author && data.category && (
              <span className="text-xs text-muted-foreground/30">·</span>
            )}
            {data.category && (
              <span className="text-xs text-muted-foreground/60">
                {data.category}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Description */}
      <div className="px-3.5 pb-1.5">
        <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
          {data.description}
        </p>
      </div>

      {/* Reason — why the LLM recommends this */}
      <div className="mx-3.5 mb-3 rounded-lg bg-primary/5 px-2.5 py-2">
        <div className="flex items-start gap-1.5">
          <Sparkles className="w-3 h-3 text-primary/70 mt-0.5 shrink-0" />
          <p className="text-xs text-foreground/80 leading-relaxed line-clamp-3">
            {data.reason}
          </p>
        </div>
      </div>

      {/* Action bar */}
      <div className={cn(
        "flex items-center px-3.5 py-2.5 border-t",
        effectiveState === "ready"
          ? "border-success/20 bg-success/5"
          : "border-border/30",
      )}>
        {effectiveState === "idle" && (
          <Button
            onClick={handleInstall}
            className={cn(
              "flex items-center gap-2 px-3.5 py-1.5 rounded-lg h-auto",
              "text-xs font-medium",
              "hover:bg-primary/90 active:scale-[0.97]",
              "cursor-pointer",
            )}
          >
            <Download className="w-3.5 h-3.5" />
            Instalar skill
          </Button>
        )}

        {effectiveState === "installing" && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Spinner size={14} />
            <span>Instalando...</span>
          </div>
        )}

        {effectiveState === "ready" && (
          <div className="flex items-center gap-1.5 text-xs text-success font-medium">
            <Check className="w-3.5 h-3.5" />
            Skill ativa
          </div>
        )}

        {effectiveState === "error" && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleRetry}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-lg h-auto",
              "text-xs text-destructive",
              "hover:bg-destructive/10 cursor-pointer",
            )}
            title={errorMsg}
          >
            <AlertCircle className="w-3.5 h-3.5" />
            {errorMsg || "Erro — tentar novamente"}
          </Button>
        )}
      </div>
    </div>
  );
}
