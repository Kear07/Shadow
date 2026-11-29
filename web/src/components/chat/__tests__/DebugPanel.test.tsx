import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { DebugEventKind, DebugEvent } from "@/store/debugStore";

// ─── Mocks ────────────────────────────────────────────────────────────────────

const mockDebugStore: Record<string, unknown> = {
  open: true,
  events: [] as DebugEvent[],
  filter: "all" as DebugEventKind | "all",
  autoScroll: true,
  expandedIds: new Set<number>(),
  setFilter: vi.fn(),
  setAutoScroll: vi.fn(),
  toggleExpanded: vi.fn(),
  clear: vi.fn(),
  toggle: vi.fn(),
};

vi.mock("@/store/debugStore", () => ({
  useDebugStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockDebugStore),
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Button: ({ children, onClick, className, title, ...rest }: Record<string, unknown>) => (
    <button onClick={onClick as () => void} className={className as string} title={title as string} {...rest}>
      {children as React.ReactNode}
    </button>
  ),
  IconButton: ({ children, onClick, className, title, ...rest }: Record<string, unknown>) => (
    <button onClick={onClick as () => void} className={className as string} title={title as string} {...rest}>
      {children as React.ReactNode}
    </button>
  ),
  Input: ({ value, onChange, placeholder, ...rest }: Record<string, unknown>) => (
    <input
      value={value as string}
      onChange={onChange as React.ChangeEventHandler<HTMLInputElement>}
      placeholder={placeholder as string}
      {...rest}
    />
  ),
}));

import DebugPanel from "../DebugPanel";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeEvent(overrides: Partial<DebugEvent> = {}): DebugEvent {
  return {
    id: 1,
    ts: Date.now(),
    kind: "info",
    type: "test.event",
    summary: "Test event summary",
    ...overrides,
  };
}

// ─── Testes ───────────────────────────────────────────────────────────────────

describe("DebugPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDebugStore.open = true;
    mockDebugStore.events = [];
    mockDebugStore.filter = "all";
    mockDebugStore.autoScroll = true;
    mockDebugStore.expandedIds = new Set();
  });

  // ── Renderização condicional ──

  it("não deve renderizar nada quando open é false", () => {
    mockDebugStore.open = false;

    const { container } = render(<DebugPanel />);

    expect(container.innerHTML).toBe("");
  });

  it("deve renderizar quando open é true", () => {
    render(<DebugPanel />);

    expect(screen.getByText("DEBUG", { exact: false })).toBeInTheDocument();
  });

  // ── Empty state ──

  it("deve exibir 'Waiting for events…' quando não há eventos", () => {
    mockDebugStore.events = [];

    render(<DebugPanel />);

    expect(screen.getByText("Waiting for events…")).toBeInTheDocument();
  });

  it("deve exibir 'No events match filter' quando filtro não tem resultados", () => {
    mockDebugStore.events = [makeEvent({ kind: "info" })];
    mockDebugStore.filter = "error";

    render(<DebugPanel />);

    expect(screen.getByText("No events match filter")).toBeInTheDocument();
  });

  // ── Event rendering ──

  it("deve renderizar eventos na lista", () => {
    mockDebugStore.events = [
      makeEvent({ id: 1, summary: "First event" }),
      makeEvent({ id: 2, summary: "Second event" }),
    ];

    render(<DebugPanel />);

    expect(screen.getByText("First event")).toBeInTheDocument();
    expect(screen.getByText("Second event")).toBeInTheDocument();
  });

  it("deve exibir contagem de eventos filtrados/total", () => {
    mockDebugStore.events = [
      makeEvent({ id: 1, kind: "info" }),
      makeEvent({ id: 2, kind: "error" }),
      makeEvent({ id: 3, kind: "info" }),
    ];
    mockDebugStore.filter = "all";

    render(<DebugPanel />);

    expect(screen.getByText("3/3 events")).toBeInTheDocument();
  });

  it("deve exibir contagem correta quando filtrado", () => {
    mockDebugStore.events = [
      makeEvent({ id: 1, kind: "info" }),
      makeEvent({ id: 2, kind: "error" }),
      makeEvent({ id: 3, kind: "info" }),
    ];
    mockDebugStore.filter = "error";

    render(<DebugPanel />);

    expect(screen.getByText("1/3 events")).toBeInTheDocument();
  });

  // ── Filter buttons ──

  it("deve renderizar botões de filtro para cada kind", () => {
    render(<DebugPanel />);

    expect(screen.getByText("All")).toBeInTheDocument();
    expect(screen.getByText("Error")).toBeInTheDocument();
    expect(screen.getByText("Tool")).toBeInTheDocument();
    expect(screen.getByText("Stream")).toBeInTheDocument();
    expect(screen.getByText("Lifecycle")).toBeInTheDocument();
    expect(screen.getByText("Info")).toBeInTheDocument();
    expect(screen.getByText("SSE")).toBeInTheDocument();
  });

  it("deve chamar setFilter ao clicar num botão de filtro", () => {
    render(<DebugPanel />);

    fireEvent.click(screen.getByText("Error"));

    expect(mockDebugStore.setFilter).toHaveBeenCalledWith("error");
  });

  // ── Error count badge ──

  it("deve exibir contagem de erros no botão Error quando há erros", () => {
    mockDebugStore.events = [
      makeEvent({ id: 1, kind: "error" }),
      makeEvent({ id: 2, kind: "error" }),
      makeEvent({ id: 3, kind: "info" }),
    ];

    render(<DebugPanel />);

    expect(screen.getByText("(2)")).toBeInTheDocument();
  });

  // ── Clear button ──

  it("deve chamar clear ao clicar no botão Clear", () => {
    render(<DebugPanel />);

    fireEvent.click(screen.getByText("Clear"));

    expect(mockDebugStore.clear).toHaveBeenCalled();
  });

  // ── Close button ──

  it("deve chamar toggle ao clicar no botão de fechar", () => {
    render(<DebugPanel />);

    fireEvent.click(screen.getByTitle("Close (⌘D)"));

    expect(mockDebugStore.toggle).toHaveBeenCalled();
  });

  // ── Auto-scroll toggle ──

  it("deve chamar setAutoScroll ao clicar no botão auto-scroll", () => {
    mockDebugStore.autoScroll = true;

    render(<DebugPanel />);

    fireEvent.click(screen.getByTitle("Auto-scroll"));

    expect(mockDebugStore.setAutoScroll).toHaveBeenCalledWith(false);
  });

  // ── Search filter ──

  it("deve filtrar eventos por busca textual", () => {
    mockDebugStore.events = [
      makeEvent({ id: 1, summary: "alpha event", type: "test" }),
      makeEvent({ id: 2, summary: "beta event", type: "test" }),
    ];

    render(<DebugPanel />);

    const searchInput = screen.getByPlaceholderText("Filter…");
    fireEvent.change(searchInput, { target: { value: "alpha" } });

    expect(screen.getByText("alpha event")).toBeInTheDocument();
    expect(screen.queryByText("beta event")).not.toBeInTheDocument();
  });

  it("deve filtrar por type do evento", () => {
    mockDebugStore.events = [
      makeEvent({ id: 1, summary: "event 1", type: "session.busy" }),
      makeEvent({ id: 2, summary: "event 2", type: "message.updated" }),
    ];

    render(<DebugPanel />);

    const searchInput = screen.getByPlaceholderText("Filter…");
    fireEvent.change(searchInput, { target: { value: "session" } });

    expect(screen.getByText("event 1")).toBeInTheDocument();
    expect(screen.queryByText("event 2")).not.toBeInTheDocument();
  });

  // ── Expanded payload ──

  it("deve chamar toggleExpanded ao clicar num evento com payload", () => {
    mockDebugStore.events = [
      makeEvent({ id: 1, summary: "Event with payload", payload: { data: "test" } }),
    ];

    render(<DebugPanel />);

    fireEvent.click(screen.getByText("Event with payload"));

    expect(mockDebugStore.toggleExpanded).toHaveBeenCalledWith(1);
  });

  it("deve exibir payload expandido quando evento está expandido", () => {
    mockDebugStore.events = [
      makeEvent({ id: 1, summary: "Expanded event", payload: { key: "value" } }),
    ];
    mockDebugStore.expandedIds = new Set([1]);

    render(<DebugPanel />);

    expect(screen.getByText(/\"key\": \"value\"/)).toBeInTheDocument();
  });

  it("deve exibir payload string diretamente", () => {
    mockDebugStore.events = [
      makeEvent({ id: 1, summary: "String payload event", payload: "raw text payload" }),
    ];
    mockDebugStore.expandedIds = new Set([1]);

    render(<DebugPanel />);

    expect(screen.getByText("raw text payload")).toBeInTheDocument();
  });

  it("não deve exibir indicador de expansão para evento sem payload", () => {
    mockDebugStore.events = [
      makeEvent({ id: 1, summary: "No payload event" }),
    ];

    render(<DebugPanel />);

    expect(screen.queryByText("▶")).not.toBeInTheDocument();
    expect(screen.queryByText("▼")).not.toBeInTheDocument();
  });

  it("deve exibir ▶ para evento com payload não expandido", () => {
    mockDebugStore.events = [
      makeEvent({ id: 1, summary: "Has payload", payload: { x: 1 } }),
    ];
    mockDebugStore.expandedIds = new Set();

    render(<DebugPanel />);

    expect(screen.getByText("▶")).toBeInTheDocument();
  });

  it("deve exibir ▼ para evento expandido", () => {
    mockDebugStore.events = [
      makeEvent({ id: 1, summary: "Has payload", payload: { x: 1 } }),
    ];
    mockDebugStore.expandedIds = new Set([1]);

    render(<DebugPanel />);

    expect(screen.getByText("▼")).toBeInTheDocument();
  });
});
