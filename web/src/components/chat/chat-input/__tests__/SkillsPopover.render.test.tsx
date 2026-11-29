/**
 * Testes de render para SkillsPopover e SkillsEmptyState.
 *
 * Cobre: renderização de lista, seleção visual, callbacks, empty state,
 * ícones diferenciados por kind (skill/mcp), description só no selecionado.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { SkillsPopover, SkillsEmptyState } from "../SkillsPopover";
import type { SkillItem } from "../useSkillPopover";
import React from "react";

// Mock lucide-react com stubs
// ─── Fixtures ───────────────────────────────────────────────────

const makeSkill = (overrides: Partial<SkillItem> = {}): SkillItem => ({
  slug: "test-skill",
  name: "Test Skill",
  description: "Uma skill de teste",
  source: "agent",
  hasScripts: false,
  kind: "skill",
  ...overrides,
});

const skills: SkillItem[] = [
  makeSkill({ slug: "review", name: "Revisar PR", description: "Revisar e aprovar PR", source: "custom", kind: "quick-prompt" }),
  makeSkill({ slug: "debug", name: "Debugging", description: "Depurar código", hasScripts: true, kind: "skill" }),
  makeSkill({ slug: "docs", name: "Documentação", description: "Gerar docs", source: "project", kind: "skill" }),
  makeSkill({ slug: "github", name: "GitHub MCP", description: "https://api.github.com", source: "mcp", hasScripts: true, kind: "mcp" }),
];

// ─── SkillsPopover ──────────────────────────────────────────────

describe("SkillsPopover", () => {
  const defaultProps = {
    filteredSkills: skills,
    selectedIndex: 0,
    onHover: vi.fn(),
    onSelect: vi.fn(),
    containerRef: { current: null } as React.RefObject<HTMLDivElement | null>,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("deve renderizar a lista de quick prompts, skills e MCPs", () => {
    render(<SkillsPopover {...defaultProps} />);

    expect(screen.getByText("Revisar PR")).toBeInTheDocument();
    expect(screen.getByText("Debugging")).toBeInTheDocument();
    expect(screen.getByText("Documentação")).toBeInTheDocument();
    expect(screen.getByText("GitHub MCP")).toBeInTheDocument();
  });

  it("deve exibir descrição em todos os itens", () => {
    render(<SkillsPopover {...defaultProps} selectedIndex={0} />);

    // Cada description deve aparecer exatamente 1 vez
    const descs = ["Revisar e aprovar PR", "Depurar código", "Gerar docs", "https://api.github.com"];
    for (const d of descs) {
      expect(screen.getAllByText(d)).toHaveLength(1);
    }
  });

  it("deve exibir empty state quando filteredSkills está vazio", () => {
    render(<SkillsPopover {...defaultProps} filteredSkills={[]} />);
    expect(screen.getByText("Nenhum resultado encontrado")).toBeInTheDocument();
  });

  it("deve marcar o item selecionado com data-selected=true", () => {
    const { container } = render(<SkillsPopover {...defaultProps} selectedIndex={1} />);

    const skillButtons = container.querySelectorAll("[data-selected]");
    expect(skillButtons.length).toBe(4);
    expect(skillButtons[0]).toHaveAttribute("data-selected", "false");
    expect(skillButtons[1]).toHaveAttribute("data-selected", "true");
    expect(skillButtons[2]).toHaveAttribute("data-selected", "false");
    expect(skillButtons[3]).toHaveAttribute("data-selected", "false");
  });

  it("deve chamar onSelect ao clicar (mouseDown) em um item", () => {
    render(<SkillsPopover {...defaultProps} />);

    // Items usam role="option" dentro do listbox
    const options = screen.getAllByRole("option");
    fireEvent.mouseDown(options[1]);

    expect(defaultProps.onSelect).toHaveBeenCalledWith(skills[1]);
  });

  it("deve chamar onHover ao passar o mouse sobre um item", () => {
    render(<SkillsPopover {...defaultProps} />);

    const options = screen.getAllByRole("option");
    fireEvent.mouseEnter(options[2]);

    expect(defaultProps.onHover).toHaveBeenCalledWith(2);
  });

  it("deve usar ícone correto por kind: MessageSquare (quick-prompt), Zap (skill), Plug (mcp)", () => {
    render(<SkillsPopover {...defaultProps} />);

    // Cada kind deve ter pelo menos um ícone correspondente
    expect(screen.getAllByTestId("icon-message-square").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByTestId("icon-zap").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByTestId("icon-plug").length).toBeGreaterThanOrEqual(1);
  });

  it("deve exibir badge de tipo por kind", () => {
    render(<SkillsPopover {...defaultProps} />);

    expect(screen.getAllByText("Prompt").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Skill").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("MCP").length).toBeGreaterThanOrEqual(1);
  });

  it("deve exibir header com instruções de navegação", () => {
    render(<SkillsPopover {...defaultProps} />);

    const container = document.querySelector("[data-quick-prompts]")!;
    expect(container.textContent).toContain("Skills");
    expect(container.textContent).toContain("ferramentas");
    expect(container.textContent).toContain("navegar");
    expect(container.textContent).toContain("selecionar");
    expect(container.textContent).toContain("fechar");
  });
});

// ─── SkillsEmptyState ───────────────────────────────────────────

describe("SkillsEmptyState", () => {
  it("deve exibir mensagem com o query buscado", () => {
    render(<SkillsEmptyState searchQuery="xyz" />);

    expect(
      screen.getByText(/Nenhum resultado para/),
    ).toBeInTheDocument();
    expect(screen.getByText(/xyz/)).toBeInTheDocument();
  });

  it("deve renderizar com data-quick-prompts attribute", () => {
    const { container } = render(<SkillsEmptyState searchQuery="test" />);
    expect(container.querySelector("[data-quick-prompts]")).toBeInTheDocument();
  });

  it("deve renderizar ícone de busca no empty state", () => {
    render(<SkillsEmptyState searchQuery="test" />);
    expect(screen.getAllByTestId("icon-search").length).toBeGreaterThanOrEqual(1);
  });
});
