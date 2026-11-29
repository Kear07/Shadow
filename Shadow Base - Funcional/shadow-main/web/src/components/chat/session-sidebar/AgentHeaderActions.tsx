"use client";

import { useCallback, useRef, useState } from "react";
import { useChatStore } from "@/store/chatStore";
import { useAgentStore } from "@/store/agentStore";
import { useToastStore } from "@/store/toastStore";
import { Plus, MoreVertical, Settings, Upload } from "lucide-react";
import {
  Button,
  IconButton,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverItem,
  Spinner,
} from "@/design-system";
import { openSettings } from "@/lib/settings-events";
import {
  isMarkdownImport,
  parseMarkdownAgent,
  parseJsonAgent,
  classifyImportError,
} from "./import-agent-utils";

/**
 * Ações do header da tab Agentes:
 * - Botão "+" abre a tela inicial de agentes (onboarding/AgentHome)
 * - Botão "⋮" abre dropdown com Configurações e Importar agente
 */
export function AgentHeaderActions() {
  const [isImporting, setIsImporting] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  const showAgentHome = useChatStore((s) => s.showAgentHome);
  const setCreatingAgent = useChatStore((s) => s.setCreatingAgent);
  const createAgent = useAgentStore((s) => s.createAgent);
  const addToast = useToastStore((s) => s.addToast);

  const handleNewAgent = useCallback(() => {
    if (typeof showAgentHome === "function") {
      showAgentHome();
    } else if (typeof setCreatingAgent === "function") {
      setCreatingAgent(true);
    }
  }, [showAgentHome, setCreatingAgent]);

  const handleImport = useCallback(async (file: File) => {
    setIsImporting(true);
    try {
      const text = await file.text();

      if (isMarkdownImport(file.name, text)) {
        const req = parseMarkdownAgent(text);
        await createAgent(req);
        addToast({ type: "success", message: `Agente "${req.name}" importado com sucesso` });
      } else {
        const result = parseJsonAgent(text);
        if (!result.ok) {
          addToast({ type: "error", message: result.message });
          return;
        }
        await createAgent(result.request);
        addToast({ type: "success", message: `Agente "${result.request.name}" importado com sucesso` });
      }
    } catch (err) {
      addToast({ type: "error", message: classifyImportError(err) });
      console.error("[AgentImport]", err);
    } finally {
      setIsImporting(false);
      if (importInputRef.current) importInputRef.current.value = "";
    }
  }, [createAgent, addToast]);

  const onImportFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) void handleImport(file);
    },
    [handleImport],
  );

  return (
    <div className="flex items-center gap-1">
      {/* Novo agente — CTA primário */}
      <Button
        data-testid="new-agent-btn"
        variant="ghost"
        onClick={handleNewAgent}
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-primary/10 text-primary text-xs font-medium hover:bg-primary/20 transition-colors duration-150 h-auto"
      >
        <Plus className="h-3 w-3" />
        <span>Criar Agente</span>
      </Button>

      {/* Menu ⋮ */}
      <Popover placement="bottom-end">
        {({ setOpen }) => (
          <>
            <PopoverTrigger asChild>
              <IconButton
                variant="ghost"
                size="sm"
                className="hover:bg-muted text-muted-foreground hover:text-foreground"
                title="Mais opções"
              >
                <MoreVertical className="h-3 w-3" />
              </IconButton>
            </PopoverTrigger>
            <PopoverContent width="xs">
              <PopoverItem
                icon={isImporting ? <Spinner size={14} /> : <Upload className="h-3.5 w-3.5" />}
                label={isImporting ? "Importando..." : "Importar agente"}
                disabled={isImporting}
                compact
                onClick={() => {
                  importInputRef.current?.click();
                  setOpen(false);
                }}
              />
              <PopoverItem
                icon={<Settings className="h-3.5 w-3.5" />}
                label="Configurações"
                compact
                onClick={() => {
                  openSettings("agents");
                  setOpen(false);
                }}
              />
            </PopoverContent>
          </>
        )}
      </Popover>

      {/* Input oculto para importar agente */}
      <input // ds-guardrail-ignore
        ref={importInputRef}
        type="file"
        accept=".md,.json"
        onChange={onImportFileChange}
        className="hidden"
      />
    </div>
  );
}
