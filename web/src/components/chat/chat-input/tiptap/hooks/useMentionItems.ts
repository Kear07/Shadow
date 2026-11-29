"use client";

import { useMemo, useEffect, useCallback, useRef, useState } from "react";
import { useAgentStore } from "@/store/agentStore";
import { useMCPStore } from "@/store/mcpStore";
import { getAgentAvatarFromAgent } from "@/lib/agentAvatars";
import { stripDiacritics } from "@/components/chat/utils";
import type { MentionKind } from "../extensions/mention-node";

export interface MentionSuggestionItem {
  id: string;
  label: string;
  kind: MentionKind;
  description?: string;
  emoji?: string;
  avatarUrl?: string;
  section: "agents" | "tools";
}

/**
 * Normalize text for accent-insensitive comparison.
 */
function normalize(text: string): string {
  return stripDiacritics(text.toLowerCase());
}

/**
 * Hook that provides @ mention items for agents and MCP tools.
 *
 * Agents are loaded from agentStore (fetched on mount if needed).
 * MCP tools are expanded flat from connected servers — each individual tool
 * is listed as a separate item, making drill-down unnecessary.
 *
 * All filtering is accent-insensitive via stripDiacritics.
 */
export function useMentionItems() {
  const agents = useAgentStore((s) => s.agents);
  const hasFetched = useAgentStore((s) => s.hasFetched);
  const fetchAgents = useAgentStore((s) => s.fetchAgents);
  const mcpServers = useMCPStore((s) => s.servers);

  // Flat list of individual tools from all connected MCP servers
  const [toolItems, setToolItems] = useState<MentionSuggestionItem[]>([]);
  const loadedServersRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!hasFetched) void fetchAgents();
  }, [hasFetched, fetchAgents]);

  // Load tools from connected MCP servers (flat expansion)
  useEffect(() => {
    const connectedServers = mcpServers.filter(
      (s) => s.status === "connected" && s.enabled && (s.toolCount ?? 0) > 0,
    );
    const connectedKeys = connectedServers.map((s) => s.key);

    // Only reload if server set changed
    const currentSet = new Set(connectedKeys);
    const prevSet = loadedServersRef.current;
    const changed =
      currentSet.size !== prevSet.size ||
      [...currentSet].some((k) => !prevSet.has(k));

    if (!changed) return;
    loadedServersRef.current = currentSet;

    // Load all server tools in parallel
    const controllers: AbortController[] = [];

    void Promise.all(
      connectedServers.map(async (server) => {
        const controller = new AbortController();
        controllers.push(controller);

        try {
          const tools = await useMCPStore.getState().getServerTools(server.key);
          if (controller.signal.aborted) return [];

          const serverName = server.serverName || server.key;
          return tools.map(
            (t): MentionSuggestionItem => ({
              id: `tool:${server.key}/${t.name}`,
              label: t.name,
              kind: "tool",
              description: t.description
                ? `${serverName} · ${t.description}`
                : serverName,
              section: "tools",
            }),
          );
        } catch {
          return [];
        }
      }),
    ).then((results) => {
      setToolItems(results.flat());
    });

    return () => controllers.forEach((c) => c.abort());
  }, [mcpServers]);

  // Agent items — memoized from agentStore
  const agentItems = useMemo(
    (): MentionSuggestionItem[] =>
      agents
        .filter((a) => !a.archived)
        .map((a) => ({
          id: `agent:${a.id}`,
          label: a.name,
          kind: "agent" as const,
          description: a.role || undefined,
          emoji: a.emoji || undefined,
          avatarUrl: getAgentAvatarFromAgent(a) || undefined,
          section: "agents" as const,
        })),
    [agents],
  );

  // Combined list: agents first, then individual tools
  const allItems = useMemo(
    () => [...agentItems, ...toolItems],
    [agentItems, toolItems],
  );

  const filterItems = useCallback(
    (query: string): MentionSuggestionItem[] => {
      if (!query) return allItems.slice(0, 20);

      const q = normalize(query);
      return allItems
        .filter(
          (item) =>
            normalize(item.label).includes(q) ||
            (item.description && normalize(item.description).includes(q)),
        )
        .slice(0, 15);
    },
    [allItems],
  );

  // Signal object — new ref when deps change, consumed by TiptapChatEditor to refresh popup
  const dataVersion = useMemo(() => ({ _: allItems.length }), [allItems]);

  return { allItems, filterItems, dataVersion };
}
