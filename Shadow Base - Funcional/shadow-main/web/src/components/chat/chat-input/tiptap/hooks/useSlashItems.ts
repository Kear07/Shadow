"use client";

import { useMemo, useCallback, useEffect, useRef, useState } from "react";
import { useSkillsStore } from "@/store/skillsStore";
import { useMCPStore } from "@/store/mcpStore";
import { useChatStore } from "@/store/chatStore";
import { loadQuickPrompts } from "@/lib/quick-prompts";
import { stripDiacritics } from "@/components/chat/utils";
import type { MentionKind } from "../extensions/mention-node";

export interface SlashSuggestionItem {
  id: string;
  label: string;
  kind: MentionKind | "quick-prompt" | "hint";
  description?: string;
  section: "quick-prompts" | "skills" | "mcp" | "files";
  promptText?: string;
  /** For MCP tools — the server key this tool belongs to */
  parentMcpKey?: string;
}

function normalize(text: string): string {
  return stripDiacritics(text.toLowerCase());
}

function matchesQuery(query: string, ...fields: (string | undefined)[]): boolean {
  return fields.some((f) => f && normalize(f).includes(query));
}

/**
 * Hook that provides slash command items for the "/" suggestion popup.
 *
 * Sections (in display order):
 * 1. Quick Prompts — user-configured (localStorage)
 * 2. Skills — enabled skills
 * 3. MCP Servers — connected servers
 * 4. Files/Folders — pre-fetched from /api/files
 * 5. Directory item — always last (current dir or hint to open)
 */
export function useSlashItems() {
  const allSkills = useSkillsStore((s) => s.skills);
  const mcpServers = useMCPStore((s) => s.servers);
  const importMcp = useMCPStore((s) => s.importFromConfig);
  const workingDirectory = useChatStore((s) => s.workingDirectory);

  // Ensure MCP servers are loaded
  useEffect(() => { void importMcp(); }, [importMcp]);

  // ─── File items — fetched eagerly, re-fetched when dir changes ────
  const [fileItems, setFileItems] = useState<SlashSuggestionItem[]>([]);
  const fileItemsRef = useRef<SlashSuggestionItem[]>([]);
  const fileFetchRef = useRef<AbortController | null>(null);
  // Incremented when fileItems change — used as a signal for popup refresh
  const [fileVersion, setFileVersion] = useState(0);

  // Fetch files when workingDirectory changes — keep previous results until new ones arrive
  useEffect(() => {
    fileFetchRef.current?.abort();

    if (!workingDirectory) {
      setFileItems([]);
      fileItemsRef.current = [];
      setFileVersion((v) => v + 1);
      return;
    }

    const controller = new AbortController();
    fileFetchRef.current = controller;
    // Don't clear fileItems here — keep showing previous results until fetch completes

    fetch(
      `/api/files?dir=${encodeURIComponent(workingDirectory)}&query=`,
      { signal: controller.signal },
    )
      .then((r) => {
        if (!r.ok) throw new Error(`files API ${r.status}`);
        return r.json();
      })
      .then((data: { items?: Array<{ name: string; path: string; type: string }> }) => {
        if (controller.signal.aborted) return;
        const items: SlashSuggestionItem[] = (data.items || [])
          .slice(0, 20)
          .map((item) => ({
            id: `${item.type}:${item.path}`,
            label: item.name,
            kind: item.type as "file" | "folder",
            description: item.path !== item.name ? item.path : undefined,
            section: "files" as const,
          }));
        setFileItems(items);
        fileItemsRef.current = items;
        setFileVersion((v) => v + 1);
      })
      .catch((err) => {
        if ((err as Error).name !== "AbortError") {
          setFileItems([]);
          fileItemsRef.current = [];
          setFileVersion((v) => v + 1);
        }
      });

    return () => controller.abort();
  }, [workingDirectory]);

  // Keep ref in sync with state
  useEffect(() => {
    fileItemsRef.current = fileItems;
  }, [fileItems]);

  // ─── Quick prompts ────────────────────────────────────────────────
  const quickPrompts = useMemo(() => {
    const userPrompts = loadQuickPrompts();

    const defaults: SlashSuggestionItem[] = [
      { id: "qp:explain", label: "Explicar código", kind: "quick-prompt", description: "Explica o código selecionado ou do contexto", section: "quick-prompts", promptText: "Explique o código no contexto atual de forma detalhada" },
      { id: "qp:review", label: "Code review", kind: "quick-prompt", description: "Faz review do código com sugestões", section: "quick-prompts", promptText: "Faça um code review detalhado do código atual com sugestões de melhoria" },
      { id: "qp:test", label: "Criar testes", kind: "quick-prompt", description: "Gera testes unitários pro código", section: "quick-prompts", promptText: "Crie testes unitários para o código atual, cobrindo happy path e edge cases" },
      { id: "qp:refactor", label: "Refatorar", kind: "quick-prompt", description: "Sugere refatoração com SOLID/DRY", section: "quick-prompts", promptText: "Refatore o código atual aplicando princípios SOLID e DRY" },
    ];

    if (userPrompts.length > 0) {
      return userPrompts.map((p): SlashSuggestionItem => ({
        id: `qp:${p.id}`,
        label: p.label,
        kind: "quick-prompt",
        description: p.prompt.slice(0, 80),
        section: "quick-prompts",
        promptText: p.prompt,
      }));
    }
    return defaults;
  }, []);

  // ─── Static items: skills ───────────────────────────────────────
  const skillItems = useMemo((): SlashSuggestionItem[] => {
    return allSkills
      .filter((s) => s.enabled)
      .map((s) => ({
        id: `skill:${s.slug}`,
        label: s.name,
        kind: "skill" as const,
        description: s.description || undefined,
        section: "skills" as const,
      }));
  }, [allSkills]);

  // ─── MCP: servers + individual tools (async, hierarchical) ─────
  const [mcpItems, setMcpItems] = useState<SlashSuggestionItem[]>([]);
  const mcpItemsRef = useRef<SlashSuggestionItem[]>([]);
  const loadedMcpKeysRef = useRef<Set<string>>(new Set());
  const [mcpVersion, setMcpVersion] = useState(0);

  useEffect(() => {
    const connectedServers = mcpServers.filter(
      (s) => s.status === "connected" && s.enabled,
    );
    const connectedKeys = connectedServers.map((s) => s.key);

    // Only reload if server set changed
    const currentSet = new Set(connectedKeys);
    const prevSet = loadedMcpKeysRef.current;
    const changed =
      currentSet.size !== prevSet.size ||
      [...currentSet].some((k) => !prevSet.has(k));

    if (!changed) return;
    loadedMcpKeysRef.current = currentSet;

    const controllers: AbortController[] = [];

    void Promise.all(
      connectedServers.map(async (server) => {
        const controller = new AbortController();
        controllers.push(controller);

        const serverName = server.serverName || server.key;

        // Server entry — selectable as @mcp:key
        const serverItem: SlashSuggestionItem = {
          id: `mcp:${server.key}`,
          label: serverName,
          kind: "mcp",
          description: server.url || server.key,
          section: "mcp",
        };

        // Expand individual tools under this server
        try {
          const tools = await useMCPStore.getState().getServerTools(server.key);
          if (controller.signal.aborted) return [serverItem];

          const toolItems: SlashSuggestionItem[] = tools.map((t) => ({
            id: `tool:${server.key}/${t.name}`,
            label: t.name,
            kind: "tool" as const,
            description: t.description || undefined,
            section: "mcp" as const,
            parentMcpKey: server.key,
          }));

          return [serverItem, ...toolItems];
        } catch {
          return [serverItem];
        }
      }),
    ).then((results) => {
      const flat = results.flat();
      setMcpItems(flat);
      mcpItemsRef.current = flat;
      setMcpVersion((v) => v + 1);
    });

    return () => controllers.forEach((c) => c.abort());
  }, [mcpServers]);

  // Keep ref in sync
  useEffect(() => {
    mcpItemsRef.current = mcpItems;
  }, [mcpItems]);

  // ─── Directory item — always last ────────────────────────────────
  const directoryItem = useMemo((): SlashSuggestionItem => {
    if (workingDirectory) {
      const dirName = workingDirectory.split(/[\\/]/).pop() || workingDirectory;
      return {
        id: "hint:change-directory",
        label: dirName,
        kind: "hint",
        description: workingDirectory,
        section: "files",
      };
    }
    return {
      id: "hint:no-directory",
      label: "Abrir diretório de trabalho…",
      kind: "hint",
      description: "Necessário para buscar arquivos e pastas",
      section: "files",
    };
  }, [workingDirectory]);

  // ─── Filter ───────────────────────────────────────────────────────
  const filterItems = useCallback(
    (query: string): SlashSuggestionItem[] => {
      const q = normalize(query);

      // Use refs for async items — always fresh even in stale closure
      const currentFiles = fileItemsRef.current;
      const currentMcp = mcpItemsRef.current;

      const filteredPrompts = q
        ? quickPrompts.filter((p) => matchesQuery(q, p.label, p.description, p.promptText))
        : quickPrompts;

      const filteredSkills = q
        ? skillItems.filter((item) => matchesQuery(q, item.label, item.description))
        : skillItems;

      const filteredMcp = q
        ? currentMcp.filter((item) => matchesQuery(q, item.label, item.description))
        : currentMcp;

      const filteredFiles = q
        ? currentFiles.filter((item) => matchesQuery(q, item.label, item.description))
        : currentFiles;

      const result = [...filteredPrompts, ...filteredSkills, ...filteredMcp, ...filteredFiles];

      // Directory item always at the end
      if (!q || matchesQuery(q, directoryItem.label, directoryItem.description)) {
        result.push(directoryItem);
      }

      return result.slice(0, 50);
    },
    [quickPrompts, skillItems, directoryItem],
  );

  // Combined version signal — changes when skills, MCP tools, or files change.
  // Signal object — new ref when deps change, consumed by TiptapChatEditor to refresh popup
  const dataVersion = useMemo(() => ({ skillItems, mcpVersion, fileVersion, directoryItem }), [skillItems, mcpVersion, fileVersion, directoryItem]);

  return { filterItems, dataVersion };
}
