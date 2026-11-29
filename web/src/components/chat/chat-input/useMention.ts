/**
 * Hook que gerencia o estado de @mention no ChatInput.
 *
 * Responsabilidades (pós-refactor):
 * - Detectar contexto de mention no input
 * - Buscar itens de **agentes** somente (@ é exclusivo para agentes)
 * - Navegar com setas e selecionar itens
 * - Highlight de mentions no backdrop do textarea
 *
 * MCP servers, files, folders e skills migraram para o popover "/" (useSkillPopover).
 *
 * @module chat-input/useMention
 */

import { useState, useRef, useCallback, useMemo, useEffect } from "react";
import { useMCPStore } from "@/store/mcpStore";
import { useAgentStore } from "@/store/agentStore";
import { useSkillsStore } from "@/store/skillsStore";
import { getAgentAvatarFromAgent } from "@/lib/agentAvatars";
import { trackMetric } from "@/lib/telemetry";
import type { MentionItem } from "../MentionPopover";
import { detectMention, type MentionContext } from "./mention-utils";

export interface UseMentionOptions {
  /** Valor atual do input */
  input: string;
  /** Ref do textarea */
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  /** Callback para setar o input (atualiza local + store) */
  setInput: (value: string) => void;
}

export interface UseMentionReturn {
  /** Contexto ativo (null = popover fechado) */
  mentionCtx: MentionContext | null;
  /** Itens do popover */
  mentionItems: MentionItem[];
  /** Índice selecionado */
  mentionIndex: number;
  /** Indica se está carregando itens */
  mentionLoading: boolean;
  /** Se o popover deve ser exibido */
  showMentionPopover: boolean;
  /** Segmentos de texto com mentions destacadas (null se nenhuma mention detectada) */
  mentionSegments: string[] | null;
  /** Detectar mention a partir de um evento de input */
  detectFromInput: (value: string, cursor: number) => void;
  /** Fechar o popover de mention */
  closeMention: () => void;
  /** Selecionar um item (somente agentes) */
  selectMention: (item: MentionItem) => void;
  /** Setar índice selecionado */
  setMentionIndex: React.Dispatch<React.SetStateAction<number>>;
}

/** Altura máxima do textarea (px) — reutilizada ao ajustar altura após seleção */
const TEXTAREA_MAX_HEIGHT = 200;

export function useMention({ input, inputRef, setInput }: UseMentionOptions): UseMentionReturn {
  // ─── Estado ─────────────────────────────────────────────────────
  const [mentionCtx, setMentionCtx] = useState<MentionContext | null>(null);
  const [mentionItems, setMentionItems] = useState<MentionItem[]>([]);
  const [mentionIndex, setMentionIndex] = useState(0);

  // Ref estável para setInput
  const setInputRef = useRef(setInput);
  useEffect(() => { setInputRef.current = setInput; }, [setInput]);

  // ─── Stores ─────────────────────────────────────────────────────
  const mcpServers = useMCPStore((s) => s.servers);
  const agents = useAgentStore((s) => s.agents);
  const agentsHasFetched = useAgentStore((s) => s.hasFetched);
  const fetchAgents = useAgentStore((s) => s.fetchAgents);
  const allSkills = useSkillsStore((s) => s.skills);

  // Buscar agentes no mount (para ter dados quando o user digitar @)
  useEffect(() => {
    if (!agentsHasFetched) {
      void fetchAgents();
    }
  }, [agentsHasFetched, fetchAgents]);

  // ─── Mention highlight ────────────────────────────────────────────
  // Regex para destacar mentions no textarea backdrop
  // Constrói o padrão a partir dos nomes reais dos agentes/skills para evitar matching guloso
  const mentionPattern = useMemo(() => {
    const escape = (s: string) => s.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");

    // @agent:Name — nomes com espaços, precisa de lista exata
    const agentNames = agents
      .filter((a) => !a.archived)
      .map((a) => escape(a.name))
      .sort((a, b) => b.length - a.length); // mais longo primeiro
    const agentAlt = agentNames.length > 0
      ? `@agent:(?:${agentNames.join("|")})`
      : null;

    // @skill:Name — nomes com espaços, precisa de lista exata
    const skillNames = allSkills
      .filter((s) => s.enabled)
      .map((s) => escape(s.name))
      .sort((a, b) => b.length - a.length);
    const skillAlt = skillNames.length > 0
      ? `@skill:(?:${skillNames.join("|")})`
      : null;

    // @mcp:key, @tool:..., @file:..., @folder:... — sem espaços nos valores
    const otherMentions = "@(?:mcp|tool|file|folder):[^\\s]+";

    const parts = [agentAlt, skillAlt, otherMentions].filter(Boolean);
    const pattern = `(${parts.join("|")})`;
    try {
      return new RegExp(pattern, "gi");
    } catch {
      // Fallback: match only static mention types
      return /@(?:mcp|tool|file|folder):[^\s]+/gi;
    }
  }, [agents, allSkills]);

  // Pré-computa segmentos de highlight para as mentions no input atual
  // Guard: pula regex split em textos longos (> 10k chars) — highlight é cosmético
  const mentionSegments = useMemo(() => {
    if (!input || input.length > 10_000) return null;
    const parts = input.split(mentionPattern);
    const hasMention = parts.some((_, i) => i % 2 === 1);
    return hasMention ? parts : null;
  }, [input, mentionPattern]);

  // Chave derivada para o useEffect de busca
  const mentionEffectKey = (() => {
    if (!mentionCtx) return null;
    if (mentionCtx.mode === "top") return `top:${mentionCtx.query}`;
    return `detail:${mentionCtx.serverKey}/${mentionCtx.toolQuery}`;
  })();

  // ─── Busca de itens — agents only no top-level ─────────────────
  useEffect(() => {
    if (!mentionCtx || !mentionEffectKey) {
      setMentionItems([]);
      return;
    }

    if (mentionCtx.mode === "top") {
      const q = mentionCtx.query.toLowerCase();

      // Somente agentes no @
      const agentItems: MentionItem[] = agents
        .filter((a) => !a.archived)
        .filter((a) => !q || a.name.toLowerCase().includes(q) || a.role.toLowerCase().includes(q))
        .slice(0, 10)
        .map((a) => ({
          type: "agent" as const,
          id: `agent:${a.id}`,
          label: a.name,
          description: a.role,
          insertValue: `@agent:${a.name}`,
          emoji: a.emoji || "🤖",
          avatarUrl: getAgentAvatarFromAgent(a),
          section: "agents" as const,
        }));

      setMentionItems(agentItems);
    } else {
      // drill-down: MCP tool-detail (manter funcional para @tool: digitado manualmente)
      const { serverKey, toolQuery } = mentionCtx;
      const controller = new AbortController();

      useMCPStore.getState().getServerTools(serverKey)
        .then((tools) => {
          if (controller.signal.aborted) return;
          const q = (toolQuery || '').toLowerCase();
          const filtered = tools
            .filter((t) => !q || t.name.toLowerCase().includes(q))
            .slice(0, 15);

          setMentionItems(
            filtered.map((t) => ({
              type: 'tool-item' as const,
              id: `tool-item:${serverKey}/${t.name}`,
              label: t.name,
              description: t.description || undefined,
              insertValue: `@tool:${serverKey}/${t.name}`,
            })),
          );
        })
        .catch((err) => {
          if ((err as Error).name !== 'AbortError') {
            setMentionItems([]);
          }
        });

      return () => controller.abort();
    }
  }, [mentionEffectKey, agents, mentionCtx]);

  // Resetar índice quando os itens mudam
  useEffect(() => {
    setMentionIndex(0);
  }, [mentionItems.length]);

  // ─── Detectar mention a partir do input ─────────────────────────
  const prevMentionOpenRef = useRef(false);
  const detectFromInput = useCallback((value: string, cursor: number) => {
    const mention = detectMention(value, cursor);
    if (mention) {
      if (!prevMentionOpenRef.current) {
        prevMentionOpenRef.current = true;
        trackMetric("popover.mention_opened");
      }
      setMentionCtx(mention);
    } else {
      prevMentionOpenRef.current = false;
      setMentionCtx(null);
    }
  }, []);

  // ─── Fechar mention ─────────────────────────────────────────────
  const closeMention = useCallback(() => {
    setMentionCtx(null);
    setMentionItems([]);
  }, []);

  // ─── Selecionar mention ─────────────────────────────────────────
  const selectMention = useCallback(
    (item: MentionItem) => {
      if (!mentionCtx) return;

      // Agente selecionado → inserir @agent:Name e fechar
      if (item.type === "agent") {
        trackMetric("popover.mention_item_selected", "count", 1, { item_type: "agent" });
        const beforeAt = input.slice(0, mentionCtx.start);
        const queryLen = mentionCtx.mode === "top" ? mentionCtx.query.length : 0;
        const afterQuery = input.slice(mentionCtx.start + 1 + queryLen);
        const newInput = beforeAt + item.insertValue + " " + afterQuery;

        setInputRef.current(newInput);
        setMentionCtx(null);
        setMentionItems([]);
        setMentionIndex(0);

        requestAnimationFrame(() => {
          if (inputRef.current) {
            const newCursor = beforeAt.length + item.insertValue.length + 1;
            inputRef.current.focus();
            inputRef.current.setSelectionRange(newCursor, newCursor);
            inputRef.current.style.height = "auto";
            inputRef.current.style.height =
              Math.min(inputRef.current.scrollHeight, TEXTAREA_MAX_HEIGHT) + "px";
          }
        });
        return;
      }

      // Servidor MCP selecionado no nível 1 → drill-down para tools (mantido para @tool: manual)
      if (item.type === "tool" && mentionCtx.mode === "top") {
        trackMetric("popover.mention_item_selected", "count", 1, { item_type: "mcp-server" });
        const serverKey = item.id.replace("tool:", "");
        const server = mcpServers.find((s) => s.key === serverKey);
        const beforeAt = input.slice(0, mentionCtx.start);
        const afterQuery = input.slice(mentionCtx.start + 1 + mentionCtx.query.length);
        const drillPrefix = `@tool:${serverKey}/`;
        const newInput = beforeAt + drillPrefix + afterQuery;

        setInputRef.current(newInput);
        setMentionCtx({
          mode: "tool-detail",
          serverKey,
          serverUrl: server?.url ?? "",
          toolQuery: "",
          start: mentionCtx.start,
        });
        setMentionItems([]);
        setMentionIndex(0);

        requestAnimationFrame(() => {
          if (inputRef.current) {
            const pos = beforeAt.length + drillPrefix.length;
            inputRef.current.focus();
            inputRef.current.setSelectionRange(pos, pos);
            inputRef.current.style.height = "auto";
            inputRef.current.style.height =
              Math.min(inputRef.current.scrollHeight, TEXTAREA_MAX_HEIGHT) + "px";
          }
        });
        return;
      }

      // Seleção final (tool-item — digitado manualmente via @tool:server/name)
      trackMetric("popover.mention_item_selected", "count", 1, { item_type: "mcp-tool" });
      const beforeAt = input.slice(0, mentionCtx.start);
      const queryLen =
        mentionCtx.mode === "tool-detail"
          ? `tool:${mentionCtx.serverKey}/${mentionCtx.toolQuery}`.length
          : mentionCtx.query.length;
      const afterQuery = input.slice(mentionCtx.start + 1 + queryLen);
      const newInput = beforeAt + item.insertValue + " " + afterQuery;

      setInputRef.current(newInput);
      setMentionCtx(null);
      setMentionItems([]);
      setMentionIndex(0);

      requestAnimationFrame(() => {
        if (inputRef.current) {
          const newCursor = beforeAt.length + item.insertValue.length + 1;
          inputRef.current.focus();
          inputRef.current.setSelectionRange(newCursor, newCursor);
          inputRef.current.style.height = "auto";
          inputRef.current.style.height =
            Math.min(inputRef.current.scrollHeight, TEXTAREA_MAX_HEIGHT) + "px";
        }
      });
    },
    [input, mentionCtx, mcpServers, inputRef],
  );

  // ─── Visibilidade do popover ────────────────────────────────────
  // Mostrar o popover sempre que houver contexto de mention ativo,
  // mesmo sem itens — o MentionPopover já tem empty state interno.
  const showMentionPopover = mentionCtx !== null;

  return {
    mentionCtx,
    mentionItems,
    mentionIndex,
    mentionLoading: false, // agentes são síncronos, não precisa de loading
    showMentionPopover,
    mentionSegments,
    detectFromInput,
    closeMention,
    selectMention,
    setMentionIndex,
  };
}
