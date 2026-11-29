/** @vitest-environment happy-dom */
/**
 * Testes de renderização do InputModeToggle — toggle entre build/plan mode.
 *
 * Cenários cobertos:
 * - Renderiza ícone Hammer no modo build
 * - Renderiza ícone ClipboardList no modo plan
 * - Cor warning (amber) no modo build
 * - Cor success (emerald) no modo plan
 * - Chama onToggle com modo oposto ao clicar
 * - Title descritivo por modo
 * - data-testid para automação
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

// ─── Mocks ──────────────────────────────────────────────────────────

vi.mock("@/lib/telemetry", () => ({
  trackMetric: vi.fn(),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Button: ({ children, ref: _ref, ...props }: Record<string, unknown>) => (
    <button {...props}>{children as React.ReactNode}</button>
  ),
}));


import { InputModeToggle } from "../InputModeToggle";
import { trackMetric } from "@/lib/telemetry";

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// ─── Renderização por modo ──────────────────────────────────────────

describe("InputModeToggle — renderização por modo", () => {
  it("deve renderizar ícone Hammer no modo build", () => {
    render(<InputModeToggle inputMode="build" onToggle={vi.fn()} />);
    expect(screen.getByTestId("icon-hammer")).toBeInTheDocument();
    expect(screen.queryByTestId("icon-clipboard-list")).not.toBeInTheDocument();
  });

  it("deve renderizar ícone ClipboardList no modo plan", () => {
    render(<InputModeToggle inputMode="plan" onToggle={vi.fn()} />);
    expect(screen.getByTestId("icon-clipboard-list")).toBeInTheDocument();
    expect(screen.queryByTestId("icon-hammer")).not.toBeInTheDocument();
  });

  it("deve ter data-testid chat-mode-toggle", () => {
    render(<InputModeToggle inputMode="build" onToggle={vi.fn()} />);
    expect(screen.getByTestId("chat-mode-toggle")).toBeInTheDocument();
  });
});

// ─── Cores por modo ─────────────────────────────────────────────────

describe("InputModeToggle — cores por modo", () => {
  it("deve usar text-warning e bg-warning/10 no modo build", () => {
    render(<InputModeToggle inputMode="build" onToggle={vi.fn()} />);
    const btn = screen.getByTestId("chat-mode-toggle");
    expect(btn.className).toContain("text-warning");
    expect(btn.className).toContain("bg-warning/10");
  });

  it("deve usar text-success e bg-success/10 no modo plan", () => {
    render(<InputModeToggle inputMode="plan" onToggle={vi.fn()} />);
    const btn = screen.getByTestId("chat-mode-toggle");
    expect(btn.className).toContain("text-success");
    expect(btn.className).toContain("bg-success/10");
  });
});

// ─── Toggle callback ────────────────────────────────────────────────

describe("InputModeToggle — toggle callback", () => {
  it("deve chamar onToggle com 'plan' quando em modo build", () => {
    const onToggle = vi.fn();
    render(<InputModeToggle inputMode="build" onToggle={onToggle} />);
    fireEvent.click(screen.getByTestId("chat-mode-toggle"));
    expect(onToggle).toHaveBeenCalledWith("plan");
  });

  it("deve chamar onToggle com 'build' quando em modo plan", () => {
    const onToggle = vi.fn();
    render(<InputModeToggle inputMode="plan" onToggle={onToggle} />);
    fireEvent.click(screen.getByTestId("chat-mode-toggle"));
    expect(onToggle).toHaveBeenCalledWith("build");
  });

  it("deve disparar trackMetric ao clicar", () => {
    render(<InputModeToggle inputMode="build" onToggle={vi.fn()} />);
    fireEvent.click(screen.getByTestId("chat-mode-toggle"));
    expect(trackMetric).toHaveBeenCalledWith(
      "chat.input_mode_toggled",
      "count",
      1,
      { new_mode: "plan", trigger: "button" },
    );
  });
});

// ─── Title descritivo ───────────────────────────────────────────────

describe("InputModeToggle — title descritivo", () => {
  it("deve ter title de modo build mencionando 'executa diretamente'", () => {
    render(<InputModeToggle inputMode="build" onToggle={vi.fn()} />);
    const btn = screen.getByTestId("chat-mode-toggle");
    expect(btn.getAttribute("title")).toContain("Modo Build");
    expect(btn.getAttribute("title")).toContain("executa diretamente");
  });

  it("deve ter title de modo plan mencionando 'somente leitura'", () => {
    render(<InputModeToggle inputMode="plan" onToggle={vi.fn()} />);
    const btn = screen.getByTestId("chat-mode-toggle");
    expect(btn.getAttribute("title")).toContain("Modo Plan");
    expect(btn.getAttribute("title")).toContain("somente leitura");
  });
});
