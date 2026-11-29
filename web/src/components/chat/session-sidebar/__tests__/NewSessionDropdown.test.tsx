import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

// ─── Mock state ─────────────────────────────────────────────────────
const mockState = vi.hoisted(() => ({
  viewingAgentId: null as string | null,
  createNewSession: vi.fn(),
  setSidebarTab: vi.fn(),
}));

vi.mock("@/store/chatStore", () => {
  const fn = (selector: (s: typeof mockState) => unknown) => selector(mockState);
  return {
    useChatStore: Object.assign(fn, {
      getState: () => mockState,
      setState: vi.fn(),
      subscribe: vi.fn(),
    }),
  };
});

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { NewSessionDropdown } from "../NewSessionDropdown";

describe("NewSessionDropdown", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => cleanup());

  it("renderiza o botão trigger com data-testid", () => {
    render(<NewSessionDropdown />);
    expect(screen.getByTestId("new-session-btn")).toBeInTheDocument();
  });

  it("abre o popover ao clicar no trigger", () => {
    render(<NewSessionDropdown />);
    fireEvent.click(screen.getByTestId("new-session-btn"));
    expect(screen.getByText("Novo agente")).toBeInTheDocument();
    expect(screen.getByText("Nova conversa")).toBeInTheDocument();
  });

  it("'Nova conversa' chama createNewSession e setSidebarTab('sessions')", () => {
    render(<NewSessionDropdown />);
    fireEvent.click(screen.getByTestId("new-session-btn"));
    fireEvent.click(screen.getByText("Nova conversa"));
    expect(mockState.createNewSession).toHaveBeenCalledTimes(1);
    expect(mockState.setSidebarTab).toHaveBeenCalledWith("sessions");
  });

  it("'Novo agente' chama setSidebarTab('agents')", () => {
    render(<NewSessionDropdown />);
    fireEvent.click(screen.getByTestId("new-session-btn"));
    fireEvent.click(screen.getByText("Novo agente"));
    expect(mockState.setSidebarTab).toHaveBeenCalledWith("agents");
  });

  it("renderiza ícones Plus, Sparkles e MessageSquare", () => {
    render(<NewSessionDropdown />);
    expect(screen.getByTestId("icon-plus")).toBeInTheDocument();
    // Sparkles and MessageSquare only visible after popover opens
    fireEvent.click(screen.getByTestId("new-session-btn"));
    expect(screen.getByTestId("icon-sparkles")).toBeInTheDocument();
    expect(screen.getByTestId("icon-message-square")).toBeInTheDocument();
  });
});
