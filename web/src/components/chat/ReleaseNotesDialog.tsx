"use client";

import { useEffect, useState, useCallback } from "react";
import { Dialog, Spinner } from "@/design-system";
import { MarkdownLazy } from "@/components/MarkdownLazy";
import type { ElectronWindow } from "@/store/settingsStore";

interface ReleaseNotesDialogProps {
  open: boolean;
  onClose: () => void;
  /** Versão da release (exibida no título). */
  version?: string;
}

/**
 * Modal de release notes — busca o markdown via IPC (main process → S3)
 * e renderiza com o MarkdownRenderer do projeto.
 * Se não houver release notes, exibe mensagem genérica.
 */
export function ReleaseNotesDialog({ open, onClose, version }: Readonly<ReleaseNotesDialogProps>) {
  const [notes, setNotes] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const fallbackNotes = version
    ? `## Shadow v${version}\n\nEsta versão inclui melhorias de desempenho, correções de bugs e ajustes gerais de estabilidade.\n\nPara mais detalhes, consulte o histórico de releases no repositório do projeto.`
    : `## Nova versão\n\nEsta versão inclui melhorias de desempenho, correções de bugs e ajustes gerais de estabilidade.`;

  const fetchNotes = useCallback(async () => {
    const api = (typeof window !== "undefined" ? (window as ElectronWindow).electronAPI : null);
    if (!api?.getReleaseNotes) return;

    setLoading(true);
    setNotes(null);

    try {
      const result = await api.getReleaseNotes();
      setNotes(result);
    } catch {
      // fallback será usado
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void fetchNotes();
    }
  }, [open, fetchNotes]);

  const title = version ? `Novidades — v${version}` : "Novidades";

  return (
    <Dialog open={open} onClose={onClose} title={title} size="lg">
      <div className="max-h-[60vh] overflow-y-auto px-1">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
            <Spinner size={16} />
            <span className="text-sm">Carregando release notes...</span>
          </div>
        ) : (
          <MarkdownLazy content={notes?.trim() ? notes : fallbackNotes} className="text-sm" />
        )}
      </div>
    </Dialog>
  );
}
