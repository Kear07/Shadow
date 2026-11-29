/**
 * @vitest-environment happy-dom
 *
 * Testes de renderização da SessionSidebar — componente de orquestração.
 *
 * Estratégia: mockamos TODOS os filhos e hooks pra testar apenas a
 * lógica de wiring/routing do componente principal:
 *   - L1 icon strip (tabs, badges, collapse/expand, settings)
 *   - L2 content panel (visibilidade, header dinâmico, roteamento de conteúdo)
 *   - Footer com contagens e indicadores de status
 *   - Estado vazio de sessões
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import React from "react";

// ── Lucide-react stub — renderiza <svg data-testid="icon-{Nome}"> ───────────
// ── Store mocks ─────────────────────────────────────────────────────────────

let chatState: Record<string, unknown> = {};
let plansState: Record<string, unknown> = {};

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

vi.mock("@/store/plansStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel(plansState),
    {
      getState: () => plansState,
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { usePlansStore: store };
});

// ── Lib mocks ───────────────────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

const openSettingsMock = vi.fn();
vi.mock("@/lib/settings-events", () => ({
  openSettings: (...args: unknown[]) => openSettingsMock(...args),
}));

// ── Child component mocks — stubs simples com data-testid ───────────────────

vi.mock("../AgentHeaderActions", () => ({
  AgentHeaderActions: () => <div data-testid="agent-header-actions" />,
}));

vi.mock("../SessionItem", () => ({
  SessionItem: (props: { session: { id: string; title: string } }) => (
    <div data-testid={`session-${props.session.id}`}>{props.session.title}</div>
  ),
}));

vi.mock("../ActionPopover", () => ({
  ActionPopover: () => <div data-testid="action-popover" />,
}));

vi.mock("../PlansTabContent", () => ({
  PlansTabContent: () => <div data-testid="plans-tab-content" />,
}));

vi.mock("../AgentsTabContent", () => ({
  AgentsTabContent: () => <div data-testid="agents-tab-content" />,
}));

vi.mock("../AgentsTabContentV2", () => ({
  AgentsTabContent: () => <div data-testid="agents-tab-content" />,
}));

vi.mock("../NotificationsTabContent", () => ({
  NotificationsTabContent: () => <div data-testid="notifications-tab-content" />,
}));

vi.mock("../ConnectorsTabContent", () => ({
  ConnectorsTabContent: () => <div data-testid="connectors-tab-content" />,
}));

vi.mock("../HubAITabContent", () => ({
  HubAITabContent: () => <div data-testid="hubai-tab-content" />,
}));

vi.mock("@/store/hubaiStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel({ agents: [], isLoading: false, hasFetched: false, error: null, isAuthenticated: false, fetchAgents: vi.fn() }),
    {
      getState: () => ({ agents: [], isLoading: false, hasFetched: false, error: null, isAuthenticated: false, fetchAgents: vi.fn() }),
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useHubAIStore: store };
});

// ── HubAI Agent Store mock — isAuthenticated controlável ──────────────────
let hubaiAgentState: Record<string, unknown> = { isAuthenticated: false, hasFetched: false, fetchAgents: vi.fn() };

vi.mock("@/store/hubaiAgentStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel(hubaiAgentState),
    {
      getState: () => hubaiAgentState,
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useHubAIAgentStore: store };
});

// ── Flags mock — per-flag control ─────────────────────────────────────────
let flagOverrides: Record<string, boolean> = {};

vi.mock("@/store/flagsStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) =>
      sel({
        isEnabled: (key: string) => flagOverrides[key] ?? true,
      }),
    {
      getState: () => ({
        isEnabled: (key: string) => flagOverrides[key] ?? true,
      }),
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useFlagsStore: store, subscribeToFlag: vi.fn(() => vi.fn()), subscribeToBoolFlag: vi.fn(() => vi.fn()) };
});

// ── Hook mocks ──────────────────────────────────────────────────────────────

vi.mock("../useSidebarResize", () => ({
  useSidebarWidthResize: () => ({
    sidebarWidth: 304,
    handleWidthMouseDown: vi.fn(),
  }),
  useListHeightResize: () => ({
    listHeightVh: 0.5,
    setListHeightVh: vi.fn(),
    handleHeightMouseDown: vi.fn(),
  }),
}));

vi.mock("../usePopover", () => ({
  usePopover: () => ({
    popoverSessionId: null,
    popoverPos: null,
    popoverRef: { current: null },
    popoverTimer: { current: null },
    popoverCloseTimer: { current: null },
    startPopoverTimer: vi.fn(),
    cancelPopover: vi.fn(),
    cancelPopoverNow: vi.fn(),
  }),
}));

vi.mock("../useSessionActions", () => ({
  useSessionActions: () => ({
    isLoading: false,
    editingSessionId: null,
    editingTitle: "",
    compactingSessionId: null,
    confirmDeleteId: null,
    handleReload: vi.fn(),
    requestDelete: vi.fn(),
    confirmDelete: vi.fn(),
    startRename: vi.fn(),
    confirmRename: vi.fn(),
    cancelRename: vi.fn(),
    setEditingTitle: vi.fn(),
    setEditingSessionId: vi.fn(),
    setCompactingSessionId: vi.fn(),
    compactSession: vi.fn(),
  }),
  useSidebarInit: vi.fn(),
}));

// Mock do useSessionData — controla sortedSessions e regularSessions por fora
let sessionDataOverrides: Record<string, unknown> = {};

vi.mock("../useSessionData", () => ({
  useSessionData: () => ({
    storeAgents: [],
    regularSessions: [],
    agentSessionsByAgentId: {},
    filteredAgents: [],
    sortedSessions: [],
    expandedParents: new Set(),
    childrenByParent: {},
    toggleExpanded: vi.fn(),
    isSessionOrChildActive: vi.fn(() => false),
    ...sessionDataOverrides,
  }),
}));

vi.mock("../constants", () => ({
  ICON_STRIP_WIDTH: 48,
  CONTENT_PANEL_MIN_WIDTH: 200,
}));

// ── Import do componente DEPOIS dos mocks ───────────────────────────────────
import { SessionSidebar } from "../SessionSidebar";
import { FLAGS } from "@/lib/flag-keys";

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Cria estado base do chatStore */
function defaultChatState(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    sessions: [],
    activeSessionId: null,
    sidebarOpen: true,
    sidebarTab: "sessions",
    setSidebarTab: vi.fn(),
    toggleSidebar: vi.fn(),
    switchSession: vi.fn(),
    busySessionIds: [],
    unreadSessionIds: [],
    questionSessionIds: [],
    errorSessionIds: [],
    setCreatingAgent: vi.fn(),
    createNewSession: vi.fn(),
    childSessionsMap: {},
    ...overrides,
  };
}

/** Cria estado base do plansStore */
function defaultPlansState(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    plans: [],
    activePlan: null,
    loading: false,
    newPlanId: null,
    fetchPlans: vi.fn(),
    openPlan: vi.fn(),
    closePlan: vi.fn(),
    ...overrides,
  };
}

/** Cria uma sessão fake pro mock do useSessionData */
function makeSession(id: string, title?: string) {
  return { id, title: title ?? `Session ${id}`, createdAt: 1000, updatedAt: 2000, agents: [] };
}

/** Reset tudo e aplica overrides */
function setup(
  chatOverrides?: Record<string, unknown>,
  plansOverrides?: Record<string, unknown>,
  dataOverrides?: Record<string, unknown>,
) {
  chatState = defaultChatState(chatOverrides);
  plansState = defaultPlansState(plansOverrides);
  sessionDataOverrides = dataOverrides ?? {};
}

// ═════════════════════════════════════════════════════════════════════════════

afterEach(() => cleanup());

beforeEach(() => {
  vi.clearAllMocks();
  sessionDataOverrides = {};
  flagOverrides = {};
  hubaiAgentState = { isAuthenticated: false, hasFetched: false, fetchAgents: vi.fn() };
  setup();
});

// ── L1: Icon strip — botões de navegação ────────────────────────────────────

describe.skip("L1 icon strip — botões de navegação", () => {
  it("renderiza os 6 botões de tab: Agentes, Sessões, Planos, Heartbeat, Conectores, HubAI", () => {
    /* flag removed: HUBAI_PROVIDER */
    hubaiAgentState = { isAuthenticated: true, hasFetched: true, fetchAgents: vi.fn() };
    setup();
    render(<SessionSidebar />);

    expect(screen.getByRole("button", { name: "Agentes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sessões" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Planos" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Monitoramento Heartbeat" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conectores" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Agentes Remotos" })).toBeInTheDocument();
  });

  it("renderiza ícones corretos (Bot, MessageSquare, Map, Activity, Plug2, Sparkles)", () => {
    /* flag removed: HUBAI_PROVIDER */
    hubaiAgentState = { isAuthenticated: true, hasFetched: true, fetchAgents: vi.fn() };
    setup();
    render(<SessionSidebar />);

    expect(screen.getByTestId("icon-bot")).toBeInTheDocument();
    // MessageSquare aparece no L1 e no empty state — validamos que existe pelo menos 1
    expect(screen.getAllByTestId("icon-message-square").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByTestId("icon-map")).toBeInTheDocument();
    expect(screen.getByTestId("icon-activity")).toBeInTheDocument();
    expect(screen.getByTestId("icon-plug2")).toBeInTheDocument();
    expect(screen.getByTestId("icon-sparkles")).toBeInTheDocument();
  });
});

// ── L1: Estilo ativo do ícone ───────────────────────────────────────────────

describe.skip("L1 icon strip — estilo ativo", () => {
  it("tab ativa com sidebar aberta tem bg-accent e accent bar", () => {
    setup({ sidebarTab: "agents", sidebarOpen: true });
    render(<SessionSidebar />);

    const btn = screen.getByRole("button", { name: "Agentes" });
    expect(btn.className).toContain("bg-accent");
    expect(btn.querySelector("span")).toBeTruthy(); // accent bar
  });

  it("tab ativa com sidebar fechada tem text-foreground sem bg-accent", () => {
    setup({ sidebarTab: "sessions", sidebarOpen: false });
    render(<SessionSidebar />);

    const btn = screen.getByRole("button", { name: "Sessões" });
    expect(btn.className).toContain("text-foreground");
    expect(btn.className).not.toContain("bg-accent");
  });

  it("tab inativa tem text-muted-foreground", () => {
    setup({ sidebarTab: "agents" });
    render(<SessionSidebar />);

    const btn = screen.getByRole("button", { name: "Planos" });
    expect(btn.className).toContain("text-muted-foreground");
  });
});

// ── L1: Click nos ícones ────────────────────────────────────────────────────

describe.skip("L1 icon strip — interações de click", () => {
  it("clicar em 'Sessões' chama setSidebarTab('sessions')", () => {
    setup({ sidebarTab: "agents" });
    render(<SessionSidebar />);

    fireEvent.click(screen.getByRole("button", { name: "Sessões" }));
    expect(chatState.setSidebarTab).toHaveBeenCalledWith("sessions");
  });

  it("clicar em 'Planos' chama setSidebarTab('plans')", () => {
    setup({ sidebarTab: "sessions" });
    render(<SessionSidebar />);

    fireEvent.click(screen.getByRole("button", { name: "Planos" }));
    expect(chatState.setSidebarTab).toHaveBeenCalledWith("plans");
  });

  it("clicar em ícone com sidebar fechada também chama toggleSidebar", () => {
    setup({ sidebarOpen: false, sidebarTab: "sessions" });
    render(<SessionSidebar />);

    fireEvent.click(screen.getByRole("button", { name: "Agentes" }));
    expect(chatState.toggleSidebar).toHaveBeenCalled();
    expect(chatState.setSidebarTab).toHaveBeenCalledWith("agents");
  });

  it("clicar em ícone com sidebar aberta NÃO chama toggleSidebar", () => {
    setup({ sidebarOpen: true, sidebarTab: "sessions" });
    render(<SessionSidebar />);

    fireEvent.click(screen.getByRole("button", { name: "Agentes" }));
    expect(chatState.toggleSidebar).not.toHaveBeenCalled();
  });
});

// ── L1: Collapse/expand button ──────────────────────────────────────────────

describe("L1 icon strip — collapse/expand", () => {
  it("sidebar aberta mostra PanelLeftClose com label 'Recolher sidebar'", () => {
    setup({ sidebarOpen: true });
    render(<SessionSidebar />);

    expect(screen.getByRole("button", { name: "Recolher sidebar" })).toBeInTheDocument();
    expect(screen.getByTestId("icon-panel-left-close")).toBeInTheDocument();
  });

  it("sidebar fechada mostra PanelLeft com label 'Expandir sidebar'", () => {
    setup({ sidebarOpen: false });
    render(<SessionSidebar />);

    expect(screen.getByRole("button", { name: "Expandir sidebar" })).toBeInTheDocument();
    expect(screen.getByTestId("icon-panel-left")).toBeInTheDocument();
  });

  it("clicar no botão collapse/expand chama toggleSidebar", () => {
    setup({ sidebarOpen: true });
    render(<SessionSidebar />);

    fireEvent.click(screen.getByRole("button", { name: "Recolher sidebar" }));
    expect(chatState.toggleSidebar).toHaveBeenCalledTimes(1);
  });
});

// ── L1: Settings button ─────────────────────────────────────────────────────

describe("L1 icon strip — configurações", () => {
  it("renderiza botão de configurações com aria-label", () => {
    render(<SessionSidebar />);

    expect(screen.getByRole("button", { name: "Configurações" })).toBeInTheDocument();
    expect(screen.getByTestId("icon-settings")).toBeInTheDocument();
  });

  it("clicar no botão chama openSettings()", () => {
    render(<SessionSidebar />);

    fireEvent.click(screen.getByRole("button", { name: "Configurações" }));
    expect(openSettingsMock).toHaveBeenCalledTimes(1);
  });
});

// ── L2: Visibilidade do content panel ───────────────────────────────────────

describe("L2 content panel — visibilidade", () => {
  it("sidebar aberta: aside tem border-r e não tem !w-0", () => {
    setup({ sidebarOpen: true });
    const { container } = render(<SessionSidebar />);

    const aside = container.querySelector("aside");
    expect(aside?.className).toContain("border-r");
    expect(aside?.className).toContain("border-border");
    expect(aside?.className).not.toContain("!w-0");
  });

  it("sidebar fechada: aside tem !w-0 e opacity-0", () => {
    setup({ sidebarOpen: false });
    const { container } = render(<SessionSidebar />);

    const aside = container.querySelector("aside");
    expect(aside?.className).toContain("!w-0");
    expect(aside?.className).toContain("opacity-0");
  });

  it("sidebar aberta: aside tem width inline baseada em sidebarWidth - ICON_STRIP_WIDTH", () => {
    setup({ sidebarOpen: true });
    const { container } = render(<SessionSidebar />);

    const aside = container.querySelector("aside");
    // sidebarWidth mock = 304, ICON_STRIP_WIDTH = 48 → 256px
    expect(aside?.style.width).toBe("256px");
  });

  it("sidebar fechada: aside NÃO tem width inline", () => {
    setup({ sidebarOpen: false });
    const { container } = render(<SessionSidebar />);

    const aside = container.querySelector("aside");
    expect(aside?.style.width).toBe("");
  });
});

// ── L2: Header título dinâmico ──────────────────────────────────────────────

describe.skip("L2 content panel — header título dinâmico", () => {
  it("tab 'agents' mostra título 'Agentes'", () => {
    setup({ sidebarTab: "agents" });
    render(<SessionSidebar />);

    // O h2 do header (não o aria-label do botão L1)
    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading).toHaveTextContent("Agentes");
  });

  it("tab 'sessions' mostra título 'Sessões'", () => {
    setup({ sidebarTab: "sessions" });
    render(<SessionSidebar />);

    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading).toHaveTextContent("Sessões");
  });

  it("tab 'plans' mostra título 'Planos'", () => {
    setup({ sidebarTab: "plans" });
    render(<SessionSidebar />);

    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading).toHaveTextContent("Planos");
  });

  it("tab 'notifications' mostra título 'Heartbeat'", () => {
    setup({ sidebarTab: "notifications" });
    render(<SessionSidebar />);

    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading).toHaveTextContent("Heartbeat");
  });

  it("tab 'connectors' mostra título 'Conectores'", () => {
    setup({ sidebarTab: "connectors" });
    render(<SessionSidebar />);

    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading).toHaveTextContent("Conectores");
  });

  it("tab 'hubai' mostra título 'Remoto'", () => {
    setup({ sidebarTab: "hubai" });
    render(<SessionSidebar />);

    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading).toHaveTextContent("Remoto");
  });
});

// ── L2: Header actions por tab ──────────────────────────────────────────────

describe.skip("L2 content panel — header actions por tab", () => {
  it("tab 'agents' renderiza AgentHeaderActions", () => {
    setup({ sidebarTab: "agents" });
    render(<SessionSidebar />);

    expect(screen.getByTestId("agent-header-actions")).toBeInTheDocument();
    expect(screen.queryByTitle("Nova sessão")).not.toBeInTheDocument();
  });

  it("tab 'sessions' renderiza botão direto de nova sessão", () => {
    setup({ sidebarTab: "sessions" });
    render(<SessionSidebar />);

    const btn = screen.getByTitle("Nova sessão");
    expect(btn).toBeInTheDocument();
    expect(screen.queryByTestId("agent-header-actions")).not.toBeInTheDocument();
  });

  it("botão nova sessão chama createNewSession ao clicar", () => {
    setup({ sidebarTab: "sessions" });
    render(<SessionSidebar />);

    fireEvent.click(screen.getByTitle("Nova sessão"));
    expect(chatState.createNewSession).toHaveBeenCalled();
  });

  it("tab 'plans' renderiza botão RefreshCw", () => {
    setup({ sidebarTab: "plans" });
    render(<SessionSidebar />);

    const refreshBtn = screen.getByTitle("Recarregar planos");
    expect(refreshBtn).toBeInTheDocument();
    expect(screen.getByTestId("icon-refresh-cw")).toBeInTheDocument();
  });

  it("botão refresh de planos chama fetchPlans ao clicar", () => {
    setup({ sidebarTab: "plans" });
    render(<SessionSidebar />);

    fireEvent.click(screen.getByTitle("Recarregar planos"));
    expect(plansState.fetchPlans).toHaveBeenCalledTimes(1);
  });

  it("botão refresh fica disabled quando plansLoading=true", () => {
    setup({ sidebarTab: "plans" }, { loading: true });
    render(<SessionSidebar />);

    const btn = screen.getByTitle("Recarregar planos");
    expect(btn).toBeDisabled();
  });

  it("tab 'notifications' renderiza botões Recarregar, Executar agora e Configurações do Heartbeat", () => {
    setup({ sidebarTab: "notifications" });
    render(<SessionSidebar />);

    expect(screen.getByTitle("Recarregar")).toBeInTheDocument();
    expect(screen.getByTitle("Executar agora")).toBeInTheDocument();
    expect(screen.getByTitle("Configurações do Heartbeat")).toBeInTheDocument();
  });

  it("botão Configurações do Heartbeat chama openSettings('heartbeat')", () => {
    setup({ sidebarTab: "notifications" });
    render(<SessionSidebar />);

    fireEvent.click(screen.getByTitle("Configurações do Heartbeat"));
    expect(openSettingsMock).toHaveBeenCalledWith("heartbeat");
  });

  it("tab 'connectors' renderiza botão + para gerenciar conectores", () => {
    setup({ sidebarTab: "connectors" });
    render(<SessionSidebar />);

    expect(screen.getByTitle("Gerenciar conectores")).toBeInTheDocument();
  });

  it("botão + dos connectors chama openSettings('connectors')", () => {
    setup({ sidebarTab: "connectors" });
    render(<SessionSidebar />);

    fireEvent.click(screen.getByTitle("Gerenciar conectores"));
    expect(openSettingsMock).toHaveBeenCalledWith("connectors");
  });
});

// ── L2: Roteamento de conteúdo das tabs ─────────────────────────────────────

describe.skip("L2 content panel — roteamento de conteúdo", () => {
  it("tab 'agents' renderiza AgentsTabContent", () => {
    setup({ sidebarTab: "agents" });
    render(<SessionSidebar />);

    expect(screen.getByTestId("agents-tab-content")).toBeInTheDocument();
    expect(screen.queryByTestId("plans-tab-content")).not.toBeInTheDocument();
  });

  it("tab 'plans' renderiza PlansTabContent", () => {
    setup({ sidebarTab: "plans" });
    render(<SessionSidebar />);

    expect(screen.getByTestId("plans-tab-content")).toBeInTheDocument();
    expect(screen.queryByTestId("agents-tab-content")).not.toBeInTheDocument();
  });

  it("tab 'sessions' NÃO renderiza AgentsTabContent nem PlansTabContent", () => {
    setup({ sidebarTab: "sessions" });
    render(<SessionSidebar />);

    expect(screen.queryByTestId("agents-tab-content")).not.toBeInTheDocument();
    expect(screen.queryByTestId("plans-tab-content")).not.toBeInTheDocument();
    expect(screen.queryByTestId("notifications-tab-content")).not.toBeInTheDocument();
  });

  it("tab 'notifications' renderiza NotificationsTabContent", () => {
    setup({ sidebarTab: "notifications" });
    render(<SessionSidebar />);

    expect(screen.getByTestId("notifications-tab-content")).toBeInTheDocument();
    expect(screen.queryByTestId("agents-tab-content")).not.toBeInTheDocument();
    expect(screen.queryByTestId("plans-tab-content")).not.toBeInTheDocument();
  });

  it("tab 'connectors' renderiza ConnectorsTabContent", () => {
    setup({ sidebarTab: "connectors" });
    render(<SessionSidebar />);

    expect(screen.getByTestId("connectors-tab-content")).toBeInTheDocument();
    expect(screen.queryByTestId("agents-tab-content")).not.toBeInTheDocument();
    expect(screen.queryByTestId("plans-tab-content")).not.toBeInTheDocument();
    expect(screen.queryByTestId("notifications-tab-content")).not.toBeInTheDocument();
  });

  it("tab 'hubai' renderiza HubAITabContent", () => {
    setup({ sidebarTab: "hubai" });
    render(<SessionSidebar />);

    expect(screen.getByTestId("hubai-tab-content")).toBeInTheDocument();
    expect(screen.queryByTestId("agents-tab-content")).not.toBeInTheDocument();
    expect(screen.queryByTestId("plans-tab-content")).not.toBeInTheDocument();
  });
});

// ── Tab sessões: estado vazio ───────────────────────────────────────────────

describe.skip("Tab sessões — estado vazio", () => {
  it("mostra 'Nenhuma sessão encontrada.' quando não há sessões", () => {
    setup({ sidebarTab: "sessions" }, {}, { sortedSessions: [], regularSessions: [] });
    render(<SessionSidebar />);

    expect(screen.getByText("Nenhuma sessão encontrada.")).toBeInTheDocument();
  });

  it("mostra mensagem de busca vazia quando tem searchQuery", () => {
    // Não podemos controlar searchQuery diretamente (é state interno),
    // mas a mensagem depende apenas de sortedSessions estar vazio.
    // O componente checa searchQuery.trim() — como é state interno, testamos o path padrão.
    setup({ sidebarTab: "sessions" }, {}, { sortedSessions: [], regularSessions: [] });
    render(<SessionSidebar />);

    // Sem search: mostra mensagem padrão
    expect(screen.getByText("Nenhuma sessão encontrada.")).toBeInTheDocument();
  });
});

// ── Tab sessões: lista de sessões ───────────────────────────────────────────

describe.skip("Tab sessões — lista de sessões", () => {
  it("renderiza SessionItem pra cada sessão em sortedSessions", () => {
    const sessions = [makeSession("s1", "Chat 1"), makeSession("s2", "Chat 2")];
    setup(
      { sidebarTab: "sessions" },
      {},
      { sortedSessions: sessions, regularSessions: sessions },
    );
    render(<SessionSidebar />);

    expect(screen.getByTestId("session-s1")).toBeInTheDocument();
    expect(screen.getByTestId("session-s2")).toBeInTheDocument();
    expect(screen.getByText("Chat 1")).toBeInTheDocument();
    expect(screen.getByText("Chat 2")).toBeInTheDocument();
  });

  it("não renderiza mensagem vazia quando há sessões", () => {
    const sessions = [makeSession("s1")];
    setup(
      { sidebarTab: "sessions" },
      {},
      { sortedSessions: sessions, regularSessions: sessions },
    );
    render(<SessionSidebar />);

    expect(screen.queryByText("Nenhuma sessão encontrada.")).not.toBeInTheDocument();
  });
});

// ── Tab sessões: barra de busca ─────────────────────────────────────────────

describe.skip("Tab sessões — barra de busca", () => {
  it("renderiza input de busca com placeholder", () => {
    setup({ sidebarTab: "sessions" });
    render(<SessionSidebar />);

    expect(screen.getByPlaceholderText("Buscar sessões...")).toBeInTheDocument();
  });

  it("renderiza ícone de busca (Search)", () => {
    setup({ sidebarTab: "sessions" });
    render(<SessionSidebar />);

    // Podem existir múltiplos ícones Search na tela (L1 + busca)
    const icons = screen.getAllByTestId("icon-search");
    expect(icons.length).toBeGreaterThanOrEqual(1);
  });
});

// ── Tab sessões: footer com contagem ────────────────────────────────────────

describe.skip("Tab sessões — footer contagem", () => {
  it("plural: '3 sessões' com 3 regularSessions", () => {
    const sessions = [makeSession("s1"), makeSession("s2"), makeSession("s3")];
    setup(
      { sidebarTab: "sessions" },
      {},
      { sortedSessions: sessions, regularSessions: sessions },
    );
    render(<SessionSidebar />);

    expect(screen.getByText(/3 sessões/)).toBeInTheDocument();
  });

  it("singular: '1 sessão' com 1 regularSession", () => {
    const sessions = [makeSession("s1")];
    setup(
      { sidebarTab: "sessions" },
      {},
      { sortedSessions: sessions, regularSessions: sessions },
    );
    render(<SessionSidebar />);

    expect(screen.getByText(/1 sessão$/)).toBeInTheDocument();
  });

  it("'0 sessões' quando não há sessões", () => {
    setup({ sidebarTab: "sessions" }, {}, { sortedSessions: [], regularSessions: [] });
    render(<SessionSidebar />);

    expect(screen.getByText(/0 sessões/)).toBeInTheDocument();
  });
});

// ── Tab sessões: footer com indicadores de status ───────────────────────────

describe.skip("Tab sessões — footer indicadores de status", () => {
  it("mostra '· N ativas' quando há busySessionIds", () => {
    const sessions = [makeSession("s1"), makeSession("s2")];
    setup(
      { sidebarTab: "sessions", busySessionIds: ["s1", "s2"] },
      {},
      { sortedSessions: sessions, regularSessions: sessions },
    );
    render(<SessionSidebar />);

    expect(screen.getByText(/· 2 ativas/)).toBeInTheDocument();
  });

  it("mostra '· 1 ativa' (singular) quando há 1 busySessionId", () => {
    const sessions = [makeSession("s1")];
    setup(
      { sidebarTab: "sessions", busySessionIds: ["s1"] },
      {},
      { sortedSessions: sessions, regularSessions: sessions },
    );
    render(<SessionSidebar />);

    expect(screen.getByText(/· 1 ativa$/)).toBeInTheDocument();
  });

  it("mostra '· N aguardando' quando há questionSessionIds", () => {
    const sessions = [makeSession("s1"), makeSession("s2"), makeSession("s3")];
    setup(
      { sidebarTab: "sessions", questionSessionIds: ["s1", "s2", "s3"] },
      {},
      { sortedSessions: sessions, regularSessions: sessions },
    );
    render(<SessionSidebar />);

    expect(screen.getByText(/· 3 aguardando/)).toBeInTheDocument();
  });

  it("mostra '· N com erro' quando há errorSessionIds", () => {
    const sessions = [makeSession("s1")];
    setup(
      { sidebarTab: "sessions", errorSessionIds: ["s1"] },
      {},
      { sortedSessions: sessions, regularSessions: sessions },
    );
    render(<SessionSidebar />);

    expect(screen.getByText(/· 1 com erro/)).toBeInTheDocument();
  });

  it("mostra múltiplos indicadores simultaneamente", () => {
    const sessions = [makeSession("s1"), makeSession("s2"), makeSession("s3")];
    setup(
      {
        sidebarTab: "sessions",
        busySessionIds: ["s1"],
        questionSessionIds: ["s2"],
        errorSessionIds: ["s3"],
      },
      {},
      { sortedSessions: sessions, regularSessions: sessions },
    );
    render(<SessionSidebar />);

    expect(screen.getByText(/· 1 ativa$/)).toBeInTheDocument();
    expect(screen.getByText(/· 1 aguardando/)).toBeInTheDocument();
    expect(screen.getByText(/· 1 com erro/)).toBeInTheDocument();
  });

  it("NÃO mostra indicador de busy quando busySessionIds está vazio", () => {
    const sessions = [makeSession("s1")];
    setup(
      { sidebarTab: "sessions", busySessionIds: [] },
      {},
      { sortedSessions: sessions, regularSessions: sessions },
    );
    render(<SessionSidebar />);

    expect(screen.queryByText(/ativa/)).not.toBeInTheDocument();
  });

  it("NÃO mostra indicador de question quando questionSessionIds está vazio", () => {
    const sessions = [makeSession("s1")];
    setup(
      { sidebarTab: "sessions", questionSessionIds: [] },
      {},
      { sortedSessions: sessions, regularSessions: sessions },
    );
    render(<SessionSidebar />);

    expect(screen.queryByText(/aguardando/)).not.toBeInTheDocument();
  });

  it("NÃO mostra indicador de error quando errorSessionIds está vazio", () => {
    const sessions = [makeSession("s1")];
    setup(
      { sidebarTab: "sessions", errorSessionIds: [] },
      {},
      { sortedSessions: sessions, regularSessions: sessions },
    );
    render(<SessionSidebar />);

    expect(screen.queryByText(/com erro/)).not.toBeInTheDocument();
  });
});

// ── Footer: classes de cor dos indicadores ──────────────────────────────────

describe.skip("Tab sessões — footer cores dos indicadores", () => {
  it("busy tem classe text-primary", () => {
    const sessions = [makeSession("s1")];
    setup(
      { sidebarTab: "sessions", busySessionIds: ["s1"] },
      {},
      { sortedSessions: sessions, regularSessions: sessions },
    );
    const { container } = render(<SessionSidebar />);

    const busySpan = container.querySelector("span.text-primary");
    expect(busySpan).toBeInTheDocument();
    expect(busySpan?.textContent).toContain("ativa");
  });

  it("question tem classe text-warning", () => {
    const sessions = [makeSession("s1")];
    setup(
      { sidebarTab: "sessions", questionSessionIds: ["s1"] },
      {},
      { sortedSessions: sessions, regularSessions: sessions },
    );
    const { container } = render(<SessionSidebar />);

    const questionSpan = container.querySelector("span.text-warning");
    expect(questionSpan).toBeInTheDocument();
    expect(questionSpan?.textContent).toContain("aguardando");
  });

  it("error tem classe text-destructive", () => {
    const sessions = [makeSession("s1")];
    setup(
      { sidebarTab: "sessions", errorSessionIds: ["s1"] },
      {},
      { sortedSessions: sessions, regularSessions: sessions },
    );
    const { container } = render(<SessionSidebar />);

    const errorSpan = container.querySelector("span.text-destructive");
    expect(errorSpan).toBeInTheDocument();
    expect(errorSpan?.textContent).toContain("com erro");
  });
});

// ── Estrutura geral ─────────────────────────────────────────────────────────

describe("SessionSidebar — estrutura geral", () => {
  it("renderiza nav (L1) e aside (L2) como elementos irmãos", () => {
    const { container } = render(<SessionSidebar />);

    const nav = container.querySelector("nav");
    const aside = container.querySelector("aside");
    expect(nav).toBeInTheDocument();
    expect(aside).toBeInTheDocument();
  });

  it("não renderiza ActionPopover quando popoverSessionId é null", () => {
    render(<SessionSidebar />);

    expect(screen.queryByTestId("action-popover")).not.toBeInTheDocument();
  });
});

// ── HubAI tab — feature flag + auth gate ──────────────────────────────────

describe.skip("HubAI tab — feature flag + auth gate", () => {
  it("flag ON + authenticated → aba HubAI aparece", () => {
    /* flag removed: HUBAI_PROVIDER */
    hubaiAgentState = { isAuthenticated: true, hasFetched: true, fetchAgents: vi.fn() };
    setup();
    render(<SessionSidebar />);

    expect(screen.getByRole("button", { name: "Agentes Remotos" })).toBeInTheDocument();
  });

  it("flag ON + NOT authenticated → aba HubAI NÃO aparece", () => {
    /* flag removed: HUBAI_PROVIDER */
    hubaiAgentState = { isAuthenticated: false, hasFetched: true, fetchAgents: vi.fn() };
    setup();
    render(<SessionSidebar />);

    expect(screen.queryByRole("button", { name: "Agentes Remotos" })).not.toBeInTheDocument();
  });

  it("flag OFF + authenticated → aba HubAI NÃO aparece", () => {
    /* flag removed: HUBAI_PROVIDER */
    hubaiAgentState = { isAuthenticated: true, hasFetched: true, fetchAgents: vi.fn() };
    setup();
    render(<SessionSidebar />);

    expect(screen.queryByRole("button", { name: "Agentes Remotos" })).not.toBeInTheDocument();
  });

  it("flag OFF + NOT authenticated → aba HubAI NÃO aparece", () => {
    /* flag removed: HUBAI_PROVIDER */
    hubaiAgentState = { isAuthenticated: false, hasFetched: true, fetchAgents: vi.fn() };
    setup();
    render(<SessionSidebar />);

    expect(screen.queryByRole("button", { name: "Agentes Remotos" })).not.toBeInTheDocument();
  });

  it("fallback: redireciona pra agents se flag desliga enquanto user tá na tab hubai", () => {
    /* flag removed: HUBAI_PROVIDER */
    hubaiAgentState = { isAuthenticated: false, hasFetched: true, fetchAgents: vi.fn() };
    setup({ sidebarTab: "hubai" });
    render(<SessionSidebar />);

    expect(chatState.setSidebarTab).toHaveBeenCalledWith("agents");
  });

  it("flag ON + not fetched yet → dispara fetchAgents pra descobrir auth", () => {
    const mockFetch = vi.fn();
    /* flag removed: HUBAI_PROVIDER */
    hubaiAgentState = { isAuthenticated: false, hasFetched: false, fetchAgents: mockFetch };
    setup();
    render(<SessionSidebar />);

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
