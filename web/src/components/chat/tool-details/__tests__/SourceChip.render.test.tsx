/** @vitest-environment happy-dom */
/**
 * Testes de renderização do SourceChip — chip de origem de ferramenta.
 *
 * Cenários cobertos:
 * - Retorna null quando source é null
 * - Renderiza label quando showBadge !== false
 * - Esconde label quando showBadge = false (apenas ícone)
 * - Retorna null quando hideIcon=true + showBadge=false
 * - Cores por variante (zinc, blue, purple, amber, emerald)
 * - Ícone por categoria
 * - Title com label completo
 * - className customizado
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import type { ToolSource } from "../../utils";

// ─── Mocks ──────────────────────────────────────────────────────────

import { SourceChip } from "../SourceChip";

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// ─── Renderização condicional ───────────────────────────────────────

describe("SourceChip — renderização condicional", () => {
  it("deve retornar null quando source é null", () => {
    const { container } = render(<SourceChip source={null} />);
    expect(container.innerHTML).toBe("");
  });

  it("deve retornar null quando hideIcon=true e showBadge=false", () => {
    const source: ToolSource = {
      label: "Terminal",
      variant: "zinc",
      category: "terminal",
      showBadge: false,
    };
    const { container } = render(<SourceChip source={source} hideIcon />);
    expect(container.innerHTML).toBe("");
  });

  it("deve renderizar apenas ícone quando showBadge=false", () => {
    const source: ToolSource = {
      label: "Terminal",
      variant: "zinc",
      category: "terminal",
      showBadge: false,
    };
    render(<SourceChip source={source} />);
    expect(screen.getByTestId("icon-terminal")).toBeInTheDocument();
    expect(screen.queryByText("Terminal")).not.toBeInTheDocument();
  });

  it("deve renderizar ícone + label quando showBadge=true (default)", () => {
    const source: ToolSource = {
      label: "MCP: orchestrator",
      variant: "purple",
      category: "mcp",
    };
    render(<SourceChip source={source} />);
    expect(screen.getByTestId("icon-plug")).toBeInTheDocument();
    expect(screen.getByText("MCP: orchestrator")).toBeInTheDocument();
  });

  it("deve renderizar apenas label quando hideIcon=true e showBadge=true", () => {
    const source: ToolSource = {
      label: "Skill",
      variant: "amber",
      category: "skill",
    };
    render(<SourceChip source={source} hideIcon />);
    expect(screen.queryByTestId("icon-zap")).not.toBeInTheDocument();
    expect(screen.getByText("Skill")).toBeInTheDocument();
  });
});

// ─── Cores por variante ─────────────────────────────────────────────

describe("SourceChip — cores por variante", () => {
  const variants: Array<{ variant: ToolSource["variant"]; expected: string }> = [
    { variant: "zinc", expected: "bg-muted/50" },
    { variant: "zinc", expected: "bg-muted" },
    { variant: "blue", expected: "bg-info/10" },
    { variant: "purple", expected: "bg-purple/10" },
    { variant: "amber", expected: "bg-warning/10" },
    { variant: "emerald", expected: "bg-success/10" },
  ];

  for (const { variant, expected } of variants) {
    it(`deve aplicar '${expected}' para variante '${variant}'`, () => {
      const source: ToolSource = { label: "Test", variant, category: "mcp" };
      const { container } = render(<SourceChip source={source} />);
      const chip = container.firstElementChild;
      expect(chip?.className).toContain(expected);
    });
  }
});

// ─── Ícones por categoria ───────────────────────────────────────────

describe("SourceChip — ícones por categoria", () => {
  const categories: Array<{ category: NonNullable<ToolSource["category"]>; testId: string }> = [
    { category: "terminal", testId: "icon-terminal" },
    { category: "skill", testId: "icon-zap" },
    { category: "browser", testId: "icon-globe" },
    { category: "mcp", testId: "icon-plug" },
    { category: "memory", testId: "icon-brain" },
    { category: "subagent", testId: "icon-bot" },
    { category: "question", testId: "icon-help-circle" },
  ];

  for (const { category, testId } of categories) {
    it(`deve renderizar ícone '${testId}' para categoria '${category}'`, () => {
      const source: ToolSource = { label: "X", variant: "zinc", category };
      render(<SourceChip source={source} />);
      expect(screen.getByTestId(testId)).toBeInTheDocument();
    });
  }
});

// ─── Title ──────────────────────────────────────────────────────────

describe("SourceChip — title", () => {
  it("deve ter title com o label completo", () => {
    const source: ToolSource = {
      label: "MCP: custom-server",
      variant: "purple",
      category: "mcp",
    };
    render(<SourceChip source={source} />);
    expect(screen.getByTitle("MCP: custom-server")).toBeInTheDocument();
  });
});

// ─── className customizado ──────────────────────────────────────────

describe("SourceChip — className", () => {
  it("deve aplicar className customizado", () => {
    const source: ToolSource = { label: "Test", variant: "zinc", category: "terminal" };
    const { container } = render(<SourceChip source={source} className="custom-extra" />);
    const chip = container.firstElementChild;
    expect(chip?.className).toContain("custom-extra");
  });
});
