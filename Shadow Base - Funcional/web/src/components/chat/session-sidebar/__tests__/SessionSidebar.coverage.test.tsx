/**
 * Complemento de cobertura do SessionSidebar — branches não cobertos.
 *
 * Foco:
 * - Fallback connectors → agents quando flag desliga
 * - Fallback hubai → agents quando flag desliga
 * - Tab hubai header action (refresh)
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import React from 'react';

let chatState: Record<string, unknown> = {};
let plansState: Record<string, unknown> = {};
let flagOverrides: Record<string, boolean> = {};
let hubaiAgentState: Record<string, unknown> = {};
let sessionDataOverrides: Record<string, unknown> = {};

vi.mock('@/store/chatStore', () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel(chatState),
    { getState: () => chatState, setState: vi.fn(), subscribe: vi.fn() },
  );
  return { useChatStore: store };
});

vi.mock('@/store/plansStore', () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel(plansState),
    { getState: () => plansState, setState: vi.fn(), subscribe: vi.fn() },
  );
  return { usePlansStore: store };
});

vi.mock('@/lib/utils', () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(' ') }));
vi.mock('@/lib/settings-events', () => ({ openSettings: vi.fn() }));
vi.mock('../AgentHeaderActions', () => ({ AgentHeaderActions: () => <div data-testid="agent-header-actions" /> }));
vi.mock('../SessionItem', () => ({ SessionItem: () => <div /> }));
vi.mock('../ActionPopover', () => ({ ActionPopover: () => null }));
vi.mock('../PlansTabContent', () => ({ PlansTabContent: () => <div data-testid="plans-tab-content" /> }));
vi.mock('../AgentsTabContent', () => ({ AgentsTabContent: () => <div data-testid="agents-tab-content" /> }));
vi.mock('../AgentsTabContentV2', () => ({ AgentsTabContent: () => <div data-testid="agents-tab-content" /> }));
vi.mock('../NotificationsTabContent', () => ({ NotificationsTabContent: () => <div data-testid="notifications-tab-content" /> }));
vi.mock('../ConnectorsTabContent', () => ({ ConnectorsTabContent: () => <div data-testid="connectors-tab-content" /> }));
vi.mock('../HubAITabContent', () => ({ HubAITabContent: () => <div data-testid="hubai-tab-content" /> }));
vi.mock('../UserAvatarButton', () => ({ UserAvatarButton: () => <div /> }));

vi.mock('@/store/hubaiStore', () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel({ agents: [], isLoading: false, hasFetched: false, error: null, fetchAgents: vi.fn() }),
    { getState: () => ({ fetchAgents: vi.fn() }), setState: vi.fn(), subscribe: vi.fn() },
  );
  return { useHubAIStore: store };
});

vi.mock('@/store/hubaiAgentStore', () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel(hubaiAgentState),
    { getState: () => hubaiAgentState, setState: vi.fn(), subscribe: vi.fn() },
  );
  return { useHubAIAgentStore: store };
});

vi.mock('@/store/flagsStore', () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) =>
      sel({ isEnabled: (key: string) => flagOverrides[key] ?? true }),
    { getState: () => ({ isEnabled: (key: string) => flagOverrides[key] ?? true }), setState: vi.fn(), subscribe: vi.fn() },
  );
  return { useFlagsStore: store, subscribeToFlag: vi.fn(() => vi.fn()), subscribeToBoolFlag: vi.fn(() => vi.fn()) };
});

vi.mock('../useSidebarResize', () => ({
  useSidebarWidthResize: () => ({ sidebarWidth: 304, handleWidthMouseDown: vi.fn() }),
  useListHeightResize: () => ({ listHeightVh: 0.5, setListHeightVh: vi.fn(), handleHeightMouseDown: vi.fn() }),
}));
vi.mock('../usePopover', () => ({
  usePopover: () => ({ popoverSessionId: null, popoverPos: null, popoverRef: { current: null }, popoverTimer: { current: null }, popoverCloseTimer: { current: null }, startPopoverTimer: vi.fn(), cancelPopover: vi.fn(), cancelPopoverNow: vi.fn() }),
}));
vi.mock('../useSessionActions', () => ({
  useSessionActions: () => ({
    isLoading: false, editingSessionId: null, editingTitle: '', compactingSessionId: null, confirmDeleteId: null,
    handleReload: vi.fn(), requestDelete: vi.fn(), confirmDelete: vi.fn(), startRename: vi.fn(), confirmRename: vi.fn(),
    cancelRename: vi.fn(), setEditingTitle: vi.fn(), setEditingSessionId: vi.fn(), setCompactingSessionId: vi.fn(), compactSession: vi.fn(),
  }),
  useSidebarInit: vi.fn(),
}));
vi.mock('../useSessionData', () => ({
  useSessionData: () => ({
    storeAgents: [], regularSessions: [], agentSessionsByAgentId: {}, filteredAgents: [],
    sortedSessions: [], expandedParents: new Set(), childrenByParent: {},
    toggleExpanded: vi.fn(), isSessionOrChildActive: vi.fn(() => false),
    ...sessionDataOverrides,
  }),
}));
vi.mock('../constants', () => ({ ICON_STRIP_WIDTH: 48, CONTENT_PANEL_MIN_WIDTH: 200 }));

import { SessionSidebar } from '../SessionSidebar';
import { FLAGS } from '@/lib/flag-keys';

function setup(chatOverrides?: Record<string, unknown>) {
  chatState = {
    sessions: [], activeSessionId: null, sidebarOpen: true, sidebarTab: 'sessions',
    setSidebarTab: vi.fn(), toggleSidebar: vi.fn(), switchSession: vi.fn(),
    busySessionIds: [], unreadSessionIds: [], questionSessionIds: [], errorSessionIds: [],
    setCreatingAgent: vi.fn(), createNewSession: vi.fn(), childSessionsMap: {},
    ...chatOverrides,
  };
  plansState = {
    plans: [], activePlan: null, loading: false, newPlanId: null,
    fetchPlans: vi.fn(), openPlan: vi.fn(), closePlan: vi.fn(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionDataOverrides = {};
  flagOverrides = {};
  hubaiAgentState = { isAuthenticated: false, hasFetched: true, fetchAgents: vi.fn() };
  setup();
});

afterEach(() => cleanup());

describe('SessionSidebar coverage — connectors flag fallback', () => {
  it('deve redirecionar de connectors pra agents quando flag desliga', () => {
    flagOverrides[FLAGS.CONNECTORS.key] = false;
    setup({ sidebarTab: 'connectors' });
    render(<SessionSidebar />);
    expect(chatState.setSidebarTab).toHaveBeenCalledWith('agents');
  });
});

describe.skip('SessionSidebar coverage — hubai tab header action', () => {
  it('deve renderizar botão refresh na tab hubai', () => {
    /* flag removed: HUBAI_PROVIDER */
    hubaiAgentState = { isAuthenticated: true, hasFetched: true, fetchAgents: vi.fn() };
    setup({ sidebarTab: 'hubai' });
    render(<SessionSidebar />);

    expect(screen.getByTitle('Recarregar agentes remotos')).toBeInTheDocument();
  });
});

describe('SessionSidebar coverage — heartbeat header actions', () => {
  it('deve disparar heartbeat-refresh ao clicar Recarregar na tab notifications', () => {
    setup({ sidebarTab: 'notifications' });
    render(<SessionSidebar />);

    const dispatchSpy = vi.spyOn(globalThis, 'dispatchEvent');
    fireEvent.click(screen.getByTitle('Recarregar'));
    expect(dispatchSpy).toHaveBeenCalled();
    dispatchSpy.mockRestore();
  });

  it('deve disparar heartbeat-run ao clicar Executar agora', () => {
    setup({ sidebarTab: 'notifications' });
    render(<SessionSidebar />);

    const dispatchSpy = vi.spyOn(globalThis, 'dispatchEvent');
    fireEvent.click(screen.getByTitle('Executar agora'));
    expect(dispatchSpy).toHaveBeenCalled();
    dispatchSpy.mockRestore();
  });
});
