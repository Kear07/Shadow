/**
 * @vitest-environment happy-dom
 *
 * Testes de renderização do SettingsDialog — cobre os code paths JSX
 * que os testes puros em settings-dialog.test.ts não alcançam:
 *   - Retorna null quando open=false
 *   - Renderiza modal com título "Configurações" quando open=true
 *   - Renderiza 4 headers de categoria na sidebar
 *   - Renderiza todas as labels de tabs fixas
 *   - Botão de fechar (X) chama onClose
 *   - Clique no backdrop chama onClose
 *   - Clique no modal NÃO chama onClose (stopPropagation)
 *   - Troca de tab: tab clicada fica ativa (classe bg-primary/10)
 *   - initialTab prop abre na tab especificada
 *   - Tabs dinâmicas de provider injetadas na categoria Sistema
 *   - settingsTab da store sincroniza a tab ativa
 *   - Fallback reseta tab inválida pra "general"
 *   - FixedTabContent renderiza componente correto por tabId
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent, act } from "@testing-library/react";
import React from "react";

// ── Lucide-react stub — renderiza <svg data-testid="icon-{Name}"> ───────────
// Inclui TODOS os ícones usados por SettingsDialog + tabs filhas.
// ── Store mocks ─────────────────────────────────────────────────────────────

let chatState: Record<string, unknown> = {};

vi.mock("@/store/chatStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel(chatState),
    {
      getState: () => chatState,
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useChatStore: store };
});

let providerState: Record<string, unknown> = {};

vi.mock("@/store/providerStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel(providerState),
    {
      getState: () => providerState,
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useProviderStore: store };
});

// ── Flags mock — heartbeat habilitado, connectors desabilitado por padrão ────
const mockFlagsEnabled = vi.hoisted(() => ({
  heartbeat: true,
  connectors: false,
}));

vi.mock("@/store/flagsStore", () => {
  const isEnabled = (key: string) => {
    if (key === "shadow_is_enable_heartbeat") return mockFlagsEnabled.heartbeat;
    if (key === "shadow_is_enable_connectors") return mockFlagsEnabled.connectors;
    return false;
  };
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel({ isEnabled }),
    {
      getState: () => ({ isEnabled }),
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useFlagsStore: store };
});

vi.mock("@/lib/flag-keys", () => ({
  FLAGS: {
    HEARTBEAT: { key: "shadow_is_enable_heartbeat", defaultValue: "false", description: "" },
    CONNECTORS: { key: "shadow_is_enable_connectors", defaultValue: "false", description: "" },
    BACKUP: { key: "shadow_is_enable_backup", defaultValue: "false", description: "" },
  },
}));

// ── Hook mock ───────────────────────────────────────────────────────────────
vi.mock("@/hooks/useEscapeKey", () => ({
  useEscapeKey: vi.fn(),
}));

// ── Mocks dos componentes de tab (renderizam div simples com data-testid) ──
vi.mock("@/components/settings/GeneralTab", () => ({
  GeneralTab: () => React.createElement("div", { "data-testid": "tab-general" }, "GeneralTab"),
}));
vi.mock("@/components/settings/ModelsProvidersTab", () => ({
  ModelsProvidersTab: () => React.createElement("div", { "data-testid": "tab-models-providers" }, "ModelsProvidersTab"),
}));
vi.mock("@/components/settings/MCPTab", () => ({
  MCPTab: () => React.createElement("div", { "data-testid": "tab-mcp" }, "MCPTab"),
}));
vi.mock("@/components/settings/ConnectorsTab", () => ({
  ConnectorsTab: () => React.createElement("div", { "data-testid": "tab-connectors" }, "ConnectorsTab"),
}));
vi.mock("@/components/settings/SkillsTab", () => ({
  SkillsTab: () => React.createElement("div", { "data-testid": "tab-skills" }, "SkillsTab"),
}));
vi.mock("@/components/settings/SoulTab", () => ({
  SoulTab: () => React.createElement("div", { "data-testid": "tab-personality" }, "SoulTab"),
}));
vi.mock("@/components/settings/MemoryTab", () => ({
  MemoryTab: () => React.createElement("div", { "data-testid": "tab-memory" }, "MemoryTab"),
}));
vi.mock("@/components/settings/AdvancedTab", () => ({
  AdvancedTab: () => React.createElement("div", { "data-testid": "tab-advanced" }, "AdvancedTab"),
}));
vi.mock("@/components/settings/PluginsTab", () => ({
  PluginsTab: () => React.createElement("div", { "data-testid": "tab-plugins" }, "PluginsTab"),
}));
vi.mock("@/components/settings/RequirementsTab", () => ({
  RequirementsTab: () => React.createElement("div", { "data-testid": "tab-requirements" }, "RequirementsTab"),
}));
vi.mock("@/components/settings/AgentsTab", () => ({
  AgentsTab: ({ onClose }: { onClose: () => void }) =>
    React.createElement("div", { "data-testid": "tab-agents", onClick: onClose }, "AgentsTab"),
}));
vi.mock("@/components/settings/ShortcutsTab", () => ({
  ShortcutsTab: () => React.createElement("div", { "data-testid": "tab-shortcuts" }, "ShortcutsTab"),
}));
vi.mock("@/components/settings/QuickPromptsTab", () => ({
  QuickPromptsTab: () => React.createElement("div", { "data-testid": "tab-quick-prompts" }, "QuickPromptsTab"),
}));
vi.mock("@/components/settings/HeartbeatTab", () => ({
  HeartbeatTab: () => React.createElement("div", { "data-testid": "tab-heartbeat" }, "HeartbeatTab"),
}));

// ── Utils mock ──────────────────────────────────────────────────────────────
vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

// ── Import do componente DEPOIS dos mocks ───────────────────────────────────
import { SettingsDialog } from "../SettingsDialog";

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Reseta o state do chatStore */
function resetChat(overrides?: Record<string, unknown>) {
  chatState = {
    settingsTab: null,
    ...overrides,
  };
}

/** Reseta o state do providerStore (sem bridge por padrão) */
function resetProvider(overrides?: Record<string, unknown>) {
  providerState = {
    bridge: null,
    ...overrides,
  };
}

/** Cria um bridge fake com tabs de provider dinâmicas */
function makeBridgeWithTabs(tabs: Array<{ id: string; label: string; iconName?: string }>) {
  return {
    getSettingsTabs: () =>
      tabs.map((t) => ({
        ...t,
        component: () => Promise.resolve({ default: () => React.createElement("div", null, t.label) }),
      })),
  };
}

// ═══════════════════════════════════════════════════════════════════════════════

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
  resetChat();
  resetProvider();
  mockFlagsEnabled.heartbeat = true;
  mockFlagsEnabled.connectors = false;
});

// ── Renderização condicional ────────────────────────────────────────────────

describe("SettingsDialog render — visibilidade", () => {
  it("retorna null quando open=false", () => {
    const { container } = render(
      <SettingsDialog open={false} onClose={vi.fn()} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("renderiza modal quando open=true", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    expect(screen.getByText("Configurações")).toBeInTheDocument();
  });
});

// ── Headers de categoria ────────────────────────────────────────────────────

describe("SettingsDialog render — headers de categoria", () => {
  it("renderiza 'Aparência' na sidebar", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    expect(screen.getByText("Aparência")).toBeInTheDocument();
  });

  it("renderiza 'Inteligência' na sidebar", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    expect(screen.getByText("Inteligência")).toBeInTheDocument();
  });

  it("renderiza 'Ferramentas' na sidebar", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    expect(screen.getByText("Ferramentas")).toBeInTheDocument();
  });

  it("renderiza 'Sistema' na sidebar", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    expect(screen.getByText("Sistema")).toBeInTheDocument();
  });

  it("renderiza todas as 4 categorias de uma vez", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    for (const label of ["Aparência", "Inteligência", "Ferramentas", "Sistema"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });
});

// ── Labels de tabs fixas ────────────────────────────────────────────────────

describe("SettingsDialog render — labels de tabs fixas", () => {
  const TAB_LABELS = [
    "Geral",
    "Atalhos",
    "Modelos & Providers",
    "Personalidade",
    "Memórias",
    "Agentes",
    "Skills",
    "Plugins",
    "MCP",
    "Prompts",
    "Heartbeat",
    "Requisitos",
    "Avançado",
  ];

  for (const label of TAB_LABELS) {
    it(`renderiza tab "${label}"`, () => {
      render(<SettingsDialog open={true} onClose={vi.fn()} />);
      expect(screen.getByText(label)).toBeInTheDocument();
    });
  }

  it("renderiza todas as 13 tabs fixas", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    for (const label of TAB_LABELS) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });
});

// ── Ícones ──────────────────────────────────────────────────────────────────

describe("SettingsDialog render — ícones", () => {
  it("renderiza ícone X no botão de fechar", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    expect(screen.getByTestId("icon-x")).toBeInTheDocument();
  });

  it("renderiza ícone Settings pra tab Geral", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    expect(screen.getByTestId("icon-settings")).toBeInTheDocument();
  });

  it("renderiza ícones de todas as categorias", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    // Ícones usados pelas tabs fixas (kebab-case data-testid from lucide-react mock)
    for (const name of ["settings", "keyboard", "cpu", "heart", "brain", "bot", "zap", "puzzle", "plug", "message-square-quote", "activity", "package-check", "wrench"]) {
      expect(screen.getByTestId(`icon-${name}`)).toBeInTheDocument();
    }
  });
});

// ── Fechar modal ────────────────────────────────────────────────────────────

describe("SettingsDialog render — fechar", () => {
  it("botão X chama onClose", () => {
    const onClose = vi.fn();
    render(<SettingsDialog open={true} onClose={onClose} />);

    // Botão de fechar tem aria-label "Fechar (Esc)"
    const closeBtn = screen.getByLabelText("Fechar (Esc)");
    fireEvent.click(closeBtn);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("clique no backdrop chama onClose", () => {
    const onClose = vi.fn();
    const { container } = render(
      <SettingsDialog open={true} onClose={onClose} />,
    );

    // O backdrop é o primeiro div com a classe fixed
    const backdrop = container.firstChild as HTMLElement;
    fireEvent.click(backdrop);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("clique no modal container NÃO chama onClose (stopPropagation)", () => {
    const onClose = vi.fn();
    render(<SettingsDialog open={true} onClose={onClose} />);

    // O título "Configurações" está dentro do modal container
    const title = screen.getByText("Configurações");
    fireEvent.click(title);

    expect(onClose).not.toHaveBeenCalled();
  });

  it("clique em tab da sidebar NÃO chama onClose", () => {
    const onClose = vi.fn();
    render(<SettingsDialog open={true} onClose={onClose} />);

    fireEvent.click(screen.getByText("Avançado"));

    expect(onClose).not.toHaveBeenCalled();
  });
});

// ── useEscapeKey ────────────────────────────────────────────────────────────

describe("SettingsDialog render — useEscapeKey", () => {
  it("chama useEscapeKey com onClose e open=true", async () => {
    const { useEscapeKey } = await import("@/hooks/useEscapeKey");
    const onClose = vi.fn();

    render(<SettingsDialog open={true} onClose={onClose} />);

    expect(useEscapeKey).toHaveBeenCalledWith(onClose, true);
  });

  it("chama useEscapeKey com open=false (componente retorna null antes)", async () => {
    const { useEscapeKey } = await import("@/hooks/useEscapeKey");

    render(<SettingsDialog open={false} onClose={vi.fn()} />);

    // Quando open=false, o componente retorna null antes de chamar useEscapeKey
    // Na verdade useEscapeKey é chamado antes do return null no React
    // Mas como o hook recebe open como segundo argumento, ele desativa
    expect(useEscapeKey).toHaveBeenCalled();
  });
});

// ── Tab padrão e conteúdo ───────────────────────────────────────────────────

describe("SettingsDialog render — conteúdo de tab padrão", () => {
  it("renderiza GeneralTab por padrão (tab 'general')", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    expect(screen.getByTestId("tab-general")).toBeInTheDocument();
  });

  it("não renderiza outras tabs quando 'general' está ativa", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    expect(screen.queryByTestId("tab-advanced")).not.toBeInTheDocument();
    expect(screen.queryByTestId("tab-mcp")).not.toBeInTheDocument();
  });
});

// ── Troca de tab ────────────────────────────────────────────────────────────

describe("SettingsDialog render — troca de tab", () => {
  it("clicar em 'Avançado' renderiza AdvancedTab", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText("Avançado"));

    expect(screen.getByTestId("tab-advanced")).toBeInTheDocument();
    expect(screen.queryByTestId("tab-general")).not.toBeInTheDocument();
  });

  it("clicar em 'MCP' renderiza MCPTab", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText("MCP"));

    expect(screen.getByTestId("tab-mcp")).toBeInTheDocument();
  });

  it("clicar em 'Skills' renderiza SkillsTab", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText("Skills"));

    expect(screen.getByTestId("tab-skills")).toBeInTheDocument();
  });

  it("clicar em 'Plugins' renderiza PluginsTab", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText("Plugins"));

    expect(screen.getByTestId("tab-plugins")).toBeInTheDocument();
  });

  it("clicar em 'Modelos & Providers' renderiza ModelsProvidersTab", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText("Modelos & Providers"));

    expect(screen.getByTestId("tab-models-providers")).toBeInTheDocument();
  });

  it("clicar em 'Personalidade' renderiza SoulTab", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText("Personalidade"));

    expect(screen.getByTestId("tab-personality")).toBeInTheDocument();
  });

  it("clicar em 'Memórias' renderiza MemoryTab", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText("Memórias"));

    expect(screen.getByTestId("tab-memory")).toBeInTheDocument();
  });

  it("clicar em 'Agentes' renderiza AgentsTab", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText("Agentes"));

    expect(screen.getByTestId("tab-agents")).toBeInTheDocument();
  });

  it("clicar em 'Requisitos' renderiza RequirementsTab", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText("Requisitos"));

    expect(screen.getByTestId("tab-requirements")).toBeInTheDocument();
  });

  it("tab ativa recebe classe visual bg-primary/10", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    // Tab 'Geral' é ativa por padrão
    const geralButton = screen.getByTitle("Geral");
    expect(geralButton.className).toContain("bg-primary/10");
  });

  it("tab inativa NÃO tem classe bg-primary/10", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    // Tab 'Avançado' está inativa por padrão
    const advancedButton = screen.getByTitle("Avançado");
    expect(advancedButton.className).not.toContain("bg-primary/10");
  });

  it("ao trocar de tab, a nova fica ativa e a anterior inativa", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    // Antes: Geral ativa
    expect(screen.getByTitle("Geral").className).toContain("bg-primary/10");

    // Clicar em Avançado
    fireEvent.click(screen.getByText("Avançado"));

    // Depois: Avançado ativa, Geral inativa
    expect(screen.getByTitle("Avançado").className).toContain("bg-primary/10");
    expect(screen.getByTitle("Geral").className).not.toContain("bg-primary/10");
  });
});

// ── initialTab prop ─────────────────────────────────────────────────────────

describe("SettingsDialog render — initialTab", () => {
  it("abre na tab 'advanced' quando initialTab='advanced'", () => {
    render(
      <SettingsDialog open={true} onClose={vi.fn()} initialTab="advanced" />,
    );

    expect(screen.getByTestId("tab-advanced")).toBeInTheDocument();
    expect(screen.queryByTestId("tab-general")).not.toBeInTheDocument();
  });

  it("abre na tab 'mcp' quando initialTab='mcp'", () => {
    render(
      <SettingsDialog open={true} onClose={vi.fn()} initialTab="mcp" />,
    );

    expect(screen.getByTestId("tab-mcp")).toBeInTheDocument();
  });

  it("tab correspondente ao initialTab fica visualmente ativa", () => {
    render(
      <SettingsDialog open={true} onClose={vi.fn()} initialTab="skills" />,
    );

    expect(screen.getByTitle("Skills").className).toContain("bg-primary/10");
    expect(screen.getByTitle("Geral").className).not.toContain("bg-primary/10");
  });

  it("abre na tab 'agents' quando initialTab='agents'", () => {
    render(
      <SettingsDialog open={true} onClose={vi.fn()} initialTab="agents" />,
    );

    expect(screen.getByTestId("tab-agents")).toBeInTheDocument();
  });

  it("fallback pra 'general' quando initialTab é inválido", async () => {
    // Tab inválida → useEffect de fallback reseta pra "general"
    await act(async () => {
      render(
        <SettingsDialog open={true} onClose={vi.fn()} initialTab="tab-inexistente" />,
      );
    });

    expect(screen.getByTestId("tab-general")).toBeInTheDocument();
  });
});

// ── settingsTab da store ────────────────────────────────────────────────────

describe("SettingsDialog render — sync com settingsTab da store", () => {
  it("sincroniza activeTab quando settingsTab muda na store", () => {
    // settingsTab na store = "mcp" → deve abrir na tab MCP
    resetChat({ settingsTab: "mcp" });

    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    expect(screen.getByTestId("tab-mcp")).toBeInTheDocument();
  });

  it("settingsTab=null abre na tab padrão (general)", () => {
    resetChat({ settingsTab: null });

    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    expect(screen.getByTestId("tab-general")).toBeInTheDocument();
  });
});

// ── Tabs dinâmicas de provider ──────────────────────────────────────────────

describe("SettingsDialog render — tabs dinâmicas de provider", () => {
  it("renderiza tabs de provider na categoria Sistema", () => {
    const bridge = makeBridgeWithTabs([
      { id: "copilot-auth", label: "Copilot Auth", iconName: "Shield" },
    ]);
    resetProvider({ bridge });

    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    // Tab de provider deve aparecer na sidebar
    expect(screen.getByText("Copilot Auth")).toBeInTheDocument();
  });

  it("renderiza múltiplas tabs de provider", () => {
    const bridge = makeBridgeWithTabs([
      { id: "copilot-auth", label: "Copilot Auth", iconName: "Shield" },
      { id: "anthropic-config", label: "Anthropic Config", iconName: "Lock" },
    ]);
    resetProvider({ bridge });

    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    expect(screen.getByText("Copilot Auth")).toBeInTheDocument();
    expect(screen.getByText("Anthropic Config")).toBeInTheDocument();
  });

  it("tabs de provider aparecem antes de 'Requisitos' na sidebar", () => {
    const bridge = makeBridgeWithTabs([
      { id: "copilot-auth", label: "Copilot Auth", iconName: "Shield" },
    ]);
    resetProvider({ bridge });

    const { container } = render(
      <SettingsDialog open={true} onClose={vi.fn()} />,
    );

    // Busca todos os botões da sidebar (nav)
    const nav = container.querySelector("nav");
    const buttons = nav ? Array.from(nav.querySelectorAll("button")) : [];
    const labels = buttons.map((b) => b.textContent?.trim());

    // "Copilot Auth" deve vir antes de "Requisitos"
    const copilotIdx = labels.indexOf("Copilot Auth");
    const reqIdx = labels.indexOf("Requisitos");
    expect(copilotIdx).toBeGreaterThan(-1);
    expect(reqIdx).toBeGreaterThan(-1);
    expect(copilotIdx).toBeLessThan(reqIdx);
  });

  it("clicar em tab de provider torna ela ativa", () => {
    const bridge = makeBridgeWithTabs([
      { id: "copilot-auth", label: "Copilot Auth", iconName: "Shield" },
    ]);
    resetProvider({ bridge });

    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText("Copilot Auth"));

    // A tab de provider deve ficar ativa
    const providerBtn = screen.getByTitle("Copilot Auth");
    expect(providerBtn.className).toContain("bg-primary/10");
  });

  it("tab de provider usa ícone Shield como fallback quando iconName não existe no ICON_MAP", () => {
    const bridge = makeBridgeWithTabs([
      { id: "custom-tab", label: "Custom Tab" }, // sem iconName → fallback Shield
    ]);
    resetProvider({ bridge });

    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    // Deve renderizar a tab mesmo sem iconName
    expect(screen.getByText("Custom Tab")).toBeInTheDocument();
  });

  it("sem bridge, não renderiza tabs dinâmicas", () => {
    resetProvider({ bridge: null });

    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    // Só as 13 tabs fixas, sem extras
    const nav = screen.getByRole("navigation");
    const buttons = nav.querySelectorAll("button");
    expect(buttons.length).toBe(13);
  });
});

// ── Feature flag connectors=true — substitui MCP por Conectores ─────────────

describe("SettingsDialog render — connectors flag habilitada", () => {
  beforeEach(() => {
    mockFlagsEnabled.connectors = true;
  });

  afterEach(() => {
    mockFlagsEnabled.connectors = false;
  });

  it('tab "Conectores" aparece na sidebar quando flag habilitada', () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    expect(screen.getByText("Conectores")).toBeInTheDocument();
  });

  it('tab "MCP" é removida da sidebar quando flag habilitada', () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    expect(screen.queryByText("MCP")).not.toBeInTheDocument();
  });

  it("total de tabs continua 13 (MCP substituído, não adicionado)", () => {
    resetProvider({ bridge: null });
    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    const nav = screen.getByRole("navigation");
    const buttons = nav.querySelectorAll("button");
    expect(buttons.length).toBe(13);
  });

  it('clicar em "Conectores" renderiza ConnectorsTab', () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText("Conectores"));

    expect(screen.getByTestId("tab-connectors")).toBeInTheDocument();
  });

  it("initialTab='connectors' abre diretamente na tab Conectores", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} initialTab="connectors" />);

    expect(screen.getByTestId("tab-connectors")).toBeInTheDocument();
  });

  it("settingsTab='connectors' sincroniza via store", () => {
    resetChat({ settingsTab: "connectors" });

    render(<SettingsDialog open={true} onClose={vi.fn()} />);

    expect(screen.getByTestId("tab-connectors")).toBeInTheDocument();
  });
});

// ── FixedTabContent — mapeamento completo ───────────────────────────────────

describe("SettingsDialog render — FixedTabContent mapeia tabs corretamente", () => {
  // Tabs visíveis com connectors=false (padrão)
  const TAB_MAP: Array<{ id: string; label: string; testId: string }> = [
    { id: "general", label: "Geral", testId: "tab-general" },
    { id: "shortcuts", label: "Atalhos", testId: "tab-shortcuts" },
    { id: "models-providers", label: "Modelos & Providers", testId: "tab-models-providers" },
    { id: "personality", label: "Personalidade", testId: "tab-personality" },
    { id: "memory", label: "Memórias", testId: "tab-memory" },
    { id: "agents", label: "Agentes", testId: "tab-agents" },
    { id: "skills", label: "Skills", testId: "tab-skills" },
    { id: "plugins", label: "Plugins", testId: "tab-plugins" },
    { id: "mcp", label: "MCP", testId: "tab-mcp" },
    { id: "quick-prompts", label: "Prompts", testId: "tab-quick-prompts" },
    { id: "heartbeat", label: "Heartbeat", testId: "tab-heartbeat" },
    { id: "requirements", label: "Requisitos", testId: "tab-requirements" },
    { id: "advanced", label: "Avançado", testId: "tab-advanced" },
  ];

  for (const { label, testId } of TAB_MAP) {
    it(`tab "${label}" renderiza componente com testId "${testId}"`, () => {
      render(<SettingsDialog open={true} onClose={vi.fn()} />);

      // Clica na tab (exceto Geral que já é padrão)
      if (label !== "Geral") {
        fireEvent.click(screen.getByText(label));
      }

      expect(screen.getByTestId(testId)).toBeInTheDocument();
    });
  }

  // Tab Conectores requer flag ativa
  it('tab "Conectores" renderiza ConnectorsTab (com flag habilitada)', () => {
    mockFlagsEnabled.connectors = true;
    try {
      render(<SettingsDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("Conectores"));
      expect(screen.getByTestId("tab-connectors")).toBeInTheDocument();
    } finally {
      mockFlagsEnabled.connectors = false;
    }
  });
});

// ── AgentsTab recebe onClose ────────────────────────────────────────────────

describe("SettingsDialog render — AgentsTab recebe onClose", () => {
  it("AgentsTab recebe onClose como prop", () => {
    const onClose = vi.fn();
    render(<SettingsDialog open={true} onClose={onClose} />);

    // Navegar pra tab Agentes
    fireEvent.click(screen.getByText("Agentes"));

    // Nosso mock de AgentsTab propaga onClick → onClose
    const agentsDiv = screen.getByTestId("tab-agents");
    fireEvent.click(agentsDiv);

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// ── Estrutura do DOM ────────────────────────────────────────────────────────

describe("SettingsDialog render — estrutura do DOM", () => {
  it("título 'Configurações' está no header", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    const heading = screen.getByText("Configurações");
    expect(heading.tagName).toBe("H2");
  });

  it("sidebar é um elemento <nav>", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    expect(screen.getByRole("navigation")).toBeInTheDocument();
  });

  it("botão de fechar tem aria-label 'Fechar (Esc)'", () => {
    render(<SettingsDialog open={true} onClose={vi.fn()} />);
    expect(screen.getByLabelText("Fechar (Esc)")).toBeInTheDocument();
  });
});
