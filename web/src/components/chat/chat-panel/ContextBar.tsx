import { useMemo } from "react";
import { useChatStore } from "@/store/chatStore";
import { getAvailableModels } from "@/lib/constants";
import { getProviderMeta } from "../ModelSelector";
import { ContextIndicator } from "../ContextIndicator";
import { QuotaIndicator } from "../QuotaIndicator";
import { Divider } from "@/design-system";
import { FolderOpen, GitBranch, GitFork, Wrench } from "lucide-react";

interface ContextBarProps {
  toolCallCount: number;
}

/**
 * Session context pills — model, working directory, git branch, tool count, context usage.
 */
export function ContextBar({ toolCallCount }: Readonly<ContextBarProps>) {
  const workingDirectory = useChatStore((s) => s.workingDirectory);
  const gitBranch = useChatStore((s) => s.gitBranch);
  const isWorktree = useChatStore((s) => s.isWorktree);
  const contextUsage = useChatStore((s) => s.contextUsage);
  const lastSentModel = useChatStore((s) => s.lastSentModel);

  // Label "Última mensagem:" com dados exatos enviados ao backend
  const lastMessageLabel = useMemo(() => {
    if (!lastSentModel) return null;
    const { providerID, modelID, variant } = lastSentModel;
    const models = getAvailableModels();
    const fullId = `${providerID}/${modelID}`;
    const model = models.find((m) => m.id === fullId);
    const modelName = model?.label ?? modelID;
    const meta = getProviderMeta(providerID);
    const Icon = meta.icon;
    const variantLabel = variant && variant !== 'off' ? variant : null;
    return { modelName, variantLabel, Icon };
  }, [lastSentModel]);

  const hasAny = workingDirectory || gitBranch || toolCallCount > 0 || contextUsage || lastMessageLabel;
  if (!hasAny) return null;

  return (
    <div className="flex items-center gap-2 px-3 py-1 border-b border-border/50 bg-background/95 shrink-0">
      {lastMessageLabel && (
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <lastMessageLabel.Icon className="h-2.5 w-2.5 shrink-0" />
          <span className="opacity-60">Última mensagem:</span>
          <span className="text-foreground/70">{lastMessageLabel.modelName}</span>
          {lastMessageLabel.variantLabel && (
            <span className="text-foreground/50">• {lastMessageLabel.variantLabel}</span>
          )}
          {contextUsage && (
            <span className="text-foreground/50">• {Math.round(contextUsage.usage * 100)}%</span>
          )}
        </span>
      )}
      {workingDirectory && (
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <FolderOpen className="h-3 w-3" />
          {workingDirectory.split(/[\\/]/).pop() || workingDirectory}
        </span>
      )}
      {gitBranch && (
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          {isWorktree ? (
            <GitFork className="h-3 w-3" />
          ) : (
            <GitBranch className="h-3 w-3" />
          )}
          {gitBranch}
          {isWorktree && (
            <span className="text-muted-foreground/50 text-xs">worktree</span>
          )}
        </span>
      )}
      {toolCallCount > 0 && (
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <Wrench className="h-3 w-3" />
          {toolCallCount} tool{toolCallCount !== 1 ? 's' : ''}
        </span>
      )}
      {/* Separador visual antes do context indicator */}
      {contextUsage && (workingDirectory || gitBranch || toolCallCount > 0) && (
        <Divider orientation="vertical" className="h-3" />
      )}
      <ContextIndicator />
      <QuotaIndicator />
    </div>
  );
}
