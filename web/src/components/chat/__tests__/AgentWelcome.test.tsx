import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

// ─── Mutable mock state ─────────────────────────────────────────────
const mockState = vi.hoisted(() => ({
  viewingAgentId: null as string | null,
  agents: [] as Array<{
    id: string;
    name: string;
    role?: string;
    emoji?: string;
    avatar?: string;
    behavior?: string;
    skillSlugs?: string[];
  }>,
}));

vi.mock("@/store/chatStore", () => {
  const fn = (selector: (s: typeof mockState) => unknown) => selector(mockState);
  return { useChatStore: Object.assign(fn, { getState: () => mockState, setState: vi.fn(), subscribe: vi.fn() }) };
});

vi.mock("@/store/agentStore", () => {
  const fn = (selector: (s: typeof mockState) => unknown) => selector(mockState);
  return { useAgentStore: Object.assign(fn, { getState: () => mockState, setState: vi.fn(), subscribe: vi.fn() }) };
});

vi.mock("@/lib/agentAvatars", () => ({
  getAgentAvatarFromAgent: (agent: { avatar?: string }) => agent.avatar || null,
}));

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Badge: ({ children, ...props }: { children: React.ReactNode; className?: string }) => (
    <span data-testid="badge" {...props}>{children}</span>
  ),
  StatusDot: (props: { color?: string; size?: string; pulse?: boolean }) => (
    <span data-testid="status-dot" data-color={props.color} />
  ),
}));

// ─── Import under test ──────────────────────────────────────────────
import { AgentWelcome } from "../AgentWelcome";

// ─── Helpers ────────────────────────────────────────────────────────
function makeAgent(overrides: Partial<(typeof mockState.agents)[0]> = {}) {
  return {
    id: "agent-1",
    name: "Nitro",
    role: "Developer",
    emoji: "🤖",
    behavior: "Eu sou um agente técnico.\nEspecializado em React.",
    skillSlugs: ["testing", "refactoring"],
    ...overrides,
  };
}

describe("AgentWelcome", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.viewingAgentId = null;
    mockState.agents = [];
  });
  afterEach(() => cleanup());

  it("retorna null quando não há agent (viewingAgentId null)", () => {
    mockState.viewingAgentId = null;
    mockState.agents = [makeAgent()];
    const { container } = render(<AgentWelcome />);
    expect(container.innerHTML).toBe("");
  });

  it("retorna null quando viewingAgentId não encontra agent", () => {
    mockState.viewingAgentId = "nonexistent";
    mockState.agents = [makeAgent()];
    const { container } = render(<AgentWelcome />);
    expect(container.innerHTML).toBe("");
  });

  it("renderiza nome e role do agent", () => {
    mockState.viewingAgentId = "agent-1";
    mockState.agents = [makeAgent()];
    render(<AgentWelcome />);
    expect(screen.getByText("Nitro")).toBeInTheDocument();
    expect(screen.getByText("Developer")).toBeInTheDocument();
  });

  it("renderiza emoji quando não há avatar", () => {
    mockState.viewingAgentId = "agent-1";
    mockState.agents = [makeAgent({ avatar: undefined })];
    render(<AgentWelcome />);
    expect(screen.getByText("🤖")).toBeInTheDocument();
  });

  it("renderiza avatar img quando avatarUrl existe", () => {
    mockState.viewingAgentId = "agent-1";
    mockState.agents = [makeAgent({ avatar: "https://cdn/pic.png" })];
    render(<AgentWelcome />);
    const img = screen.getByRole("img");
    expect(img.getAttribute("src")).toBe("https://cdn/pic.png");
    expect(img.getAttribute("alt")).toBe("Nitro");
  });

  it("renderiza behavior summary (primeira linha não-header > 10 chars)", () => {
    mockState.viewingAgentId = "agent-1";
    mockState.agents = [makeAgent({ behavior: "# Título\nEspecializado em arquitetura clean e testes." })];
    render(<AgentWelcome />);
    expect(screen.getByText("Especializado em arquitetura clean e testes.")).toBeInTheDocument();
  });

  it("trunca behavior summary quando > 200 chars", () => {
    const longBehavior = "A".repeat(250);
    mockState.viewingAgentId = "agent-1";
    mockState.agents = [makeAgent({ behavior: longBehavior })];
    render(<AgentWelcome />);
    expect(screen.getByText("A".repeat(200) + "…")).toBeInTheDocument();
  });

  it("usa primeira linha como fallback quando todas são headers ou curtas", () => {
    mockState.viewingAgentId = "agent-1";
    mockState.agents = [makeAgent({ behavior: "# Header\n## Sub" })];
    render(<AgentWelcome />);
    expect(screen.getByText("# Header")).toBeInTheDocument();
  });

  it("não renderiza behavior quando vazio", () => {
    mockState.viewingAgentId = "agent-1";
    mockState.agents = [makeAgent({ behavior: "" })];
    render(<AgentWelcome />);
    expect(screen.queryByText(/especializado/i)).not.toBeInTheDocument();
  });

  it("renderiza skill badges", () => {
    mockState.viewingAgentId = "agent-1";
    mockState.agents = [makeAgent({ skillSlugs: ["testing", "refactoring", "ui-ux"] })];
    render(<AgentWelcome />);
    expect(screen.getByText("testing")).toBeInTheDocument();
    expect(screen.getByText("refactoring")).toBeInTheDocument();
    expect(screen.getByText("ui-ux")).toBeInTheDocument();
  });

  it("limita skills a 6 e mostra +N", () => {
    const slugs = Array.from({ length: 8 }, (_, i) => `skill-${i}`);
    mockState.viewingAgentId = "agent-1";
    mockState.agents = [makeAgent({ skillSlugs: slugs })];
    render(<AgentWelcome />);
    expect(screen.getByText("+2")).toBeInTheDocument();
  });

  it("não renderiza skills section quando vazio", () => {
    mockState.viewingAgentId = "agent-1";
    mockState.agents = [makeAgent({ skillSlugs: [] })];
    render(<AgentWelcome />);
    expect(screen.queryByTestId("badge")).not.toBeInTheDocument();
  });

  it("não renderiza role quando não fornecido", () => {
    mockState.viewingAgentId = "agent-1";
    mockState.agents = [makeAgent({ role: undefined })];
    render(<AgentWelcome />);
    expect(screen.queryByText("Developer")).not.toBeInTheDocument();
  });

  it("renderiza CTA hint", () => {
    mockState.viewingAgentId = "agent-1";
    mockState.agents = [makeAgent()];
    render(<AgentWelcome />);
    expect(screen.getByText("Digite uma mensagem para iniciar uma conversa")).toBeInTheDocument();
  });

  it("renderiza StatusDot com pulse", () => {
    mockState.viewingAgentId = "agent-1";
    mockState.agents = [makeAgent()];
    render(<AgentWelcome />);
    expect(screen.getByTestId("status-dot")).toBeInTheDocument();
  });

  it("filtra skillSlugs falsy", () => {
    mockState.viewingAgentId = "agent-1";
    mockState.agents = [makeAgent({ skillSlugs: ["testing", "", undefined as unknown as string] })];
    render(<AgentWelcome />);
    const badges = screen.getAllByTestId("badge");
    expect(badges).toHaveLength(1);
    expect(badges[0].textContent).toBe("testing");
  });
});
