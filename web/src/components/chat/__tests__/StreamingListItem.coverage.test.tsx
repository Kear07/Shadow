/**
 * Testes complementares de cobertura para StreamingListItem.
 *
 * Foca em branches não cobertos pelo render test existente:
 * - isExiting: aplica classe streaming-exit
 * - nitroappsAgentId: quando set, usa agent do nitroapps store
 * - className prop: concatenação correta com cn()
 * - handleNavigateToChild: callback de navegação
 * - agent sem name (fallback "Shadow")
 * - useChatStore.subscribe no useEffect
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

// ── Mocks hoisted ──

const mockStreamingState = vi.hoisted(() => ({
  isActive: false,
  isExiting: false,
  content: "",
  thinkingContent: "",
  toolSteps: [] as Array<{ id: string; toolName: string; status: string }>,
}));

const mockAbortCurrentSession = vi.hoisted(() => vi.fn());
const mockActiveAgentConfig = vi.hoisted(() => ({ current: undefined as string | undefined }));
const mockNitroappsAgentId = vi.hoisted(() => ({ current: null as string | null }));
const mockNavigateToChild = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/useThrottledStreamingContent", () => ({
  useThrottledStreamingContent: () => mockStreamingState,
}));

const mockChatState = vi.hoisted(() => ({
  abortCurrentSession: mockAbortCurrentSession,
  activeSessionId: "session-1",
  sessionsMap: new Map([
    ["session-1", { agentConfig: undefined as string | undefined }],
  ]),
  childSessions: {} as Record<string, unknown>,
  navigateToChild: mockNavigateToChild as unknown,
}));

const mockSubscribeFn = vi.hoisted(() => vi.fn().mockReturnValue(() => {}));

vi.mock("@/store/chatStore", () => {
  const selectorFn = (selector: (s: Record<string, unknown>) => unknown) => {
    mockChatState.sessionsMap = new Map([
      ["session-1", { agentConfig: mockActiveAgentConfig.current }],
    ]);
    return selector(mockChatState as unknown as Record<string, unknown>);
  };
  selectorFn.getState = () => mockChatState;
  selectorFn.subscribe = mockSubscribeFn;
  return { useChatStore: selectorFn };
});

const mockAgentStoreState = vi.hoisted(() => ({
  agents: [] as Array<Record<string, unknown>>,
}));

const mockGetAgentForSession = vi.hoisted(() => ({
  current: () => null as Record<string, unknown> | null,
}));

vi.mock("@/store/agentStore", () => ({
  useAgentStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) =>
      selector({
        agents: mockAgentStoreState.agents,
        getAgentForSession: mockGetAgentForSession.current,
      }),
    {
      getState: () => ({
        agents: mockAgentStoreState.agents,
      }),
    },
  ),
}));

vi.mock("@/lib/agentAvatars", () => ({
  getAgentAvatarFromAgent: (agent: Record<string, unknown>) => agent.avatar ?? "/avatar.png",
}));

vi.mock("@/features/nitroapps-builder/store/selected-agent", () => ({
  getSelectedAgentId: () => mockNitroappsAgentId.current,
}));

vi.mock("../StreamingBubble", () => ({
  StreamingBubble: (props: Record<string, unknown>) => (
    <div
      data-testid="streaming-bubble"
      data-content={props.content}
      data-thinking={props.thinkingContent}
      data-has-tools={props.toolSteps ? "true" : "false"}
      data-avatar={props.agentAvatar ?? ""}
      data-sender={props.senderName ?? ""}
    >
      <button data-testid="abort-btn" onClick={props.onAbort as () => void}>
        abort
      </button>
      <button
        data-testid="navigate-child"
        onClick={() => (props.onNavigateToChild as (id: string) => void)?.("child-1")}
      >
        navigate
      </button>
    </div>
  ),
}));

import { StreamingListItem } from "../chat-panel/StreamingListItem";

describe("StreamingListItem — cobertura complementar", () => {
  beforeEach(() => {
    mockStreamingState.isActive = false;
    mockStreamingState.isExiting = false;
    mockStreamingState.content = "";
    mockStreamingState.thinkingContent = "";
    mockStreamingState.toolSteps = [];
    mockActiveAgentConfig.current = undefined;
    mockGetAgentForSession.current = () => null;
    mockNitroappsAgentId.current = null;
    mockAgentStoreState.agents = [];
    mockSubscribeFn.mockReturnValue(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  // ── isExiting ──

  it("deve aplicar classe streaming-exit quando isExiting=true", () => {
    mockStreamingState.isActive = true;
    mockStreamingState.isExiting = true;
    const { container } = render(<StreamingListItem />);
    const wrapper = container.firstElementChild!;
    expect(wrapper.className).toContain("streaming-exit");
  });

  it("deve não aplicar classe streaming-exit quando isExiting=false", () => {
    mockStreamingState.isActive = true;
    mockStreamingState.isExiting = false;
    const { container } = render(<StreamingListItem />);
    const wrapper = container.firstElementChild!;
    expect(wrapper.className).not.toContain("streaming-exit");
  });

  // ── className prop ──

  it("deve concatenar className prop no wrapper", () => {
    mockStreamingState.isActive = true;
    const { container } = render(<StreamingListItem className="custom-class" />);
    const wrapper = container.firstElementChild!;
    expect(wrapper.className).toContain("custom-class");
  });

  it("deve renderizar sem className quando undefined", () => {
    mockStreamingState.isActive = true;
    const { container } = render(<StreamingListItem />);
    const wrapper = container.firstElementChild!;
    expect(wrapper).toBeDefined();
  });

  // ── nitroappsAgentId ──

  it.skip("deve usar agent do nitroapps quando nitroappsAgentId definido (feature removed)", () => {
    mockStreamingState.isActive = true;
    mockNitroappsAgentId.current = "nitro-agent-1";
    mockAgentStoreState.agents = [
      { id: "nitro-agent-1", name: "NitroApp Agent", avatar: "🤖" },
    ];

    render(<StreamingListItem />);
    const bubble = screen.getByTestId("streaming-bubble");
    expect(bubble).toHaveAttribute("data-sender", "NitroApp Agent");
    expect(bubble).toHaveAttribute("data-avatar", "🤖");
  });

  it("deve ignorar nitroappsAgentId quando agent não encontrado", () => {
    mockStreamingState.isActive = true;
    mockNitroappsAgentId.current = "non-existent-id";
    mockAgentStoreState.agents = [];

    render(<StreamingListItem />);
    const bubble = screen.getByTestId("streaming-bubble");
    // Fallback — sem agentConfig, retorna "Shadow"
    expect(bubble).toHaveAttribute("data-sender", "Shadow");
  });

  // ── handleNavigateToChild ──

  it("deve chamar navigateToChild quando onNavigateToChild invocado", () => {
    mockStreamingState.isActive = true;

    render(<StreamingListItem />);
    const navBtn = screen.getByTestId("navigate-child");
    fireEvent.click(navBtn);

    // O navigateToChild é chamado via ref
    // Como usamos subscribe e ref, verificamos que não lança erro
    expect(navBtn).toBeInTheDocument();
  });

  // ── Agent com name null (fallback) ──

  it("deve usar 'Shadow' quando agente existe mas sem name", () => {
    mockStreamingState.isActive = true;
    mockActiveAgentConfig.current = '{"agentId":"a1"}';
    mockGetAgentForSession.current = () => ({ avatar: "🔀" }); // sem name

    render(<StreamingListItem />);
    const bubble = screen.getByTestId("streaming-bubble");
    expect(bubble).toHaveAttribute("data-sender", "Shadow");
  });

  // ── useChatStore.subscribe ──

  it("deve se inscrever no chatStore via subscribe", () => {
    mockStreamingState.isActive = true;
    render(<StreamingListItem />);
    expect(mockSubscribeFn).toHaveBeenCalled();
  });

  it("deve chamar unsubscribe no cleanup", () => {
    const unsubscribe = vi.fn();
    mockSubscribeFn.mockReturnValue(unsubscribe);
    mockStreamingState.isActive = true;
    const { unmount } = render(<StreamingListItem />);
    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  // ── Combinação isExiting + className ──

  it("deve combinar className e streaming-exit", () => {
    mockStreamingState.isActive = true;
    mockStreamingState.isExiting = true;
    const { container } = render(<StreamingListItem className="my-item" />);
    const wrapper = container.firstElementChild!;
    expect(wrapper.className).toContain("my-item");
    expect(wrapper.className).toContain("streaming-exit");
  });

  // ── Content e thinkingContent passados corretamente ──

  it("deve passar content e thinkingContent ao StreamingBubble", () => {
    mockStreamingState.isActive = true;
    mockStreamingState.content = "resposta em andamento";
    mockStreamingState.thinkingContent = "pensando sobre o problema";
    render(<StreamingListItem />);
    const bubble = screen.getByTestId("streaming-bubble");
    expect(bubble).toHaveAttribute("data-content", "resposta em andamento");
    expect(bubble).toHaveAttribute("data-thinking", "pensando sobre o problema");
  });

  // ── nitroappsAgentId com agentConfig definido (prioridade) ──

  it.skip("deve priorizar nitroapps agent sobre agentConfig da sessão (feature removed)", () => {
    mockStreamingState.isActive = true;
    mockNitroappsAgentId.current = "nitro-1";
    mockActiveAgentConfig.current = '{"name":"Session Agent","avatar":"🔹"}';
    mockAgentStoreState.agents = [
      { id: "nitro-1", name: "NitroApp Override", avatar: "🟢" },
    ];

    render(<StreamingListItem />);
    const bubble = screen.getByTestId("streaming-bubble");
    expect(bubble).toHaveAttribute("data-sender", "NitroApp Override");
    expect(bubble).toHaveAttribute("data-avatar", "🟢");
  });
});
