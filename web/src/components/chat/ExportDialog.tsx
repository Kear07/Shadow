"use client";

import { useState, useEffect } from "react";
import { Dialog, Button, SectionHeader, Spinner } from "@/design-system";
import { useChatStore } from "@/store/chatStore";
import { ensureBridgeAI } from "@/store/providerStore";
import { cn } from "@/lib/utils";
import type { ChatMessage, ExportFormat, ExportOptions } from "@shadow/shared";
import {
  FileText,
  FileJson,
  FileCode,
  Globe,
  Download,
  Check,
} from "lucide-react";

interface ExportDialogProps {
  open: boolean;
  onClose: () => void;
}

const FORMATS: { id: ExportFormat; label: string; ext: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "markdown", label: "Markdown", ext: ".md", Icon: FileText },
  { id: "json", label: "JSON", ext: ".json", Icon: FileJson },
  { id: "txt", label: "Texto", ext: ".txt", Icon: FileCode },
  { id: "html", label: "HTML", ext: ".html", Icon: Globe },
];

/**
 * Dialog de exportação de conversa.
 */
export function ExportDialog({ open, onClose }: Readonly<ExportDialogProps>) {
  const inMemoryMessages = useChatStore((s) => s.messages);
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const workingDirectory = useChatStore((s) => s.workingDirectory);

  const [allMessages, setAllMessages] = useState<ChatMessage[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [options, setOptions] = useState<ExportOptions>({
    format: "markdown",
    includeToolSteps: false,
    includeTimestamps: true,
    includeThinking: false,
  });
  const [exported, setExported] = useState(false);

  // Busca todas as mensagens da sessão ao abrir o dialog (não só as 200 em memória)
  useEffect(() => {
    if (!open || !activeSessionId) {
      setAllMessages(null);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);
    (async () => {
      try {
        const provider = ensureBridgeAI();
        const msgs = await provider.getSessionMessages(activeSessionId, workingDirectory ?? undefined);
        if (!cancelled) setAllMessages(msgs);
      } catch (err) {
        if (!cancelled) {
          console.error("[ExportDialog] Falha ao carregar histórico completo:", err);
          setLoadError("Não foi possível carregar o histórico completo — exportando apenas as mensagens visíveis.");
          setAllMessages(inMemoryMessages);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, activeSessionId, workingDirectory, inMemoryMessages]);

  const sourceMessages = allMessages ?? inMemoryMessages;
  const visibleMessages = sourceMessages.filter((m) => m.role !== "system");

  const generateContent = (): string => {
    const { format, includeToolSteps, includeTimestamps, includeThinking } = options;

    if (format === "json") {
      const data = visibleMessages.map((m) => ({
        role: m.role,
        content: m.content,
        ...(includeTimestamps ? { timestamp: m.timestamp } : {}),
        ...(includeToolSteps && m.toolSteps ? { toolSteps: m.toolSteps } : {}),
        ...(includeThinking && m.thinkingContent ? { thinking: m.thinkingContent } : {}),
      }));
      return JSON.stringify(data, null, 2);
    }

    if (format === "markdown") {
      return visibleMessages
        .map((m) => {
          const role = m.role === "user" ? "Usuário" : "Shadow";
          const ts = includeTimestamps ? ` _(${new Date(m.timestamp).toLocaleString("pt-BR")})_` : "";
          let text = `### ${role}${ts}\n\n${m.content}`;

          if (includeThinking && m.thinkingContent) {
            text += `\n\n<details>\n<summary>Raciocínio</summary>\n\n${m.thinkingContent}\n\n</details>`;
          }

          if (includeToolSteps && m.toolSteps) {
            const tools = m.toolSteps
              .map((t) => {
                const resultPreview = t.result ? ` — ${t.result.slice(0, 100)}` : "";
                return `- **${t.toolName}**: ${t.status}${resultPreview}`;
              })
              .join("\n");
            text += `\n\n**Ferramentas:**\n${tools}`;
          }

          return text;
        })
        .join("\n\n---\n\n");
    }

    if (format === "txt") {
      return visibleMessages
        .map((m) => {
          const role = m.role === "user" ? "Usuário" : "Shadow";
          const ts = includeTimestamps ? ` [${new Date(m.timestamp).toLocaleString("pt-BR")}]` : "";
          return `${role}${ts}:\n${m.content}`;
        })
        .join("\n\n" + "=".repeat(50) + "\n\n");
    }

    // HTML
    const rows = visibleMessages
      .map((m) => {
        const role = m.role === "user" ? "Usuário" : "Shadow";
        const bgColor = m.role === "user" ? "#1e40af20" : "#09090b";
        const ts = includeTimestamps
          ? `<small style="color:#666">${new Date(m.timestamp).toLocaleString("pt-BR")}</small><br>`
          : "";
        return `<div style="padding:12px;margin:8px 0;border-radius:8px;background:${bgColor};border:1px solid #27272a">
  <strong>${role}</strong> ${ts}
  <p style="white-space:pre-wrap">${m.content.replaceAll('<', "&lt;").replaceAll('>', "&gt;")}</p>
</div>`;
      })
      .join("\n");

    return `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="UTF-8"><title>Conversa Shadow</title>
<style>body{font-family:system-ui;background:#09090b;color:#fafafa;max-width:700px;margin:0 auto;padding:20px}</style>
</head>
<body>
<h1>Conversa Shadow</h1>
${rows}
</body></html>`;
  };

  const handleExport = () => {
    const content = generateContent();
    const format = FORMATS.find((f) => f.id === options.format)!;
    const mimeTypes: Record<ExportFormat, string> = {
      markdown: "text/markdown",
      json: "application/json",
      txt: "text/plain",
      html: "text/html",
    };

    const blob = new Blob([content], { type: mimeTypes[options.format] });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shadow-chat${format.ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    setExported(true);
    setTimeout(() => setExported(false), 2000);
  };

  return (
    <Dialog open={open} onClose={onClose} title="Exportar Conversa" size="sm">
      <div className="space-y-4">
        {/* Info */}
        <p className="text-xs text-muted-foreground flex items-center gap-2">
          {isLoading ? (
            <>
              <Spinner size={12} />
              Carregando histórico completo...
            </>
          ) : (
            <>{visibleMessages.length} mensagens serão exportadas</>
          )}
        </p>
        {loadError && (
          <p className="text-xs text-warning">{loadError}</p>
        )}

        {/* Formato */}
        <div>
          <SectionHeader size="lg" className="mb-1.5">Formato</SectionHeader>
          <div className="grid grid-cols-2 gap-1.5">
            {FORMATS.map(({ id, label, ext, Icon }) => (
              <Button
                key={id}
                variant="ghost"
                onClick={() => setOptions((o) => ({ ...o, format: id }))}
                className={cn(
                  "flex items-center gap-2 px-3 py-2 h-auto rounded-lg text-left justify-start",
                  options.format === id
                    ? "bg-primary/10 border border-primary/30 text-foreground"
                    : "border border-border/50 text-muted-foreground hover:text-foreground hover:bg-muted/30",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <div>
                  <p className="text-xs font-medium">{label}</p>
                  <p className="text-xs text-muted-foreground">{ext}</p>
                </div>
              </Button>
            ))}
          </div>
        </div>

        {/* Opções */}
        <div>
          <SectionHeader size="lg" className="mb-1.5">Incluir</SectionHeader>
          <div className="space-y-1">
            {[
              { key: "includeTimestamps" as const, label: "Timestamps" },
              { key: "includeToolSteps" as const, label: "Ferramentas executadas" },
              { key: "includeThinking" as const, label: "Raciocínio do modelo" },
            ].map(({ key, label }) => (
              <Button
                key={key}
                variant="ghost"
                onClick={() => setOptions((o) => ({ ...o, [key]: !o[key] }))}
                className="flex items-center gap-2 w-full px-3 py-1.5 h-auto rounded-lg justify-start text-left"
              >
                <div
                  className={cn(
                    "h-4 w-4 rounded border flex items-center justify-center transition-colors",
                    options[key] ? "bg-primary border-primary" : "border-border",
                  )}
                >
                  {options[key] && <Check className="h-2.5 w-2.5 text-primary-foreground" />}
                </div>
                <span className="text-xs text-foreground">{label}</span>
              </Button>
            ))}
          </div>
        </div>

        {/* Botão exportar */}
        <Button
          onClick={handleExport}
          disabled={isLoading || visibleMessages.length === 0}
          className={cn(
            "w-full gap-2",
            exported && "bg-success text-success-foreground hover:bg-success/90",
          )}
        >
          {exported ? (
            <>
              <Check className="h-4 w-4" />
              Exportado!
            </>
          ) : (
            <>
              <Download className="h-4 w-4" />
              Exportar
            </>
          )}
        </Button>
      </div>
    </Dialog>
  );
}
