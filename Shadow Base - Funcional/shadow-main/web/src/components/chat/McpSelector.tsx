"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { cn } from "@/lib/utils";
import { useMCPStore } from "@/store/mcpStore";
import { useChatStore } from "@/store/chatStore";
import { useFlagsStore } from "@/store/flagsStore";
import { FLAGS } from "@/lib/flag-keys";
import { getSessionDisabledMcpServers, toggleSessionMcpServer, PENDING_SESSION_KEY, SESSION_BLOCKLIST_CHANGED } from "@/lib/session-helpers";
import { trackLog, trackMetric } from "@/lib/telemetry";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { Toggle, DropdownBackdrop, SelectorChip, IconButton, Input, SearchInput, DropdownPanel, DropdownRow, Spinner } from "@/design-system";
import { Plug, Globe, Terminal, X } from "lucide-react";
import { SEARCH_THRESHOLD, filterServers, isServerEffectivelyEnabled } from "@/components/chat/utils";

/** Build description string for an MCP server row */
function mcpServerDescription(server: { type: string; command?: string; args?: string[]; url?: string }): string | undefined {
  if (server.type === "stdio") {
    const cmd = server.command || "";
    const argStr = server.args?.length ? " " + server.args.join(" ") : "";
    return `${cmd}${argStr}`;
  }
  return server.url;
}

/**
 * Chip/dropdown de seleção de servidores MCP.
 *
 * Fica acima do input de texto. Ao clicar, abre um dropdown para cima
 * listando os servidores MCP. O usuário pode ativar/desativar cada servidor.
 * Se houver mais de 5 servidores, exibe barra de pesquisa.
 */
export function McpSelector() {
  const servers = useMCPStore((s) => s.servers);
  const loading = useMCPStore((s) => s.loading);
  const toggling = useMCPStore((s) => s.toggling);
  const toggleServer = useMCPStore((s) => s.toggleServer);
  const importFromConfig = useMCPStore((s) => s.importFromConfig);

  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const perSessionEnabled = useFlagsStore((s) => s.isEnabled(FLAGS.PER_SESSION_CONFIG.key));

  // Per-session blocklist — only used when feature flag is ON
  const [sessionDisabled, setSessionDisabled] = useState<string[]>([]);

  // Sync session blocklist when session changes or flag toggles
  useEffect(() => {
    if (perSessionEnabled) {
      const effectiveId = activeSessionId || PENDING_SESSION_KEY;
      setSessionDisabled(getSessionDisabledMcpServers(effectiveId));
    } else {
      setSessionDisabled([]);
    }
  }, [perSessionEnabled, activeSessionId]);

  // Re-sync when blocklist is modified elsewhere (e.g. chat-actions mcp_session_toggle)
  useEffect(() => {
    if (!perSessionEnabled) return;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.kind !== "mcp") return;
      const effectiveId = activeSessionId || PENDING_SESSION_KEY;
      if (detail.sessionId === effectiveId) {
        setSessionDisabled(getSessionDisabledMcpServers(effectiveId));
      }
    };
    window.addEventListener(SESSION_BLOCKLIST_CHANGED, handler);
    return () => window.removeEventListener(SESSION_BLOCKLIST_CHANGED, handler);
  }, [perSessionEnabled, activeSessionId]);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void importFromConfig();
  }, [importFromConfig]);

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  // Focus search on open
  useEffect(() => {
    if (open && servers.length > SEARCH_THRESHOLD) {
      // Small delay to let the dropdown render
      const t = setTimeout(() => searchRef.current?.focus(), 50);
      return () => clearTimeout(t);
    }
    if (!open) setSearch("");
  }, [open, servers.length]);

  const closeDropdown = useCallback(() => setOpen(false), []);
  useEscapeKey(closeDropdown, open);

  // Compute effective enabled state: globally enabled AND not session-blocked
  const isEffectivelyEnabled = useCallback(
    (server: { key: string; enabled: boolean }) =>
      isServerEffectivelyEnabled(server, perSessionEnabled, sessionDisabled),
    [perSessionEnabled, sessionDisabled],
  );

  const handleToggle = useCallback(
    (serverKey: string) => {
      if (perSessionEnabled) {
        // Per-session toggle: add/remove from session blocklist
        // Uses PENDING_SESSION_KEY when no session exists yet (new conversation)
        const effectiveId = activeSessionId || PENDING_SESSION_KEY;
        toggleSessionMcpServer(effectiveId, serverKey);
        const updated = getSessionDisabledMcpServers(effectiveId);
        const nowDisabled = updated.includes(serverKey);
        setSessionDisabled(updated);
        trackLog("per_session.mcp_toggled", "INFO", {
          action: nowDisabled ? "disabled" : "enabled",
          server_key: serverKey,
        }, activeSessionId ?? undefined, "per-session");
        trackMetric("per_session.mcp_toggled", "count", 1, {
          action: nowDisabled ? "disabled" : "enabled",
        });
      } else {
        // Global toggle
        void toggleServer(serverKey);
      }
    },
    [perSessionEnabled, activeSessionId, toggleServer],
  );

  const activeCount = servers.filter((s) => isEffectivelyEnabled(s)).length;
  const hasServers = servers.length > 0;
  const showSearch = servers.length > SEARCH_THRESHOLD;

  const filtered = useMemo(() => filterServers(servers, search), [servers, search]);

  if (!hasServers && !loading) return null;

  return (
    <div ref={dropdownRef} className="relative">
      {/* Chip */}
      <SelectorChip
        icon={Plug}
        label="MCP"
        count={activeCount}
        color="primary"
        open={open}
        onClick={() => setOpen(!open)}
      />

      {/* Dropdown — abre para cima */}
      {open && (
        <>
          <DropdownBackdrop onClose={() => setOpen(false)} className="z-30" />
          <DropdownPanel
            title="Servidores MCP"
            subtitle={`${activeCount} de ${servers.length} ativo${activeCount !== 1 ? "s" : ""}`}
            search={showSearch ? (
              <SearchInput
                ref={searchRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onClear={() => setSearch("")}
                placeholder="Buscar servidor..."
                compact
              />
            ) : undefined}
            footer="Gerencie servidores nas Configurações"
            direction="up"
            width="lg"
          >
            {(() => {
              if (loading && servers.length === 0) return (
                <div className="flex items-center justify-center py-6 gap-2">
                  <Spinner size={14} />
                  <span className="text-xs text-muted-foreground">Carregando...</span>
                </div>
              );
              if (filtered.length === 0) return (
                <div className="py-6 text-center">
                  <p className="text-xs text-muted-foreground/60">
                    {search ? "Nenhum resultado encontrado" : "Nenhum servidor MCP configurado"}
                  </p>
                </div>
              );
              return filtered.map((server) => (
                <DropdownRow
                  key={server.key}
                  icon={server.type === "stdio" ? <Terminal className="h-3.5 w-3.5" /> : <Globe className="h-3.5 w-3.5" />}
                  label={server.key}
                  description={mcpServerDescription(server)}
                  trailing={
                    <Toggle
                      checked={isEffectivelyEnabled(server)}
                      onChange={() => handleToggle(server.key)}
                      disabled={toggling === server.key || (perSessionEnabled && !server.enabled)}
                      color="primary"
                      label={`Ativar/desativar ${server.key}`}
                    />
                  }
                  title={server.key}
                />
              ));
            })()}
          </DropdownPanel>
        </>
      )}
    </div>
  );
}
