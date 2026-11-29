/**
 * Hook que gerencia o estado do popover universal (/).
 *
 * Responsabilidades:
 * - Detectar "/" em qualquer posição do input (após whitespace ou início)
 * - Filtrar: Quick Prompts + Skills + MCP servers + Arquivos/Pastas
 * - Navegar com setas e selecionar items
 * - Injetar instrução no input via splice (preserva texto antes/depois do /query)
 *
 * @module chat-input/useSkillPopover
 */

import { useState, useRef, useCallback, useMemo, useEffect } from "react";
import { useSkillsStore } from "@/store/skillsStore";
import { useMCPStore } from "@/store/mcpStore";
import { useChatStore } from "@/store/chatStore";
import { getElectronAPI, isElectron } from "@/store/settingsStore";
import { loadQuickPrompts } from "@/lib/quick-prompts";
import { stripDiacritics } from "../utils";
import { trackMetric } from "@/lib/telemetry";
import type { FileItem } from "@/types/files";

/** Altura máxima do textarea (px) */
const TEXTAREA_MAX_HEIGHT = 200;

/** Tipo do item no popover */
export type SkillItemKind = "skill" | "mcp" | "quick-prompt" | "file" | "folder";

/** Seção visual do popover (para agrupamento) */
export type SkillSection = "quick-prompts" | "skills" | "mcp" | "files";

export interface SkillItem {
  slug: string;
  name: string;
  description: string;
  source: string;
  hasScripts: boolean;
  /** Tipo para diferenciação visual de ícone */
  kind: SkillItemKind;
  /** Seção do item. Se omitido, inferido do kind. */
  section?: SkillSection;
}

/** Inferir seção a partir do kind */
export function inferSkillSection(kind: SkillItemKind): SkillSection {
  if (kind === "quick-prompt") return "quick-prompts";
  if (kind === "skill") return "skills";
  if (kind === "mcp") return "mcp";
  return "files";
}

export interface UseSkillPopoverOptions {
  /** Valor atual do input */
  input: string;
  /** Ref do textarea */
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  /** Callback para setar o input (atualiza local + store) */
  setInput: (value: string) => void;
}

export interface UseSkillPopoverReturn {
  /** Se o popover deve ser exibido */
  showQuickPrompts: boolean;
  /** Items filtrados para exibição */
  filteredSkills: SkillItem[];
  /** Índice selecionado */
  quickPromptIndex: number;
  /** Setar índice selecionado */
  setQuickPromptIndex: React.Dispatch<React.SetStateAction<number>>;
  /** Ref do container do popover (para scroll-into-view) */
  quickPromptsRef: React.RefObject<HTMLDivElement | null>;
  /** Selecionar um item do popover */
  selectSkillFromPopover: (skill: SkillItem) => void;
  /** Detectar "/" no input para abrir/fechar o popover */
  detectFromInput: (value: string, cursor: number) => void;
  /** Fechar o popover */
  closePopover: () => void;
  /** Se está carregando arquivos */
  loading: boolean;
}

export function useSkillPopover({ input, inputRef, setInput }: UseSkillPopoverOptions): UseSkillPopoverReturn {
  const [showQuickPrompts, setShowQuickPrompts] = useState(false);
  const [quickPromptIndex, setQuickPromptIndex] = useState(0);
  const [fileItems, setFileItems] = useState<SkillItem[]>([]);
  const [fileLoading, setFileLoading] = useState(false);
  /** Posição do "/" no input (para inserção relativa) */
  const [slashStart, setSlashStart] = useState(0);
  const quickPromptsRef = useRef<HTMLDivElement>(null);
  const fileFetchRef = useRef<AbortController | null>(null);

  // Ref estável para setInput
  const setInputRef = useRef(setInput);
  useEffect(() => { setInputRef.current = setInput; }, [setInput]);

  // Skills do store
  const allSkills = useSkillsStore((s) => s.skills);
  const fetchSkills = useSkillsStore((s) => s.fetchSkills);

  // MCP servers do store
  const mcpServers = useMCPStore((s) => s.servers);

  // Diretório de trabalho (para busca de arquivos)
  const workingDirectory = useChatStore((s) => s.workingDirectory);
  const setWorkingDirectory = useChatStore((s) => s.setWorkingDirectory);

  // Fetch skills on mount
  useEffect(() => {
    if (allSkills.length === 0) {
      void fetchSkills();
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // MCP servers como SkillItems (conectados + habilitados)
  const mcpItems: SkillItem[] = useMemo(
    () =>
      mcpServers
        .filter((s) => s.enabled && s.status === "connected")
        .map((s) => ({
          slug: s.key,
          name: s.serverName || s.key,
          description: s.url || s.command || "",
          source: "mcp",
          hasScripts: true,
          kind: "mcp" as const,
        })),
    [mcpServers],
  );

  // Quick prompts do usuário como SkillItems
  const quickPromptItems: SkillItem[] = useMemo(() => {
    const prompts = loadQuickPrompts();
    return prompts.map((p) => ({
      slug: p.id,
      name: p.label,
      description: p.prompt,
      source: "custom",
      hasScripts: false,
      kind: "quick-prompt" as const,
    }));
  }, [showQuickPrompts]); // eslint-disable-line react-hooks/exhaustive-deps -- reload when popover opens

  // Query derivada do input (texto entre "/" e o cursor ou fim de palavra)
  const query = useMemo(() => {
    if (!showQuickPrompts) return "";
    // Extrair texto entre a posição do "/" e a próxima whitespace ou fim do input
    const afterSlash = input.slice(slashStart + 1);
    const spaceIdx = afterSlash.search(/\s/);
    const raw = spaceIdx >= 0 ? afterSlash.slice(0, spaceIdx) : afterSlash;
    return stripDiacritics(raw.toLowerCase());
  }, [input, showQuickPrompts, slashStart]);

  // ─── Busca de arquivos (async) ──────────────────────────────────
  useEffect(() => {
    if (!showQuickPrompts) {
      setFileItems([]);
      setFileLoading(false);
      return;
    }

    if (!workingDirectory) {
      // Hint item quando não tem diretório configurado
      setFileItems([{
        slug: "hint:no-directory",
        name: "Abrir diretório de trabalho…",
        description: "Necessário para buscar arquivos e pastas",
        source: "",
        hasScripts: false,
        kind: "folder" as const,
        section: "files" as const,
      }]);
      setFileLoading(false);
      return;
    }

    // Abortar fetch anterior
    if (fileFetchRef.current) {
      fileFetchRef.current.abort();
    }

    const controller = new AbortController();
    fileFetchRef.current = controller;
    setFileLoading(true);

    fetch(
      `/api/files?dir=${encodeURIComponent(workingDirectory)}&query=${encodeURIComponent(query)}`,
      { signal: controller.signal },
    )
      .then((r) => r.json())
      .then((data: { items?: FileItem[] }) => {
        const items: SkillItem[] = (data.items || [])
          .slice(0, 15)
          .map((item) => ({
            slug: `${item.type}:${item.path}`,
            name: item.name,
            description: item.path !== item.name ? item.path : "",
            source: "",
            hasScripts: false,
            kind: item.type === 'directory' ? 'folder' : 'file' as SkillItemKind,
          }));
        setFileItems(items);
        setFileLoading(false);
      })
      .catch((err) => {
        if ((err as Error).name !== "AbortError") {
          setFileItems([]);
          setFileLoading(false);
        }
      });

    return () => controller.abort();
  }, [showQuickPrompts, query, workingDirectory]);

  // Skills filtradas + Quick Prompts + MCPs + Files (combinados e agrupados)
  const filteredSkills = useMemo(() => {
    if (!showQuickPrompts) return [];

    // Quick prompts do usuário filtrados
    const qps = !query
      ? quickPromptItems
      : quickPromptItems.filter(
          (p) =>
            stripDiacritics(p.name.toLowerCase()).includes(query) ||
            stripDiacritics(p.description.toLowerCase()).includes(query),
        );

    // Skills ativas filtradas pelo query (accent-insensitive)
    const enabledSkills = allSkills.filter((s) => s.enabled);
    const skills = (!query
      ? enabledSkills
      : enabledSkills.filter(
          (s) =>
            stripDiacritics(s.name.toLowerCase()).includes(query) ||
            stripDiacritics(s.slug.toLowerCase()).includes(query) ||
            stripDiacritics(s.description.toLowerCase()).includes(query),
        )
    ).map((s) => ({
      ...s,
      kind: "skill" as SkillItemKind,
    }));

    // MCP items filtrados pelo mesmo padrão
    const mcps = !query
      ? mcpItems
      : mcpItems.filter(
          (m) =>
            stripDiacritics(m.name.toLowerCase()).includes(query) ||
            stripDiacritics(m.slug.toLowerCase()).includes(query) ||
            stripDiacritics(m.description.toLowerCase()).includes(query),
        );

    // Ordem: Quick prompts → Skills → MCP → Files
    return [...qps, ...skills, ...mcps, ...fileItems];
  }, [showQuickPrompts, allSkills, mcpItems, quickPromptItems, fileItems, query]);

  // Resetar índice quando o filtro muda
  useEffect(() => {
    setQuickPromptIndex(0);
  }, [filteredSkills.length]);

  // Scroll do item selecionado
  useEffect(() => {
    if (!showQuickPrompts || !quickPromptsRef.current) return;
    const container = quickPromptsRef.current;
    const selected = container.querySelector("[data-selected='true']");
    if (selected) {
      selected.scrollIntoView({ block: "nearest" });
    }
  }, [quickPromptIndex, showQuickPrompts]);

  // Detectar "/" no input (pode estar em qualquer posição, desde que após whitespace ou início)
  // Track apenas transição closed→open do popover
  const wasOpenRef = useRef(false);

  const detectFromInput = useCallback((value: string, cursor: number) => {
    const textBefore = value.slice(0, cursor);
    // "/" no início ou após whitespace, seguido de chars não-whitespace (query)
    const match = /(^|(?<=\s))\/(\S*)$/.exec(textBefore);
    if (match) {
      const start = textBefore.length - match[0].length + (match[1] ? match[1].length : 0);
      setSlashStart(start);
      setShowQuickPrompts(true);
      if (!wasOpenRef.current) {
        wasOpenRef.current = true;
        trackMetric("popover.slash_opened");
      }
    } else {
      setShowQuickPrompts(false);
      wasOpenRef.current = false;
    }
  }, []);

  // Fechar popover
  const closePopover = useCallback(() => {
    setShowQuickPrompts(false);
  }, []);

  // Ref estável para input (usada pelo selectSkillFromPopover para splice)
  const inputValueRef = useRef(input);
  useEffect(() => { inputValueRef.current = input; }, [input]);

  // Ref estável para slashStart (evita recriação do callback)
  const slashStartRef = useRef(slashStart);
  useEffect(() => { slashStartRef.current = slashStart; }, [slashStart]);

  // Selecionar item — faz splice na posição do /query em vez de substituir o input inteiro
  const selectSkillFromPopover = useCallback(
    (item: SkillItem) => {
      // Hint item (sem diretório) → abrir diálogo de seleção de diretório
      if (item.slug === "hint:no-directory") {
        setShowQuickPrompts(false);
        setInputRef.current("");
        void (async () => {
          if (isElectron()) {
            const api = getElectronAPI();
            if (!api?.selectDirectory) return;
            const selected = await api.selectDirectory();
            if (!selected) return;
            let branch: string | null = null;
            let isWorktree = false;
            if (api.getGitInfo) {
              const info = await api.getGitInfo(selected);
              branch = info.branch;
              isWorktree = info.isWorktree;
            }
            setWorkingDirectory(selected, branch, isWorktree);
          } else {
            // Browser: prompt simples como fallback
            const dir = typeof window.prompt === "function"
              ? window.prompt("Caminho do diretório de trabalho:")
              : null;
            if (!dir) return;
            setWorkingDirectory(dir, null);
          }
        })();
        return;
      }

      let instruction: string;
      switch (item.kind) {
        case "quick-prompt":
          // Quick prompts injetam o texto do prompt diretamente
          instruction = item.description;
          break;
        case "mcp":
          // Menção @mcp:key — expandida no submit via expandMentions
          instruction = `@mcp:${item.slug} `;
          break;
        case "file":
          // Menção @file:path
          instruction = `@file:${item.description || item.name} `;
          break;
        case "folder":
          // Menção @folder:path
          instruction = `@folder:${item.description || item.name} `;
          break;
        default:
          // Menção @skill:Name — expandida no submit via expandMentions
          instruction = `@skill:${item.name} `;
      }

      // Splice: substitui apenas o trecho /query pelo instruction
      const currentInput = inputValueRef.current;
      const start = slashStartRef.current;
      const beforeSlash = currentInput.slice(0, start);
      // Encontrar o fim do /query (próximo whitespace ou fim do input)
      const afterSlashText = currentInput.slice(start + 1);
      const spaceIdx = afterSlashText.search(/\s/);
      const queryEnd = start + 1 + (spaceIdx >= 0 ? spaceIdx : afterSlashText.length);
      const afterQuery = currentInput.slice(queryEnd);
      const newValue = beforeSlash + instruction + afterQuery;

      setInputRef.current(newValue);
      setShowQuickPrompts(false);
      setQuickPromptIndex(0);
      trackMetric("popover.slash_item_selected", "count", 1, { item_kind: item.kind });

      const cursorPos = beforeSlash.length + instruction.length;
      requestAnimationFrame(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          inputRef.current.setSelectionRange(cursorPos, cursorPos);
          inputRef.current.style.height = "auto";
          inputRef.current.style.height =
            Math.min(inputRef.current.scrollHeight, TEXTAREA_MAX_HEIGHT) + "px";
        }
      });
    },
    [inputRef, setWorkingDirectory],
  );

  return {
    showQuickPrompts,
    filteredSkills,
    quickPromptIndex,
    setQuickPromptIndex,
    quickPromptsRef,
    selectSkillFromPopover,
    detectFromInput,
    closePopover,
    loading: fileLoading,
  };
}
