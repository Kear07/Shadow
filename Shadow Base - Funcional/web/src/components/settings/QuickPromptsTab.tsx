"use client";

import { useState, useCallback } from "react";
import { loadQuickPrompts, saveQuickPrompts, type QuickPrompt } from "@/lib/quick-prompts";
import {
  Plus,
  Pencil,
  Save,
  Zap,
} from "lucide-react";
import {
  Button,
  EmptyState,
  IconButton,
  Input,
  Kbd,
  SettingsPageLayout,
  Textarea,
  Tooltip,
} from "@/design-system";

// ─── Component ──────────────────────────────────────────────────────

export function QuickPromptsTab() {
  const [prompts, setPrompts] = useState<QuickPrompt[]>(loadQuickPrompts);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editPrompt, setEditPrompt] = useState("");

  const startEdit = useCallback((p: QuickPrompt) => {
    setEditingId(p.id);
    setEditLabel(p.label);
    setEditPrompt(p.prompt);
  }, []);

  const saveEdit = useCallback(() => {
    if (!editingId || !editLabel.trim() || !editPrompt.trim()) return;
    const updated = prompts.map((p) =>
      p.id === editingId ? { ...p, label: editLabel.trim(), prompt: editPrompt.trim() } : p,
    );
    setPrompts(updated);
    saveQuickPrompts(updated);
    setEditingId(null);
  }, [editingId, editLabel, editPrompt, prompts]);

  const cancelEdit = useCallback(() => setEditingId(null), []);

  const addPrompt = useCallback(() => {
    const newPrompt: QuickPrompt = {
      id: `custom-${Date.now()}`,
      label: "Novo prompt",
      prompt: "Descreva aqui o que a IA deve fazer...",
    };
    const updated = [...prompts, newPrompt];
    setPrompts(updated);
    saveQuickPrompts(updated);
    startEdit(newPrompt);
  }, [prompts, startEdit]);

  const removePrompt = useCallback(
    (id: string) => {
      const updated = prompts.filter((p) => p.id !== id);
      setPrompts(updated);
      saveQuickPrompts(updated);
      if (editingId === id) setEditingId(null);
    },
    [prompts, editingId],
  );

  return (
    <SettingsPageLayout
      maxWidth="2xl"
      title="Prompts Rápidos"
      subtitle={<>Crie atalhos para ações frequentes. Prompts aparecem ao digitar <Kbd>/</Kbd> no chat.</>}
      headerActions={
        <Button size="sm" onClick={addPrompt} className="gap-1.5">
          <Plus className="h-3.5 w-3.5" />
          Novo prompt
        </Button>
      }
    >
      {/* Prompt list */}
      <div className="rounded-lg border border-border overflow-hidden divide-y divide-border/50">
        {prompts.map((p) => (
          <div key={p.id} className="px-3.5 py-3 hover:bg-muted/30 transition-colors">
            {editingId === p.id ? (
              /* Modo de edição */
              <div className="space-y-2">
                <Input
                  value={editLabel}
                  onChange={(e) => setEditLabel(e.target.value)}
                  placeholder="Nome do prompt"
                  className="text-base"
                />
                <Textarea
                  value={editPrompt}
                  onChange={(e) => setEditPrompt(e.target.value)}
                  placeholder="Texto do prompt..."
                  rows={3}
                  className="text-sm font-mono resize-none"
                />
                <div className="flex items-center gap-2">
                  <Button size="sm" onClick={saveEdit} className="gap-1">
                    <Save className="h-3 w-3" />
                    Salvar
                  </Button>
                  <Button variant="ghost" size="sm" onClick={cancelEdit}>
                    Cancelar
                  </Button>
                </div>
              </div>
            ) : (
              /* Modo de visualização */
              <div className="flex items-start justify-between gap-2 group">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Zap className="h-3 w-3 text-warning shrink-0" />
                    <span className="text-base font-medium text-foreground">{p.label}</span>
                  </div>
                  <p className="text-xs text-muted-foreground/50 mt-0.5 truncate font-mono pl-5">
                    {p.prompt}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                  <Tooltip content="Editar">
                    <IconButton
                      size="sm"
                      variant="muted"
                      onClick={() => startEdit(p)}
                      aria-label="Editar"
                    >
                      <Pencil className="h-3 w-3" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip content="Remover">
                    <IconButton
                      size="sm"
                      variant="destructive"
                      onClick={() => removePrompt(p.id)}
                      aria-label="Remover"
                    >
                      <Zap className="h-3 w-3" />
                    </IconButton>
                  </Tooltip>
                </div>
              </div>
            )}
          </div>
        ))}

        {prompts.length === 0 && (
          <EmptyState
            icon={Zap}
            title="Nenhum prompt configurado."
            description="Crie prompts para acessá-los rapidamente via / no chat."
          />
        )}
      </div>
    </SettingsPageLayout>
  );
}
