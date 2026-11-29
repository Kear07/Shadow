import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import React from "react";

// ─── Mocks ───────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/store/skillsStore", () => ({
  // Apenas exporta o tipo — uso runtime não necessário
}));

vi.mock("@/design-system", () => ({
  Button: ({ children, onClick, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string }) => (
    <button onClick={onClick} {...props}>{children}</button>
  ),
  HoverDetail: ({ children }: { children: React.ReactNode; detail?: React.ReactNode; delay?: number; width?: string; maxHeight?: string; scroll?: boolean }) => (
    <div data-testid="hover-detail">{children}</div>
  ),
  InfoHint: ({ children }: { children: React.ReactNode }) => <div data-testid="info-hint">{children}</div>,
  SearchInput: ({ value, onChange, onClear, placeholder, ...props }: {
    value: string;
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    onClear: () => void;
    placeholder?: string;
    compact?: boolean;
    ghost?: boolean;
  }) => (
    <div data-testid="search-input-wrapper">
      <input
        data-testid="search-input"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
      />
      <button data-testid="search-clear" onClick={onClear}>clear</button>
    </div>
  ),
  SelectionCard: ({ children, selected, onClick, ...props }: {
    children: React.ReactNode;
    selected: boolean;
    onClick: () => void;
    className?: string;
  }) => (
    <div data-testid="selection-card" role="button" tabIndex={0} data-selected={selected} onClick={onClick} onKeyDown={() => {}} {...props}>
      {children}
    </div>
  ),
  Spinner: ({ size, className }: { size?: number; className?: string }) => (
    <div data-testid="spinner" className={className} />
  ),
}));

// ─── Import under test ───────────────────────────────────────

import { SkillsPickerSection } from "../../agent-form/SkillsPickerSection";

// ─── Helpers ─────────────────────────────────────────────────

type Skill = import("@/store/skillsStore").Skill;
interface SkillInput {
  slug: string;
  name: string;
  description: string;
  source: string;
  enabled: boolean;
  hasScripts: boolean;
  content: string;
  path: string;
  githubSource?: string;
}

function makeSkill(slug: string, name: string, desc = "Uma skill de teste"): any {
  return {
    slug,
    name,
    description: desc,
    source: "agent",
    enabled: true,
    hasScripts: false,
    content: "",
    path: `/skills/${slug}`,
  };
}

function makeSkills(count: number): any[] {
  return Array.from({ length: count }, (_, i) => makeSkill(`skill-${i}`, `Skill ${i}`));
}

function defaultProps(overrides: Partial<React.ComponentProps<typeof SkillsPickerSection>> = {}) {
  return {
    skills: [] as Skill[],
    loading: false,
    selected: [] as string[],
    onChange: vi.fn(),
    ...overrides,
  } as React.ComponentProps<typeof SkillsPickerSection>;
}

// ─── Tests ───────────────────────────────────────────────────

describe("SkillsPickerSection", () => {
  afterEach(cleanup);

  describe("Estado de loading", () => {
    it("mostra spinner quando loading é true", () => {
      render(<SkillsPickerSection {...defaultProps({ loading: true })} />);
      expect(screen.getByTestId("spinner")).toBeTruthy();
    });

    it("mostra texto 'Carregando skills...' durante loading", () => {
      render(<SkillsPickerSection {...defaultProps({ loading: true })} />);
      expect(screen.getByText("Carregando skills...")).toBeTruthy();
    });
  });

  describe("Estado vazio (sem skills)", () => {
    it("mostra mensagem quando não há skills disponíveis", () => {
      render(<SkillsPickerSection {...defaultProps({ skills: [] })} />);
      expect(screen.getByText("Nenhuma skill disponível")).toBeTruthy();
    });

    it("mostra instrução para instalar skills", () => {
      render(<SkillsPickerSection {...defaultProps({ skills: [] })} />);
      expect(screen.getByText("Instale skills em Configurações → Skills")).toBeTruthy();
    });
  });

  describe("Hint informativo", () => {
    it("mostra hint quando nenhuma skill está selecionada", () => {
      render(<SkillsPickerSection {...defaultProps({ skills: makeSkills(3), selected: [] })} />);
      expect(screen.getByText("habilidades extras")).toBeTruthy();
    });

    it("esconde hint quando pelo menos uma skill está selecionada", () => {
      render(
        <SkillsPickerSection
          {...defaultProps({ skills: makeSkills(3), selected: ["skill-0"] })}
        />
      );
      expect(screen.queryByText("habilidades extras")).toBeNull();
    });
  });

  describe("Renderização de skills", () => {
    it("renderiza lista de skills", () => {
      render(<SkillsPickerSection {...defaultProps({ skills: makeSkills(3) })} />);
      expect(screen.getByText("Skill 0")).toBeTruthy();
      expect(screen.getByText("Skill 1")).toBeTruthy();
      expect(screen.getByText("Skill 2")).toBeTruthy();
    });

    it("renderiza SelectionCards para skills", () => {
      render(<SkillsPickerSection {...defaultProps({ skills: makeSkills(3) })} />);
      const cards = screen.getAllByTestId("selection-card");
      expect(cards.length).toBe(3);
    });

    it("marca card como selected quando skill está selecionada", () => {
      render(
        <SkillsPickerSection
          {...defaultProps({ skills: makeSkills(3), selected: ["skill-1"] })}
        />
      );
      const cards = screen.getAllByTestId("selection-card");
      const selectedCards = cards.filter((c) => c.getAttribute("data-selected") === "true");
      expect(selectedCards.length).toBe(1);
    });
  });

  describe("Toggle de seleção", () => {
    it("adiciona skill ao clicar em card não selecionado", () => {
      const onChange = vi.fn();
      render(
        <SkillsPickerSection
          {...defaultProps({ skills: makeSkills(3), selected: [], onChange })}
        />
      );
      fireEvent.click(screen.getByText("Skill 1"));
      expect(onChange).toHaveBeenCalledWith(["skill-1"]);
    });

    it("remove skill ao clicar em card já selecionado", () => {
      const onChange = vi.fn();
      render(
        <SkillsPickerSection
          {...defaultProps({ skills: makeSkills(3), selected: ["skill-0", "skill-1"], onChange })}
        />
      );
      fireEvent.click(screen.getByText("Skill 1"));
      expect(onChange).toHaveBeenCalledWith(["skill-0"]);
    });

    it("preserva seleções existentes ao adicionar nova", () => {
      const onChange = vi.fn();
      render(
        <SkillsPickerSection
          {...defaultProps({ skills: makeSkills(3), selected: ["skill-0"], onChange })}
        />
      );
      fireEvent.click(screen.getByText("Skill 2"));
      expect(onChange).toHaveBeenCalledWith(["skill-0", "skill-2"]);
    });
  });

  describe("Truncação — mostrar mais/menos", () => {
    it("mostra apenas INITIAL_VISIBLE (8) skills por padrão", () => {
      render(
        <SkillsPickerSection {...defaultProps({ skills: makeSkills(12) })} />
      );
      const cards = screen.getAllByTestId("selection-card");
      expect(cards.length).toBe(8);
    });

    it("mostra botão 'Mais X skills' quando há mais que 8", () => {
      render(
        <SkillsPickerSection {...defaultProps({ skills: makeSkills(12) })} />
      );
      expect(screen.getByText(/Mais 4 skills/)).toBeTruthy();
    });

    it("expande lista ao clicar em 'Mais X skills'", () => {
      render(
        <SkillsPickerSection {...defaultProps({ skills: makeSkills(12) })} />
      );
      fireEvent.click(screen.getByText(/Mais 4 skills/));
      const cards = screen.getAllByTestId("selection-card");
      expect(cards.length).toBe(12);
    });

    it("mostra 'Mostrar menos' após expandir", () => {
      render(
        <SkillsPickerSection {...defaultProps({ skills: makeSkills(12) })} />
      );
      fireEvent.click(screen.getByText(/Mais 4 skills/));
      expect(screen.getByText("Mostrar menos")).toBeTruthy();
    });

    it("colapsa lista ao clicar em 'Mostrar menos'", () => {
      render(
        <SkillsPickerSection {...defaultProps({ skills: makeSkills(12) })} />
      );
      fireEvent.click(screen.getByText(/Mais 4 skills/));
      fireEvent.click(screen.getByText("Mostrar menos"));
      const cards = screen.getAllByTestId("selection-card");
      expect(cards.length).toBe(8);
    });

    it("não mostra botões de truncação quando há menos de 9 skills", () => {
      render(<SkillsPickerSection {...defaultProps({ skills: makeSkills(7) })} />);
      expect(screen.queryByText(/Mais/)).toBeNull();
      expect(screen.queryByText("Mostrar menos")).toBeNull();
    });
  });

  describe("Busca", () => {
    it("mostra campo de busca quando há mais de 8 skills", () => {
      render(<SkillsPickerSection {...defaultProps({ skills: makeSkills(10) })} />);
      expect(screen.getByTestId("search-input")).toBeTruthy();
    });

    it("não mostra campo de busca quando há 8 ou menos skills", () => {
      render(<SkillsPickerSection {...defaultProps({ skills: makeSkills(5) })} />);
      expect(screen.queryByTestId("search-input")).toBeNull();
    });

    it("filtra skills por nome ao digitar", () => {
      const skills = [
        makeSkill("react", "React Testing"),
        makeSkill("vue", "Vue Testing"),
        makeSkill("angular", "Angular Testing"),
        ...makeSkills(7), // enough to show search
      ];
      render(<SkillsPickerSection {...defaultProps({ skills })} />);
      fireEvent.change(screen.getByTestId("search-input"), { target: { value: "React" } });
      expect(screen.getByText("React Testing")).toBeTruthy();
      expect(screen.queryByText("Vue Testing")).toBeNull();
      expect(screen.queryByText("Angular Testing")).toBeNull();
    });

    it("mostra mensagem quando nenhuma skill corresponde à busca", () => {
      render(<SkillsPickerSection {...defaultProps({ skills: makeSkills(10) })} />);
      fireEvent.change(screen.getByTestId("search-input"), { target: { value: "inexistente" } });
      expect(screen.getByText(/Nenhuma skill pra/)).toBeTruthy();
    });

    it("limpa busca ao clicar no botão clear", () => {
      render(<SkillsPickerSection {...defaultProps({ skills: makeSkills(10) })} />);
      fireEvent.change(screen.getByTestId("search-input"), { target: { value: "algo" } });
      fireEvent.click(screen.getByTestId("search-clear"));
      // Após limpar, todas as skills aparecem novamente (truncadas a 8)
      const cards = screen.getAllByTestId("selection-card");
      expect(cards.length).toBe(8);
    });
  });

  describe("HoverDetail para skills com descrição", () => {
    it("renderiza HoverDetail wrapper quando skill tem descrição", () => {
      render(
        <SkillsPickerSection
          {...defaultProps({ skills: [makeSkill("test", "Test Skill", "Descrição completa")] })}
        />
      );
      expect(screen.getByTestId("hover-detail")).toBeTruthy();
    });

    it("não renderiza HoverDetail quando skill não tem descrição", () => {
      const skills = [{ ...makeSkill("test", "Test Skill"), description: "" }];
      render(
        <SkillsPickerSection {...defaultProps({ skills: skills as any })} />
      );
      expect(screen.queryByTestId("hover-detail")).toBeNull();
    });
  });
});
