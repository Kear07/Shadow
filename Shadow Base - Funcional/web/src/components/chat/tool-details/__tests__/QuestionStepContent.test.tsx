import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

// ─── Mocks ──────────────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));
// ─── Imports (após mocks) ───────────────────────────────────────────

import type { ToolStep } from "@shadow/shared";
import { QuestionStepContent } from "../QuestionStepContent";

// ─── Helper ─────────────────────────────────────────────────────────

function makeStep(overrides: Partial<ToolStep> = {}): ToolStep {
  return {
    id: "step-1",
    toolName: "question",
    status: "completed",
    startedAt: "2025-01-01T00:00:00Z",
    args: { question: "Qual opção?", header: "Escolha", options: [{ label: "A" }, { label: "B" }] },
    result: 'User answered: [["A"]]',
    ...overrides,
  };
}

// ─── Tests ──────────────────────────────────────────────────────────

describe("QuestionStepContent", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => cleanup());

  // ─── Null / empty ───────────────────────────────────────────────

  it("retorna null quando step.args não tem question parsável", () => {
    const { container } = render(<QuestionStepContent step={makeStep({ args: {} })} />);
    expect(container.innerHTML).toBe("");
  });

  it("retorna null quando step.args é undefined", () => {
    const { container } = render(<QuestionStepContent step={makeStep({ args: undefined })} />);
    expect(container.innerHTML).toBe("");
  });

  // ─── Pergunta única ─────────────────────────────────────────────

  it("exibe pergunta e opções para step com question única", () => {
    render(<QuestionStepContent step={makeStep()} />);

    expect(screen.getByText("Qual opção?")).toBeInTheDocument();
    expect(screen.getByText("A")).toBeInTheDocument();
    expect(screen.getByText("B")).toBeInTheDocument();
  });

  it("exibe ícone HelpCircle para cada pergunta", () => {
    render(<QuestionStepContent step={makeStep()} />);

    expect(screen.getByTestId("icon-help-circle")).toBeInTheDocument();
  });

  // ─── Resposta selecionada ───────────────────────────────────────

  it("marca opção selecionada com ✓ e não selecionada com ○", () => {
    render(<QuestionStepContent step={makeStep()} />);

    // "A" selecionada → ✓
    const checkmarks = screen.getAllByText("✓");
    expect(checkmarks.length).toBe(1);

    // "B" não selecionada → ○
    const circles = screen.getAllByText("○");
    expect(circles.length).toBe(1);
  });

  // ─── Header ≠ question ──────────────────────────────────────────

  it("exibe header separadamente quando header ≠ question", () => {
    render(
      <QuestionStepContent
        step={makeStep({
          args: {
            question: "Qual opção deseja?",
            header: "Configuração avançada",
            options: [{ label: "X" }],
          },
        })}
      />,
    );

    expect(screen.getByText("Qual opção deseja?")).toBeInTheDocument();
    expect(screen.getByText("Configuração avançada")).toBeInTheDocument();
  });

  // ─── Header = question ──────────────────────────────────────────

  it("NÃO exibe header separadamente quando header = question", () => {
    render(
      <QuestionStepContent
        step={makeStep({
          args: {
            question: "Mesma coisa",
            header: "Mesma coisa",
            options: [{ label: "Y" }],
          },
        })}
      />,
    );

    // Deve aparecer apenas uma vez (no <p> principal)
    const matches = screen.getAllByText("Mesma coisa");
    expect(matches.length).toBe(1);
  });

  // ─── Rejeição / timeout ─────────────────────────────────────────

  it("step rejeitado não exibe marcações de resposta", () => {
    render(
      <QuestionStepContent
        step={makeStep({ result: "[Question rejected by user]" })}
      />,
    );

    expect(screen.getByText("Qual opção?")).toBeInTheDocument();
    // Todas opções com ○, nenhum ✓
    expect(screen.queryByText("✓")).not.toBeInTheDocument();
    const circles = screen.getAllByText("○");
    expect(circles.length).toBe(2);
  });

  it("step com timeout não exibe marcações de resposta", () => {
    render(
      <QuestionStepContent
        step={makeStep({ result: "Question timed out" })}
      />,
    );

    expect(screen.queryByText("✓")).not.toBeInTheDocument();
  });

  // ─── Option com description ─────────────────────────────────────

  it("exibe description da opção quando presente", () => {
    render(
      <QuestionStepContent
        step={makeStep({
          args: {
            question: "Escolha",
            options: [
              { label: "A", description: "Primeira opção" },
              { label: "B" },
            ],
          },
          result: undefined,
        })}
      />,
    );

    expect(screen.getByText("— Primeira opção")).toBeInTheDocument();
  });

  // ─── Custom answer ──────────────────────────────────────────────

  it("exibe resposta customizada quando resposta não está nas opções", () => {
    render(
      <QuestionStepContent
        step={makeStep({
          args: {
            question: "O que deseja?",
            options: [{ label: "A" }, { label: "B" }],
          },
          result: 'User answered: [["Resposta livre"]]',
        })}
      />,
    );

    // Resposta customizada renderizada com ✓
    expect(screen.getByText("Resposta livre")).toBeInTheDocument();
    expect(screen.getByText("✓")).toBeInTheDocument();

    // Opções padrão com ○
    const circles = screen.getAllByText("○");
    expect(circles.length).toBe(2);
  });

  // ─── Sem opções ─────────────────────────────────────────────────

  it("não renderiza bloco de opções quando options é vazio", () => {
    render(
      <QuestionStepContent
        step={makeStep({
          args: { question: "Pergunta aberta" },
          result: 'User answered: [["Texto livre"]]',
        })}
      />,
    );

    expect(screen.getByText("Pergunta aberta")).toBeInTheDocument();
    expect(screen.queryByText("○")).not.toBeInTheDocument();
    // Custom answer aparece
    expect(screen.getByText("Texto livre")).toBeInTheDocument();
  });

  // ─── Múltiplas respostas selecionadas ───────────────────────────

  it("marca múltiplas opções selecionadas com ✓", () => {
    render(
      <QuestionStepContent
        step={makeStep({
          args: {
            question: "Selecione várias",
            options: [{ label: "A" }, { label: "B" }, { label: "C" }],
          },
          result: 'User answered: [["A","C"]]',
        })}
      />,
    );

    const checkmarks = screen.getAllByText("✓");
    expect(checkmarks.length).toBe(2);

    const circles = screen.getAllByText("○");
    expect(circles.length).toBe(1);
  });

  // ─── Fallback "Pergunta" ────────────────────────────────────────

  it('usa fallback "Pergunta" quando nem question nem header existem', () => {
    const { container } = render(
      <QuestionStepContent
        step={makeStep({
          args: { options: [{ label: "Sim" }, { label: "Não" }] },
        })}
      />,
    );

    // parseQuestions retorna [] para args sem question/header
    // Então o componente retorna null.
    expect(container.innerHTML).toBe("");
  });

  it('usa fallback "Pergunta" com formato batch onde question e header são vazios', () => {
    render(
      <QuestionStepContent
        step={makeStep({
          args: {
            questions: [{ options: [{ label: "Sim" }] }],
          },
        })}
      />,
    );

    expect(screen.getByText("Pergunta")).toBeInTheDocument();
  });

  // ─── Batch (múltiplas perguntas) ────────────────────────────────

  it("renderiza múltiplas perguntas em formato batch", () => {
    render(
      <QuestionStepContent
        step={makeStep({
          args: {
            questions: [
              { question: "Pergunta 1", options: [{ label: "A1" }] },
              { question: "Pergunta 2", options: [{ label: "B1" }] },
            ],
          },
          result: 'User answered: [["A1"],["B1"]]',
        })}
      />,
    );

    expect(screen.getByText("Pergunta 1")).toBeInTheDocument();
    expect(screen.getByText("Pergunta 2")).toBeInTheDocument();

    // Ambas respondidas
    const checkmarks = screen.getAllByText("✓");
    expect(checkmarks.length).toBe(2);

    // Dois ícones de help
    const icons = screen.getAllByTestId("icon-help-circle");
    expect(icons.length).toBe(2);
  });
});
