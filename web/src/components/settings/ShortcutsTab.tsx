"use client";

import { useMemo } from "react";
import { Kbd, SectionHeader, SettingsPageLayout } from '@/design-system'
import { isMacOS } from "@/store/settingsStore";
import {
  Keyboard,
  MessageSquare,
  Navigation,
} from "lucide-react";

// ─── Types ──────────────────────────────────────────────────────────

interface ShortcutDef {
  keys: string;
  label: string;
  description?: string;
}

interface ShortcutGroup {
  id: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  shortcuts: ShortcutDef[];
}

// ─── Component ──────────────────────────────────────────────────────

export function ShortcutsTab() {
  const mod = isMacOS() ? "⌘" : "Ctrl";

  const shortcutGroups: ShortcutGroup[] = useMemo(
    () => [
      {
        id: "chat",
        title: "Chat",
        icon: MessageSquare,
        shortcuts: [
          { keys: "Enter", label: "Enviar mensagem" },
          { keys: "Shift+Enter", label: "Nova linha" },
          { keys: "↑", label: "Navegar no histórico", description: "Quando o input está vazio ou cursor no início" },
          { keys: "Esc", label: "Ação contextual", description: "Fecha popover → para geração → cancela reply → sai do histórico" },
          { keys: `${mod}+Shift+B`, label: "Alternar Build/Plan", description: "No input, quando nenhum popover está aberto" },
          { keys: "@", label: "Mencionar agente", description: "MCP e arquivos são acessíveis via popover /" },
          { keys: "/", label: "Skills e ferramentas MCP" },
        ],
      },
      {
        id: "global",
        title: "Atalhos Globais",
        icon: Keyboard,
        shortcuts: [
          { keys: `${mod}+K`, label: "Command Palette" },
          { keys: `${mod}+N`, label: "Nova sessão" },
          { keys: `${mod}+F`, label: "Buscar nas mensagens" },
          { keys: `${mod}+,`, label: "Configurações" },
          { keys: `${mod}+D`, label: "Painel de debug" },
          { keys: `${mod}+Shift+P`, label: "Alternar Plan/Build", description: "Funciona de qualquer lugar" },
          { keys: `${mod}+Shift+${isMacOS() ? "⌫" : "Backspace"}`, label: "Deletar último par de mensagens" },
        ],
      },
      {
        id: "navigation",
        title: "Navegação",
        icon: Navigation,
        shortcuts: [
          { keys: `${mod}+[`, label: "Sessão anterior" },
          { keys: `${mod}+]`, label: "Próxima sessão" },
          { keys: `${mod}+1`, label: "Sidebar: Agentes" },
          { keys: `${mod}+2`, label: "Sidebar: Sessões" },
          { keys: `${mod}+3`, label: "Sidebar: Planos" },
          { keys: "↑↓", label: "Navegar no popover", description: "Quando um popover está aberto" },
          { keys: "Enter / Tab", label: "Selecionar item do popover" },
        ],
      },
    ],
    [mod],
  );

  return (
    <SettingsPageLayout
      maxWidth="2xl"
      title="Atalhos de Teclado"
      subtitle="Referência rápida de todos os atalhos disponíveis no Shadow."
    >
      {shortcutGroups.map((group) => {
        const Icon = group.icon;
        return (
          <div key={group.id}>
            <div className="flex items-center gap-2 mb-3">
              <Icon className="h-3.5 w-3.5 text-muted-foreground" />
              <SectionHeader size="sm">
                {group.title}
              </SectionHeader>
            </div>
            <div className="rounded-lg border border-border overflow-hidden">
              {group.shortcuts.map((sc, i) => (
                <div
                  key={`${group.id}-${i}`}
                  className={`flex items-center justify-between px-3.5 py-2.5 hover:bg-muted/30 transition-colors duration-fast${i > 0 ? " border-t border-border/50" : ""}`}
                >
                  <div className="min-w-0">
                    <span className="text-xs text-foreground">{sc.label}</span>
                    {sc.description && (
                      <span className="text-xs text-muted-foreground/50 mt-0.5 block">{sc.description}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0 ml-4">
                    {sc.keys.split("+").map((key, j) => (
                      <span key={j}>
                        {j > 0 && <span className="text-muted-foreground/30 text-xs mx-0.5">+</span>}
                        <Kbd>{key.trim()}</Kbd>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </SettingsPageLayout>
  );
}
