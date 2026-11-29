"use client";

import { useCallback } from "react";
import { cn } from "@/lib/utils";
import { SelectorChip, IconButton, Pressable } from "@/design-system";
import { useChatStore } from "@/store/chatStore";
import { getElectronAPI, isElectron } from "@/store/settingsStore";
import { FolderOpen, GitBranch, GitFork, X } from "lucide-react";

/**
 * Seletor de diretório de trabalho por sessão.
 *
 * Exibe um botão de pasta que, ao clicar:
 * - No Electron: abre diálogo nativo para selecionar diretório
 * - No browser: abre prompt para digitar o caminho
 *
 * Após selecionado, mostra o nome da pasta e a branch git (se houver).
 * O diretório é persistido por sessão no sessionRegistryStore.
 */
export function DirectorySelector() {
  const workingDirectory = useChatStore((s) => s.workingDirectory);
  const gitBranch = useChatStore((s) => s.gitBranch);
  const isWorktree = useChatStore((s) => s.isWorktree);
  const setWorkingDirectory = useChatStore((s) => s.setWorkingDirectory);

  /** Nome curto do diretório (último segmento do path) */
  const dirName = workingDirectory
    ? workingDirectory.split(/[\\/]/).pop() || workingDirectory
    : null;

  const handleSelectDirectory = useCallback(async () => {
    if (isElectron()) {
      // Electron: usar diálogo nativo
      const api = getElectronAPI();
      if (!api?.selectDirectory) return;

      const selected = await api.selectDirectory();
      if (!selected) return;

      // Obter info git do diretório selecionado (branch + worktree)
      let branch: string | null = null;
      let selectedIsWorktree = false;
      if (api.getGitInfo) {
        const info = await api.getGitInfo(selected);
        branch = info.branch;
        selectedIsWorktree = info.isWorktree;
      }

      setWorkingDirectory(selected, branch, selectedIsWorktree);
    } else {
      // Browser: prompt simples como fallback
      const dir = window.prompt("Caminho do diretório de trabalho:");
      if (!dir) return;
      setWorkingDirectory(dir, null);
    }
  }, [setWorkingDirectory]);

  const handleClear = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      setWorkingDirectory(null, null);
    },
    [setWorkingDirectory],
  );

  // Se não tem diretório selecionado, mostrar apenas o botão de pasta
  if (!workingDirectory) {
    return (
      <SelectorChip
        icon={FolderOpen}
        label="Diretório"
        color="muted"
        showChevron={false}
        onClick={handleSelectDirectory}
        title="Selecionar diretório de trabalho"
      />
    );
  }

  // Diretório selecionado — mostrar chip com info
  return (
    <Pressable
      className={cn(
        "flex items-center gap-1 h-6 px-2 rounded-md text-xs font-medium",
        "text-foreground/70 bg-muted/30 hover:bg-muted/50",
        "transition-colors duration-150 cursor-pointer",
      )}
      onClick={handleSelectDirectory}
      title={workingDirectory}
    >
      <FolderOpen className="h-2.5 w-2.5 shrink-0" />
      <span className="truncate max-w-[100px]">{dirName}</span>

      {gitBranch && (
        <>
          <span className="text-muted-foreground/40">·</span>
          {isWorktree ? (
            <GitFork className="h-2 w-2 shrink-0 text-muted-foreground/60" />
          ) : (
            <GitBranch className="h-2 w-2 shrink-0 text-muted-foreground/60" />
          )}
          <span className="truncate max-w-[80px] text-muted-foreground/70">{gitBranch}</span>
        </>
      )}

      {/* Botão para limpar */}
      <IconButton
        size="xs"
        onClick={handleClear}
        className="ml-0.5"
        title="Remover diretório"
      >
        <X className="h-2 w-2" />
      </IconButton>
    </Pressable>
  );
}
