/**
 * Testes do ShortcutsTab (Settings).
 *
 * Testa a lógica pura dos atalhos (grupos, teclas, labels, símbolos por OS)
 * sem renderizar componentes React pesados.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Mock de isMacOS ─────────────────────────────────────────────────
// Precisamos controlar o retorno pra testar ambas as plataformas.

const isMacOSMock = vi.fn(() => true);

vi.mock("@/store/settingsStore", () => ({
  isMacOS: () => isMacOSMock(),
}));

// ─── Tipos replicados do componente ──────────────────────────────────

interface ShortcutDef {
  keys: string;
  label: string;
  description?: string;
}

interface ShortcutGroup {
  id: string;
  title: string;
  shortcuts: ShortcutDef[];
}

// ─── Helper: monta os grupos de atalhos como o componente faz ────────

function buildShortcutGroups(mac: boolean): ShortcutGroup[] {
  const mod = mac ? "⌘" : "Ctrl";
  return [
    {
      id: "chat",
      title: "Chat",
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
      shortcuts: [
        { keys: `${mod}+K`, label: "Command Palette" },
        { keys: `${mod}+N`, label: "Nova sessão" },
        { keys: `${mod}+F`, label: "Buscar nas mensagens" },
        { keys: `${mod}+,`, label: "Configurações" },
        { keys: `${mod}+D`, label: "Painel de debug" },
        { keys: `${mod}+Shift+P`, label: "Alternar Plan/Build", description: "Funciona de qualquer lugar" },
        { keys: `${mod}+Shift+${mac ? "⌫" : "Backspace"}`, label: "Deletar último par de mensagens" },
      ],
    },
    {
      id: "navigation",
      title: "Navegação",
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
  ];
}

// ─── Testes ──────────────────────────────────────────────────────────

describe("ShortcutsTab — renderiza os 3 grupos", () => {
  it("deve ter exatamente 3 grupos: Chat, Atalhos Globais, Navegação", () => {
    const groups = buildShortcutGroups(true);
    expect(groups).toHaveLength(3);
    expect(groups.map((g) => g.title)).toEqual(["Chat", "Atalhos Globais", "Navegação"]);
  });

  it("cada grupo deve ter um id único", () => {
    const groups = buildShortcutGroups(true);
    const ids = groups.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("ids devem ser 'chat', 'global' e 'navigation'", () => {
    const groups = buildShortcutGroups(true);
    expect(groups.map((g) => g.id)).toEqual(["chat", "global", "navigation"]);
  });
});

describe("ShortcutsTab — todos os atalhos têm keys e labels", () => {
  it("nenhum atalho deve ter keys vazio", () => {
    const groups = buildShortcutGroups(true);
    for (const group of groups) {
      for (const sc of group.shortcuts) {
        expect(sc.keys, `atalho com label "${sc.label}" tem keys vazio`).toBeTruthy();
      }
    }
  });

  it("nenhum atalho deve ter label vazio", () => {
    const groups = buildShortcutGroups(true);
    for (const group of groups) {
      for (const sc of group.shortcuts) {
        expect(sc.label, `atalho com keys "${sc.keys}" tem label vazio`).toBeTruthy();
      }
    }
  });

  it("todos os atalhos devem ter keys e labels como strings não vazias (ambas plataformas)", () => {
    for (const mac of [true, false]) {
      const groups = buildShortcutGroups(mac);
      for (const group of groups) {
        for (const sc of group.shortcuts) {
          expect(typeof sc.keys).toBe("string");
          expect(typeof sc.label).toBe("string");
          expect(sc.keys.length).toBeGreaterThan(0);
          expect(sc.label.length).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe("ShortcutsTab — modificador correto por plataforma", () => {
  it("deve usar ⌘ no macOS", () => {
    const groups = buildShortcutGroups(true);
    const globalShortcuts = groups.find((g) => g.id === "global")!.shortcuts;

    // Verifica que todos os atalhos globais que usam modificador têm ⌘
    const withMod = globalShortcuts.filter((sc) => sc.keys.includes("⌘") || sc.keys.includes("Ctrl"));
    for (const sc of withMod) {
      expect(sc.keys, `esperava ⌘ em "${sc.keys}"`).toContain("⌘");
      expect(sc.keys).not.toContain("Ctrl");
    }
  });

  it("deve usar Ctrl fora do macOS", () => {
    const groups = buildShortcutGroups(false);
    const globalShortcuts = groups.find((g) => g.id === "global")!.shortcuts;

    const withMod = globalShortcuts.filter((sc) => sc.keys.includes("⌘") || sc.keys.includes("Ctrl"));
    for (const sc of withMod) {
      expect(sc.keys, `esperava Ctrl em "${sc.keys}"`).toContain("Ctrl");
      expect(sc.keys).not.toContain("⌘");
    }
  });

  it("navegação também deve usar modificador correto", () => {
    for (const mac of [true, false]) {
      const groups = buildShortcutGroups(mac);
      const navShortcuts = groups.find((g) => g.id === "navigation")!.shortcuts;
      const mod = mac ? "⌘" : "Ctrl";

      const withMod = navShortcuts.filter((sc) => sc.keys.includes("⌘") || sc.keys.includes("Ctrl"));
      for (const sc of withMod) {
        expect(sc.keys).toContain(mod);
      }
    }
  });
});

describe("ShortcutsTab — símbolo de Backspace muda por OS", () => {
  it("deve usar ⌫ no macOS", () => {
    const groups = buildShortcutGroups(true);
    const globalShortcuts = groups.find((g) => g.id === "global")!.shortcuts;
    const deleteShortcut = globalShortcuts.find((sc) => sc.label === "Deletar último par de mensagens")!;

    expect(deleteShortcut.keys).toContain("⌫");
    expect(deleteShortcut.keys).not.toContain("Backspace");
  });

  it("deve usar Backspace fora do macOS", () => {
    const groups = buildShortcutGroups(false);
    const globalShortcuts = groups.find((g) => g.id === "global")!.shortcuts;
    const deleteShortcut = globalShortcuts.find((sc) => sc.label === "Deletar último par de mensagens")!;

    expect(deleteShortcut.keys).toContain("Backspace");
    expect(deleteShortcut.keys).not.toContain("⌫");
  });

  it("formato completo do atalho de delete no macOS: ⌘+Shift+⌫", () => {
    const groups = buildShortcutGroups(true);
    const globalShortcuts = groups.find((g) => g.id === "global")!.shortcuts;
    const deleteShortcut = globalShortcuts.find((sc) => sc.label === "Deletar último par de mensagens")!;

    expect(deleteShortcut.keys).toBe("⌘+Shift+⌫");
  });

  it("formato completo do atalho de delete fora do macOS: Ctrl+Shift+Backspace", () => {
    const groups = buildShortcutGroups(false);
    const globalShortcuts = groups.find((g) => g.id === "global")!.shortcuts;
    const deleteShortcut = globalShortcuts.find((sc) => sc.label === "Deletar último par de mensagens")!;

    expect(deleteShortcut.keys).toBe("Ctrl+Shift+Backspace");
  });
});

// ─── Validação do source real do componente ──────────────────────────

import { readFileSync } from "fs";
import { resolve } from "path";

const componentSrc = readFileSync(resolve(__dirname, "..", "ShortcutsTab.tsx"), "utf-8");

describe("ShortcutsTab — validação do source", () => {
  it("deve importar isMacOS de @/store/settingsStore", () => {
    expect(componentSrc).toContain("isMacOS");
    expect(componentSrc).toContain("@/store/settingsStore");
  });

  it("deve conter os 3 ids de grupo: chat, global, navigation", () => {
    expect(componentSrc).toContain('"chat"');
    expect(componentSrc).toContain('"global"');
    expect(componentSrc).toContain('"navigation"');
  });

  it("deve conter os 3 títulos de grupo", () => {
    expect(componentSrc).toContain('"Chat"');
    expect(componentSrc).toContain('"Atalhos Globais"');
    expect(componentSrc).toContain('"Navegação"');
  });

  it("deve usar useMemo para memoizar os grupos", () => {
    expect(componentSrc).toContain("useMemo");
  });

  it("deve conter condicional ternário para macOS vs não-macOS (⌘ vs Ctrl)", () => {
    expect(componentSrc).toMatch(/isMacOS\(\)\s*\?\s*"⌘"\s*:\s*"Ctrl"/);
  });

  it("deve conter condicional para Backspace/⌫", () => {
    expect(componentSrc).toContain("⌫");
    expect(componentSrc).toContain("Backspace");
  });
});
