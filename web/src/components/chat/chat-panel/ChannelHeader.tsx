"use client";

import { memo, useMemo, useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { Input, IconButton, Button, StatusDot, SectionHeader, Tooltip } from "@/design-system";
import { useChatStore } from "@/store/chatStore";
import { useMCPStore, type MCPServer } from "@/store/mcpStore";
import { useSkillsStore, type Skill } from "@/store/skillsStore";
import { getActiveBridge } from "@/store/providerStore";
import { rebuildSessionsMap } from "@/store/chat/types";
import { ContextIndicator } from "../ContextIndicator";
import { formatTokenCount, formatTokenCountExact } from "@/lib/format-tokens";
import { QuotaIndicator } from "../QuotaIndicator";
import {
  FolderOpen,
  GitBranch,
  GitFork,
  Wrench,
  Zap,
  ChevronDown,
  Server,
  BookOpen,
  Download,
  X,
  Coins,
} from "lucide-react";
import type { CustomAgent } from "@shadow/shared";

// ─── Tipos ──────────────────────────────────────────────────────────

interface ChannelHeaderProps {
  /** Agent resolvido para a sessão ativa (undefined = Wolf padrão) */
  agent: CustomAgent | undefined;
  /** URL do avatar do agent */
  avatarUrl: string | undefined;
  /** Título da sessão ativa */
  sessionTitle: string | undefined;
  /** Abre o ExportDialog para baixar a conversa */
  onOpenExport?: () => void;
}

// ─── Sub-componentes ─────────────────────────────────────────────────

/**
 * AgentIdentity — avatar + name + role.
 */
function AgentIdentity({
  name,
  role,
  emoji,
  avatarUrl,
}: Readonly<{
  name: string;
  role: string;
  emoji?: string;
  avatarUrl?: string;
}>) {
  return (
    <div className="flex items-center gap-2 min-w-0 shrink-0">
      <div className="relative shrink-0">
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={name}
            className="h-6 w-6 rounded-md object-cover"
            draggable={false}
          />
        ) : (
          <div className="h-6 w-6 rounded-md bg-muted flex items-center justify-center text-xs">
            {emoji || "🤖"}
          </div>
        )}
      </div>
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-xs font-semibold text-foreground truncate shrink-0">
          {name}
        </span>
        {role && (
          <>
            <span className="text-muted-foreground/30 text-xs shrink-0">·</span>
            <span className="text-xs text-muted-foreground truncate">
              {role}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * EditableTitle — duplo-clique para renomear o título da sessão inline.
 */
function EditableTitle({ title }: Readonly<{ title: string }>) {
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const inputRef = useRef<HTMLInputElement>(null);

  // Sincroniza draft quando título muda externamente
  useEffect(() => {
    if (!editing) setDraft(title);
  }, [title, editing]);

  // Foca no input ao entrar em modo de edição
  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const confirmRename = useCallback(() => {
    setEditing(false);
    const trimmed = draft.trim();
    if (!trimmed || trimmed === title || !activeSessionId) return;

    // Fire-and-forget rename via bridge
    try {
      const bridge = getActiveBridge();
      bridge?.sessions.rename(activeSessionId, trimmed)?.catch(() => {});
    } catch {
      // Bridge pode não estar pronta, ignorar
    }

    // Atualização otimista na store
    useChatStore.setState((state) => {
      const newSessions = state.sessions.map((s) =>
        s.id === activeSessionId ? { ...s, title: trimmed } : s,
      );
      return { sessions: newSessions, sessionsMap: rebuildSessionsMap(newSessions) };
    });
  }, [draft, title, activeSessionId]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        confirmRename();
      } else if (e.key === "Escape") {
        setDraft(title);
        setEditing(false);
      }
    },
    [confirmRename, title],
  );

  if (editing) {
    return (
      <Input
        ref={inputRef}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={confirmRename}
        onKeyDown={handleKeyDown}
        className={cn(
          "text-xs font-medium text-foreground bg-muted/50 border border-border/60",
          "rounded px-1.5 py-0.5 min-w-0 w-full text-center outline-none",
          "focus:border-primary/50 focus:ring-1 focus:ring-primary/20",
        )}
        data-testid="channel-header-title-input"
      />
    );
  }

  return (
    <span
      className="block text-sm font-medium text-foreground truncate text-center cursor-text rounded px-1.5 py-0.5 hover:bg-muted/30 transition-colors"
      onDoubleClick={() => setEditing(true)}
      title="Duplo-clique para renomear"
      data-testid="channel-header-title"
    >
      {title}
    </span>
  );
}

/**
 * CapabilitiesPill — contagem de servidores MCP + skills com popover detalhado.
 *
 * Pill exibe: (quantidade de servidores MCP) + (quantidade de skills habilitadas).
 * Popover expande com detalhe por servidor (nome + quantidade de ferramentas) e lista de skills.
 */
function CapabilitiesPill() {
  const servers = useMCPStore((s) => s.servers);
  const skills = useSkillsStore((s) => s.skills);
  const [open, setOpen] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{ top: number; right: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const enabledServers = useMemo(() => servers.filter((s) => s.enabled), [servers]);
  const enabledSkills = useMemo(() => skills.filter((s) => s.enabled), [skills]);
  const totalMcpTools = useMemo(
    () => enabledServers.reduce((sum, s) => sum + (s.toolCount ?? 0), 0),
    [enabledServers],
  );

  const statusColor = useMemo(() => {
    if (enabledServers.length === 0) return "idle" as const;
    const someError = enabledServers.some(
      (s) => s.status === "error" || s.status === "disconnected",
    );
    if (someError) return "warning" as const;
    return "success" as const;
  }, [enabledServers]);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    setPopoverPos({ top: rect.bottom + 6, right: window.innerWidth - rect.right });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (
        popoverRef.current && !popoverRef.current.contains(e.target as Node) &&
        triggerRef.current && !triggerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [open]);

  // Contagem da pill: servidores MCP + skills habilitadas (cada um conta como 1)
  const pillCount = enabledServers.length + enabledSkills.length;

  const popover = open && popoverPos
    ? createPortal(
        <div
          ref={popoverRef}
          className={cn(
            "fixed z-30 w-[340px] rounded-lg border border-border",
            "bg-popover/95 ds-popover p-3 space-y-3",
            "animate-in fade-in-0 zoom-in-95 duration-150",
          )}
          style={{ top: popoverPos.top, right: popoverPos.right }}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-foreground">Capacidades</span>
            <IconButton
              size="xs"
              onClick={() => setOpen(false)}
            >
              <X className="h-3 w-3" />
            </IconButton>
          </div>

          {enabledServers.length > 0 && (
            <div className="space-y-1.5">
              <SectionHeader
                size="sm"
                icon={Server}
                trailing={
                  <span className="text-xs text-muted-foreground tabular-nums normal-case tracking-normal">
                    {totalMcpTools} ferramentas
                  </span>
                }
              >
                MCP ({enabledServers.length})
              </SectionHeader>
              {enabledServers.map((server) => (
                <McpServerRow key={server.key} server={server} />
              ))}
            </div>
          )}

          {enabledSkills.length > 0 && (
            <div className="space-y-1.5">
              <SectionHeader size="sm" icon={BookOpen}>
                Skills ({enabledSkills.length})
              </SectionHeader>
              <div className="flex flex-wrap gap-1">
                {enabledSkills.map((skill) => (
                  <SkillTag key={skill.slug} skill={skill} />
                ))}
              </div>
            </div>
          )}

          <WorkspaceInfo />
        </div>,
        document.body,
      )
    : null;

  if (pillCount === 0) return null;

  return (
    <span className="relative flex items-center">
      <Button
        ref={triggerRef}
        variant="ghost"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex items-center gap-1.5 text-xs text-muted-foreground h-auto",
          "hover:text-foreground cursor-pointer",
          "rounded-md px-1.5 py-0.5 border border-transparent",
          open && "text-foreground bg-muted/50 border-border/50",
        )}
        title={`${enabledServers.length} servidores MCP (${totalMcpTools} ferramentas), ${enabledSkills.length} skills`}
      >
        <StatusDot color={statusColor} />
        <Zap className="h-3 w-3 shrink-0" />
        <span className="tabular-nums font-medium">{pillCount}</span>
        <ChevronDown className={cn("h-2.5 w-2.5 transition-transform duration-150", open && "rotate-180")} />
      </Button>
      {popover}
    </span>
  );
}

function McpServerRow({ server }: Readonly<{ server: MCPServer }>) {
  const dotColor = (() => {
    switch (server.status) {
      case "connected": return "success" as const;
      case "connecting": return "warning" as const;
      case "error":
      case "disconnected": return "error" as const;
      default: return "idle" as const;
    }
  })();

  return (
    <div className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-muted/50 transition-colors">
      <StatusDot color={dotColor} pulse={server.status === "connecting"} />
      <span className="text-xs text-foreground truncate flex-1">
        {server.serverName || server.key}
      </span>
      {(server.toolCount ?? 0) > 0 && (
        <span className="text-xs text-muted-foreground tabular-nums">{server.toolCount} ferramentas</span>
      )}
    </div>
  );
}

function SkillTag({ skill }: Readonly<{ skill: Skill }>) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-foreground/80 bg-muted/60 border border-border/40 rounded-md px-1.5 py-0.5">
      <Wrench className="h-2.5 w-2.5 shrink-0 text-muted-foreground" />
      {skill.name}
    </span>
  );
}

/** Informações do workspace — exibidas apenas dentro do popover de capacidades. */
function WorkspaceInfo() {
  const workingDirectory = useChatStore((s) => s.workingDirectory);
  const gitBranch = useChatStore((s) => s.gitBranch);
  const isWorktree = useChatStore((s) => s.isWorktree);

  if (!workingDirectory && !gitBranch) return null;

  return (
    <div className="space-y-1 pt-1 border-t border-border/50">
      {workingDirectory && (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <FolderOpen className="h-3 w-3 shrink-0" />
          <span className="truncate">{workingDirectory.split(/[\\/]/).pop() || workingDirectory}</span>
        </div>
      )}
      {gitBranch && (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {isWorktree ? <GitFork className="h-3 w-3 shrink-0" /> : <GitBranch className="h-3 w-3 shrink-0" />}
          <span className="truncate">{gitBranch}</span>
          {isWorktree && <span className="text-xs text-muted-foreground/50">worktree</span>}
        </div>
      )}
    </div>
  );
}

// ─── Componente Principal ─────────────────────────────────────────────────

/**
 * ChannelHeader — toolbar contextual no topo da área de chat.
 *
 * Substitui a antiga ContextBar. Layout:
 *  - Esquerda: Identidade do agent (avatar + nome + papel)
 *  - Centro: Título da sessão (editável via duplo-clique)
 *  - Direita: Pill de capacidades | Indicador de contexto (uso %)
 *
 * Info do workspace (diretório, branch, worktree) fica dentro do popover de capacidades.
 * O ChatHeader global (logo, busca, novo, plugins, configurações) NÃO é afetado.
 */
/**
 * ConversationTokensPill — total de tokens da conversa carregada.
 *
 * Soma o campo `tokens` de cada mensagem já carregada no store. A paginação
 * traz 15 mensagens por vez, então o total cresce conforme o usuário rola
 * para cima: quando ainda há páginas antigas, o rótulo avisa que é parcial.
 */
function ConversationTokensPill() {
  const messages = useChatStore((s) => s.messages);
  const hasMoreMessages = useChatStore((s) => s.hasMoreMessages);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const totals = useMemo(() => {
    let input = 0;
    let output = 0;
    let total = 0;
    let counted = 0;
    for (const message of messages ?? []) {
      const tokens = message.tokens;
      if (!tokens) continue;
      input += tokens.input ?? 0;
      output += tokens.output ?? 0;
      total += tokens.total || (tokens.input ?? 0) + (tokens.output ?? 0);
      counted += 1;
    }
    return { input, output, total, counted };
  }, [messages]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (totals.counted === 0) return null;

  const partial = hasMoreMessages ? " · há mensagens antigas por carregar" : "";
  const detail = `Entrada: ${formatTokenCountExact(totals.input)} · Saída: ${formatTokenCountExact(totals.output)} · Total: ${formatTokenCountExact(totals.total)} tokens${partial}`;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-6 items-center gap-1 rounded px-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        title={detail}
        aria-label="Tokens da conversa"
        data-testid="conversation-tokens-pill"
      >
        <Coins className="h-3 w-3 shrink-0" />
        <span className="tabular-nums font-medium">{formatTokenCount(totals.total)}</span>
        <span className="text-muted-foreground/60">tokens</span>
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-1.5 w-64 rounded-lg border border-border bg-popover p-3 shadow-lg">
          <SectionHeader>Tokens da conversa</SectionHeader>
          <div className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
            <span className="tabular-nums">{formatTokenCount(totals.input)} entry</span>
            <span className="text-muted-foreground/20">|</span>
            <span className="tabular-nums">{formatTokenCount(totals.output)} exit</span>
            <span className="text-muted-foreground/20">|</span>
            <span className="tabular-nums">total {formatTokenCount(totals.total)}</span>
          </div>
          <p className="mt-2 text-[11px] leading-snug text-muted-foreground/60">
            {totals.counted} {totals.counted === 1 ? "mensagem carregada" : "mensagens carregadas"}
            {partial}
          </p>
        </div>
      )}
    </div>
  );
}

export const ChannelHeader = memo(function ChannelHeader({
  agent,
  avatarUrl,
  sessionTitle,
  onOpenExport,
}: ChannelHeaderProps) {
  return (
    <div
      className="flex items-center gap-3 px-4 h-[37px] border-b border-border bg-background/95 shrink-0"
      data-testid="channel-header"
    >
      {/* Esquerda: Identidade do agent — exibida apenas em sessões com agent */}
      {agent && (
        <>
          <div className="shrink-0">
            <AgentIdentity
              name={agent.name}
              role={agent.role ?? ""}
              emoji={agent.emoji}
              avatarUrl={avatarUrl}
            />
          </div>
          {/* Separador entre identidade e título */}
          {sessionTitle && <span className="w-px h-4 bg-border" />}
        </>
      )}

      {/* Centro: Título da sessão (duplo-clique para editar) */}
      {sessionTitle && (
        <div className="min-w-0 flex-1 overflow-hidden">
          <EditableTitle title={sessionTitle} />
        </div>
      )}

      {/* Espaçador quando não há título */}
      {!sessionTitle && <div className="flex-1 min-w-0" />}

      {/* Direita: Capacidades + Uso de contexto + Ações */}
      <div className="flex items-center gap-2.5 shrink-0">
        <CapabilitiesPill />

        <span className="w-px h-4 bg-border" />

        <ContextIndicator />
        <ConversationTokensPill />
        <QuotaIndicator />

        {onOpenExport && sessionTitle && (
          <>
            <span className="w-px h-4 bg-border" />
            <Tooltip content="Baixar conversa">
              <IconButton
                size="sm"
                variant="ghost"
                onClick={onOpenExport}
                aria-label="Baixar conversa"
              >
                <Download className="h-3.5 w-3.5" />
              </IconButton>
            </Tooltip>
          </>
        )}
      </div>
    </div>
  );
});

ChannelHeader.displayName = "ChannelHeader";
