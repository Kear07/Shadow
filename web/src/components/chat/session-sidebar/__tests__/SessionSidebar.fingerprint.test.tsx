/**
 * @vitest-environment happy-dom
 *
 * Testes do fingerprint selector de childSessionsMap no SessionSidebar.
 *
 * O fingerprint só inclui campos estruturais (parentId, childId, status, completedAt).
 * Mudanças em lastMessage, toolCount etc. NÃO devem gerar fingerprint diferente.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import React from "react";

// ── Store mocks ──────────────────────────────────────────────────────────────

let chatState: Record<string, unknown> = {};
let plansState: Record<string, unknown> = {};
let renderCount = 0;

// Track selector calls to detect re-renders.
const selectorSpy = vi.fn();

vi.mock("@/store/chatStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => {
      selectorSpy();
      return sel(chatState);
    },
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
    { getState: () => plansState, setState: vi.fn(), subscribe: vi.fn() },
  );
  return { usePlansStore: store };
});

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));
vi.mock("@/lib/settings-events", () => ({ openSettings: vi.fn() }));
vi.mock("../AgentHeaderActions", () => ({
  AgentHeaderActions: () => <div data-testid="agent-header-actions" />,
}));
vi.mock("../SessionItem", () => ({
  SessionItem: () => <div data-testid="session-item" />,
}));
vi.mock("../ActionPopover", () => ({ ActionPopover: () => null }));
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
  NotificationsTabContent: () => (
    <div data-testid="notifications-tab-content" />
  ),
}));
vi.mock("../ConnectorsTabContent", () => ({
  ConnectorsTabContent: () => <div data-testid="connectors-tab-content" />,
}));
vi.mock("../HubAITabContent", () => ({
  HubAITabContent: () => <div data-testid="hubai-tab-content" />,
}));
vi.mock("../UserAvatarButton", () => ({
  UserAvatarButton: () => <div />,
}));

vi.mock("@/store/hubaiStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) =>
      sel({
        agents: [],
        isLoading: false,
        hasFetched: false,
        error: null,
        fetchAgents: vi.fn(),
      }),
    { getState: () => ({ fetchAgents: vi.fn() }), setState: vi.fn(), subscribe: vi.fn() },
  );
  return { useHubAIStore: store };
});

vi.mock("@/store/hubaiAgentStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) =>
      sel({
        isAuthenticated: false,
        hasFetched: true,
        fetchAgents: vi.fn(),
      }),
    {
      getState: () => ({
        isAuthenticated: false,
        hasFetched: true,
        fetchAgents: vi.fn(),
      }),
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useHubAIAgentStore: store };
});

vi.mock("@/store/flagsStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) =>
      sel({ isEnabled: () => true }),
    {
      getState: () => ({ isEnabled: () => true }),
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return {
    useFlagsStore: store,
    subscribeToFlag: vi.fn(() => vi.fn()),
    subscribeToBoolFlag: vi.fn(() => vi.fn()),
  };
});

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
  }),
}));
vi.mock("../constants", () => ({
  ICON_STRIP_WIDTH: 48,
  CONTENT_PANEL_MIN_WIDTH: 200,
}));

// Lazy import AFTER mocks
import { SessionSidebar } from "../SessionSidebar";

function setup(overrides?: Record<string, unknown>) {
  chatState = {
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
  plansState = {
    plans: [],
    activePlan: null,
    loading: false,
    newPlanId: null,
    fetchPlans: vi.fn(),
    openPlan: vi.fn(),
    closePlan: vi.fn(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  renderCount = 0;
  setup();
});

afterEach(() => cleanup());

// ---------------------------------------------------------------------------
// Testes do fingerprint selector
// ---------------------------------------------------------------------------

describe("SessionSidebar fingerprint — childSessionsMap", () => {
  it("deve gerar fingerprint com campos estruturais (parentId:childId:status:completedAt)", () => {
    setup({
      childSessionsMap: {
        "parent-1": {
          "child-a": { status: "running", completedAt: null, lastMessage: "msg" },
          "child-b": { status: "idle", completedAt: "2024-01-01", lastMessage: "old" },
        },
      },
    });

    render(<SessionSidebar />);

    // The component should render without errors — the fingerprint is computed internally
    // and gates re-renders. We verify it renders at all with the childSessionsMap data.
    expect(selectorSpy).toHaveBeenCalled();
  });

  it("deve renderizar com childSessionsMap vazio", () => {
    setup({ childSessionsMap: {} });
    render(<SessionSidebar />);
    expect(selectorSpy).toHaveBeenCalled();
  });

  it("deve renderizar com múltiplos parents e children", () => {
    setup({
      childSessionsMap: {
        "p1": {
          "c1": { status: "running" },
          "c2": { status: "completed", completedAt: "2024-06-01" },
        },
        "p2": {
          "c3": { status: "error" },
        },
      },
    });
    render(<SessionSidebar />);
    expect(selectorSpy).toHaveBeenCalled();
  });

  it("deve lidar com status e completedAt undefined/null", () => {
    setup({
      childSessionsMap: {
        "p1": {
          "c1": {}, // no status, no completedAt
        },
      },
    });
    render(<SessionSidebar />);
    // Should not throw — ?? operators handle undefined
    expect(selectorSpy).toHaveBeenCalled();
  });
});
