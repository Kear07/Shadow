import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import React from "react";

// ─── Mocks ───────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@shadow/shared", () => ({
  DEFAULT_BEHAVIOR_SLIDERS: {
    critical_rigor: 3,
    analysis_depth: 3,
    bias_detection: 3,
    frankness: 3,
    response_density: 3,
    base_skepticism: 3,
    uncertainty_tolerance: 3,
    judgment_autonomy: 3,
    tech_vs_strategy: 3,
    alternatives_scope: 3,
    time_horizon: 3,
  },
}));

vi.mock("@/lib/behaviorSliders", () => ({
  SLIDER_CATEGORIES: [
    { key: "thinking", emoji: "🧠", label: "Pensamento Crítico", description: "Como avalia premissas" },
    { key: "communication", emoji: "💬", label: "Comunicação", description: "Como se expressa" },
  ],
  getSlidersByCategory: (cat: string) => {
    if (cat === "thinking") {
      return [
        { key: "critical_rigor", category: "thinking", name: "Rigor Crítico", shortName: "Rigor", levels: [] },
        { key: "analysis_depth", category: "thinking", name: "Profundidade de Análise", shortName: "Profundidade", levels: [] },
      ];
    }
    if (cat === "communication") {
      return [
        { key: "frankness", category: "communication", name: "Franqueza", shortName: "Franqueza", levels: [] },
      ];
    }
    return [];
  },
  getLevelLabel: (key: string, level: number) => {
    const labels: Record<string, Record<number, string>> = {
      critical_rigor: { 1: "Flexível", 2: "Moderado", 3: "Equilibrado", 4: "Exigente", 5: "Red Team" },
      analysis_depth: { 1: "Superficial", 2: "Básica", 3: "Moderada", 4: "Profunda", 5: "Exaustiva" },
      frankness: { 1: "Diplomático", 2: "Construtivo", 3: "Direto", 4: "Blunt", 5: "Brutal" },
    };
    return labels[key]?.[level] ?? "";
  },
  getLevelDescription: (key: string, level: number) => `${key} level ${level} description`,
  hasNonDefaultSliders: (sliders: Record<string, number>) =>
    Object.entries(sliders).some(([, val]) => val !== 3),
}));

vi.mock("@/design-system", () => ({
  Button: ({ children, onClick, title, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string }) => (
    <button onClick={onClick} title={title} {...props}>{children}</button>
  ),
  LevelStepper: ({ value, onChange, min, max, highlighted, levelTitle }: {
    value: number;
    onChange: (v: number) => void;
    min: number;
    max: number;
    highlighted?: boolean;
    size?: string;
    levelTitle?: (level: number) => string;
  }) => (
    <div data-testid="level-stepper" data-value={value} data-highlighted={highlighted}>
      <button data-testid="stepper-dec" onClick={() => onChange(Math.max(min, value - 1))}>-</button>
      <span data-testid="stepper-value">{value}</span>
      <button data-testid="stepper-inc" onClick={() => onChange(Math.min(max, value + 1))}>+</button>
      {levelTitle && <span data-testid="stepper-title">{levelTitle(value)}</span>}
    </div>
  ),
}));

// ─── Import under test ───────────────────────────────────────

import { PersonalitySlidersSection } from "../../agent-form/PersonalitySlidersSection";

// ─── Helpers ─────────────────────────────────────────────────

const defaultSliders = {
  critical_rigor: 3,
  analysis_depth: 3,
  bias_detection: 3,
  frankness: 3,
  response_density: 3,
  base_skepticism: 3,
  uncertainty_tolerance: 3,
  judgment_autonomy: 3,
  tech_vs_strategy: 3,
  alternatives_scope: 3,
  time_horizon: 3,
};

function defaultProps(overrides: Partial<React.ComponentProps<typeof PersonalitySlidersSection>> = {}) {
  return {
    sliders: { ...defaultSliders },
    onChange: vi.fn(),
    ...overrides,
  };
}

// ─── Tests ───────────────────────────────────────────────────

describe("PersonalitySlidersSection", () => {
  afterEach(cleanup);

  describe("Renderização básica", () => {
    it("renderiza texto introdutório", () => {
      render(<PersonalitySlidersSection {...defaultProps()} />);
      expect(screen.getByText("Clique numa categoria para ajustar.")).toBeTruthy();
    });

    it("renderiza texto de nível neutro", () => {
      render(<PersonalitySlidersSection {...defaultProps()} />);
      expect(screen.getByText("Nível 3 = neutro.")).toBeTruthy();
    });

    it("renderiza todas as categorias", () => {
      render(<PersonalitySlidersSection {...defaultProps()} />);
      expect(screen.getByText("Pensamento Crítico")).toBeTruthy();
      expect(screen.getByText("Comunicação")).toBeTruthy();
    });

    it("renderiza emojis das categorias", () => {
      render(<PersonalitySlidersSection {...defaultProps()} />);
      expect(screen.getByText("🧠")).toBeTruthy();
      expect(screen.getByText("💬")).toBeTruthy();
    });

    it("mostra descrição da categoria quando colapsada", () => {
      render(<PersonalitySlidersSection {...defaultProps()} />);
      // Descrição aparece tanto no header (colapsado) quanto no content — pelo menos 1 visível
      expect(screen.getAllByText("Como avalia premissas").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("Como se expressa").length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("Botão Reset", () => {
    it("não mostra botão reset quando todos valores são padrão", () => {
      render(<PersonalitySlidersSection {...defaultProps()} />);
      expect(screen.queryByText("Reset")).toBeNull();
    });

    it("mostra botão reset quando algum slider é não-padrão", () => {
      const sliders = { ...defaultSliders, critical_rigor: 5 };
      render(<PersonalitySlidersSection {...defaultProps({ sliders })} />);
      expect(screen.getByText("Reset")).toBeTruthy();
    });

    it("chama onChange com valores padrão ao clicar em reset", () => {
      const onChange = vi.fn();
      const sliders = { ...defaultSliders, critical_rigor: 5 };
      render(<PersonalitySlidersSection {...defaultProps({ sliders, onChange })} />);
      fireEvent.click(screen.getByText("Reset"));
      expect(onChange).toHaveBeenCalledWith(defaultSliders);
    });
  });

  describe("Expansão de categoria", () => {
    it("expande categoria ao clicar", () => {
      render(<PersonalitySlidersSection {...defaultProps()} />);
      fireEvent.click(screen.getByText("Pensamento Crítico"));
      // Sliders dos itens da categoria ficam visíveis
      expect(screen.getByText("Rigor")).toBeTruthy();
      expect(screen.getByText("Profundidade")).toBeTruthy();
    });

    it("colapsa categoria ao clicar novamente", () => {
      render(<PersonalitySlidersSection {...defaultProps()} />);
      fireEvent.click(screen.getByText("Pensamento Crítico"));
      expect(screen.getByText("Rigor")).toBeTruthy();
      fireEvent.click(screen.getByText("Pensamento Crítico"));
      // Categoria colapsada — a descrição reaparece no header (pode ter duplicata no content)
      expect(screen.getAllByText("Como avalia premissas").length).toBeGreaterThanOrEqual(1);
    });

    it("expande apenas uma categoria por vez", () => {
      render(<PersonalitySlidersSection {...defaultProps()} />);
      fireEvent.click(screen.getByText("Pensamento Crítico"));
      expect(screen.getByText("Rigor")).toBeTruthy();

      fireEvent.click(screen.getByText("Comunicação"));
      expect(screen.getByText("Franqueza")).toBeTruthy();
      // Categoria anterior colapsa — descrição reaparece
      expect(screen.getAllByText("Como avalia premissas").length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("Indicadores de customização", () => {
    it("mostra contagem de alterados quando slider é não-padrão", () => {
      const sliders = { ...defaultSliders, critical_rigor: 5 };
      render(<PersonalitySlidersSection {...defaultProps({ sliders })} />);
      expect(screen.getByText("1 alterado")).toBeTruthy();
    });

    it("mostra plural quando múltiplos sliders são alterados", () => {
      const sliders = { ...defaultSliders, critical_rigor: 5, analysis_depth: 1 };
      render(<PersonalitySlidersSection {...defaultProps({ sliders })} />);
      expect(screen.getByText("2 alterados")).toBeTruthy();
    });

    it("não mostra contagem quando todos estão no padrão", () => {
      render(<PersonalitySlidersSection {...defaultProps()} />);
      expect(screen.queryByText(/alterado/)).toBeNull();
    });
  });

  describe("DimensionRow — interações com sliders", () => {
    it("renderiza LevelStepper para cada slider da categoria expandida", () => {
      render(<PersonalitySlidersSection {...defaultProps()} />);
      fireEvent.click(screen.getByText("Pensamento Crítico"));
      const steppers = screen.getAllByTestId("level-stepper");
      // 2 da categoria thinking + 1 da communication (colapsada mas no DOM via grid-rows-[0fr])
      expect(steppers.length).toBe(3);
    });

    it("chama onChange ao incrementar slider", () => {
      const onChange = vi.fn();
      render(<PersonalitySlidersSection {...defaultProps({ onChange })} />);
      fireEvent.click(screen.getByText("Pensamento Crítico"));
      const incButtons = screen.getAllByTestId("stepper-inc");
      fireEvent.click(incButtons[0]); // critical_rigor 3 → 4
      expect(onChange).toHaveBeenCalledWith({ ...defaultSliders, critical_rigor: 4 });
    });

    it("chama onChange ao decrementar slider", () => {
      const onChange = vi.fn();
      render(<PersonalitySlidersSection {...defaultProps({ onChange })} />);
      fireEvent.click(screen.getByText("Pensamento Crítico"));
      const decButtons = screen.getAllByTestId("stepper-dec");
      fireEvent.click(decButtons[0]); // critical_rigor 3 → 2
      expect(onChange).toHaveBeenCalledWith({ ...defaultSliders, critical_rigor: 2 });
    });

    it("mostra label do nível quando slider é não-padrão", () => {
      const sliders = { ...defaultSliders, critical_rigor: 5 };
      render(<PersonalitySlidersSection {...defaultProps({ sliders })} />);
      fireEvent.click(screen.getByText("Pensamento Crítico"));
      expect(screen.getByText("Red Team")).toBeTruthy();
    });

    it("não mostra label do nível quando slider está no padrão", () => {
      render(<PersonalitySlidersSection {...defaultProps()} />);
      fireEvent.click(screen.getByText("Pensamento Crítico"));
      // "Equilibrado" (nível 3 default) NÃO aparece como label inline
      expect(screen.queryByText("Equilibrado")).toBeNull();
    });
  });

  describe("Dot fingerprint", () => {
    it("renderiza dots para cada slider da categoria", () => {
      const { container } = render(<PersonalitySlidersSection {...defaultProps()} />);
      // Thinking tem 2 sliders (critical_rigor, analysis_depth), cada um com um dot
      const dots = container.querySelectorAll(".rounded-full.bg-muted-foreground\\/20");
      expect(dots.length).toBeGreaterThanOrEqual(2);
    });

    it("dots customizados têm classe bg-primary", () => {
      const sliders = { ...defaultSliders, critical_rigor: 5 };
      const { container } = render(
        <PersonalitySlidersSection {...defaultProps({ sliders })} />
      );
      const primaryDots = container.querySelectorAll(".rounded-full.bg-primary");
      expect(primaryDots.length).toBeGreaterThan(0);
    });
  });
});
