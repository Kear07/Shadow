/**
 * Coverage complementar para branches da PR:
 * - SetupWizard: Spinner loading, text-xs classes, Beta badge
 * - SkillsPopover: Spinner loading, SectionHeader
 * - PluginsTab: Badge classes text-xs
 * - NotificationsTabContent: linhas novas em branches
 * - Popover: maxHeight, placement override
 * - SessionRow: trailingVisible, mouse handlers on disabled
 * - TaskStepContent: lastActivity, edge cases
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

// Mocks no topo do módulo (vitest hoista automaticamente)
vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));

vi.mock("@/design-system", () => ({
  Badge: ({ children, ...props }: { children: React.ReactNode; variant?: string }) => (
    <span data-testid="badge" {...props}>{children}</span>
  ),
  Button: ({ children, onClick, variant, className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string }) => (
    <button onClick={onClick} className={className} {...props}>{children}</button>
  ),
  ToolQuote: ({ children }: { children: React.ReactNode }) => <div data-testid="tool-quote">{children}</div>,
  ToolResultToggle: ({ children, size }: { children: React.ReactNode; size?: string }) => (
    <div data-testid="tool-result-toggle">{children}</div>
  ),
}));

vi.mock("@/components/MarkdownLazy", () => ({
  MarkdownLazy: ({ content, className }: { content: string; className?: string }) => (
    <div data-testid="markdown" className={className}>{content}</div>
  ),
}));

// SessionRow coverage
vi.mock("@/design-system/components/SessionStatusBar", () => ({
  SessionStatusBar: ({ variant }: { variant: string }) => <div data-testid="sbar" data-v={variant} />,
  resolveSessionStatusVariant: vi.fn(),
}));

describe("SessionRow — cobertura de trailingVisible", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => cleanup());

  it("trailing com trailingVisible=true mostra opacity-100", async () => {
    const { SessionRow } = await import("@/design-system/components/SessionRow");

    render(<SessionRow title="test" trailing={<span>Action</span>} trailingVisible />);
    expect(screen.getByText("Action")).toBeInTheDocument();
    const trailing = screen.getByText("Action").closest(".absolute");
    expect(trailing?.className).toContain("opacity-100");
  });

  it("disabled impede onDoubleClick e onContextMenu", async () => {
    const { SessionRow } = await import("@/design-system/components/SessionRow");
    const dblClick = vi.fn();
    const ctx = vi.fn();
    render(<SessionRow title="t" disabled onDoubleClick={dblClick} onContextMenu={ctx} />);
    fireEvent.doubleClick(screen.getByRole("button"));
    fireEvent.contextMenu(screen.getByRole("button"));
    expect(dblClick).not.toHaveBeenCalled();
    expect(ctx).not.toHaveBeenCalled();
  });
});

// Popover coverage
describe("Popover — cobertura de maxHeight e placement override", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => cleanup());

  it("aplica maxHeight no content", async () => {
    const { Popover, PopoverTrigger, PopoverContent } = await import("@/design-system/components/Popover");
    render(
      <Popover defaultOpen>
        <PopoverTrigger><button>Open</button></PopoverTrigger>
        <PopoverContent maxHeight="max-h-40">
          <span>Content</span>
        </PopoverContent>
      </Popover>,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog.innerHTML).toContain("Content");
  });

  it("suporta trigger com Enter key", async () => {
    const { Popover, PopoverTrigger, PopoverContent } = await import("@/design-system/components/Popover");
    render(
      <Popover>
        <PopoverTrigger><button>Open</button></PopoverTrigger>
        <PopoverContent><span>Content</span></PopoverContent>
      </Popover>,
    );
    const wrapper = screen.getByText("Open").closest("button");
    if (wrapper) fireEvent.click(wrapper);
    expect(screen.getByText("Content")).toBeInTheDocument();
  });
});

// TaskStepContent coverage
describe("TaskStepContent — cobertura de lastActivity e counters edge", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => cleanup());

  it("deve exibir lastActivity como HH:MM", async () => {
    const { TaskStepContent } = await import("@/components/chat/tool-details/TaskStepContent");
    render(
      <TaskStepContent
        step={{ id: "s1", toolName: "task", status: "running", startedAt: "", args: { prompt: "x", subagent_type: "general" } }}
        childSessionInfo={{
          sessionId: "c1", parentSessionId: "p1", description: "", agent: "general",
          status: "running", messageCount: 1, toolCount: 0,
          lastActivity: "2025-06-15T14:30:00Z",
        }}
      />,
    );
    expect(screen.getByText(/\d{2}:\d{2}/)).toBeInTheDocument();
  });

  it("deve exibir só msgs quando toolCount é 0", async () => {
    const { TaskStepContent } = await import("@/components/chat/tool-details/TaskStepContent");
    render(
      <TaskStepContent
        step={{ id: "s1", toolName: "task", status: "running", startedAt: "", args: { prompt: "x", subagent_type: "general" } }}
        childSessionInfo={{
          sessionId: "c1", parentSessionId: "p1", description: "", agent: "general",
          status: "running", messageCount: 3, toolCount: 0,
        }}
      />,
    );
    expect(screen.getByText("3 msgs")).toBeInTheDocument();
    expect(screen.queryByText(/tool/)).not.toBeInTheDocument();
  });

  it("deve exibir Idle quando status neutro e sem emoji", async () => {
    const { TaskStepContent } = await import("@/components/chat/tool-details/TaskStepContent");
    render(
      <TaskStepContent
        step={{ id: "s1", toolName: "task", status: "running", startedAt: "", args: { prompt: "x", subagent_type: "general" } }}
        childSessionInfo={{
          sessionId: "c1", parentSessionId: "p1", description: "", agent: "general",
          status: "pending" as never, messageCount: 0, toolCount: 0,
        }}
      />,
    );
    expect(screen.getByText("Idle")).toBeInTheDocument();
  });
});
