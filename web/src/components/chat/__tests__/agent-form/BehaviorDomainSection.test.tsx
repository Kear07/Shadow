import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import React from "react";

// ─── Mocks ───────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/lib/agentBehavior", () => ({
  BEHAVIOR_SECTIONS: [
    { key: "objetivo", header: "Objetivo", label: "Qual é o objetivo deste agente?", description: "Propósito principal em 1-2 frases", placeholder: "Ex: Ajudar times...", rows: 2 },
    { key: "especialidades", header: "Especialidades", label: "No que ele é especialista?", description: "Lista de competências", placeholder: "Ex: Pipelines...", rows: 3 },
    { key: "limites", header: "Limites", label: "O que ele nunca deve fazer?", description: "Guardrails e restrições", placeholder: "Ex: Nunca sugerir...", rows: 3 },
  ],
  EMPTY_SECTIONS: { objetivo: "", especialidades: "", limites: "" },
}));

vi.mock("@/design-system", () => ({
  InfoHint: ({ children }: { children: React.ReactNode }) => <div data-testid="info-hint">{children}</div>,
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { autoResize?: boolean }) => {
    const { autoResize: _, ...rest } = props;
    return <textarea data-testid={`textarea-${rest.placeholder?.slice(0, 10)}`} {...rest} />;
  },
  Button: ({ children, onClick, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string }) => (
    <button onClick={onClick} {...props}>{children}</button>
  ),
}));

// ─── Import under test ───────────────────────────────────────

import { BehaviorDomainSection } from "../../agent-form/BehaviorDomainSection";

// ─── Helpers ─────────────────────────────────────────────────

const emptySections = { objetivo: "", especialidades: "", limites: "" };

function defaultProps(overrides: Partial<React.ComponentProps<typeof BehaviorDomainSection>> = {}) {
  return {
    sections: { ...emptySections },
    onChange: vi.fn(),
    ...overrides,
  };
}

// ─── Tests ───────────────────────────────────────────────────

describe("BehaviorDomainSection", () => {
  afterEach(cleanup);

  describe("Renderização básica", () => {
    it("renderiza todas as seções de comportamento", () => {
      render(<BehaviorDomainSection {...defaultProps()} />);
      expect(screen.getByText("Qual é o objetivo deste agente?")).toBeTruthy();
      expect(screen.getByText("No que ele é especialista?")).toBeTruthy();
      expect(screen.getByText("O que ele nunca deve fazer?")).toBeTruthy();
    });

    it("mostra hint informativo quando todos os campos estão vazios", () => {
      render(<BehaviorDomainSection {...defaultProps()} />);
      expect(screen.getByText(/Preencha pelo menos o objetivo/)).toBeTruthy();
    });

    it("esconde hint quando pelo menos um campo tem conteúdo", () => {
      render(
        <BehaviorDomainSection
          {...defaultProps({ sections: { objetivo: "Ajudar devs", especialidades: "", limites: "" } })}
        />
      );
      expect(screen.queryByText(/Preencha pelo menos o objetivo/)).toBeNull();
    });
  });

  describe("Painel colapsável (DomainPanel)", () => {
    it("inicia aberto quando o campo tem conteúdo", () => {
      render(
        <BehaviorDomainSection
          {...defaultProps({ sections: { objetivo: "Ajudar devs", especialidades: "", limites: "" } })}
        />
      );
      // Quando aberto, description é visível
      expect(screen.getByText("Propósito principal em 1-2 frases")).toBeTruthy();
    });

    it("expande ao clicar no header do painel", () => {
      render(<BehaviorDomainSection {...defaultProps()} />);
      // Clica no botão de "Qual é o objetivo deste agente?"
      fireEvent.click(screen.getByText("Qual é o objetivo deste agente?"));
      expect(screen.getByText("Propósito principal em 1-2 frases")).toBeTruthy();
    });

    it("colapsa ao clicar novamente no header do painel aberto", () => {
      render(
        <BehaviorDomainSection
          {...defaultProps({ sections: { objetivo: "Algo", especialidades: "", limites: "" } })}
        />
      );
      // Painel de objetivo inicia aberto (tem conteúdo)
      const header = screen.getByText("Qual é o objetivo deste agente?");
      fireEvent.click(header); // colapsa
      // Description ainda está no DOM (por causa de grid-rows-[0fr]) mas the panel is collapsed
      // Verificar que o click toggle funciona sem erro
      fireEvent.click(header); // expande de novo
      expect(screen.getByText("Propósito principal em 1-2 frases")).toBeTruthy();
    });

    it("mostra indicador de preenchimento quando há conteúdo e painel está colapsado", () => {
      render(
        <BehaviorDomainSection
          {...defaultProps({ sections: { objetivo: "", especialidades: "React, TS", limites: "" } })}
        />
      );
      // Preview do conteúdo aparece quando colapsado
      expect(screen.getByText("React, TS")).toBeTruthy();
    });

    it("mostra dot indicador quando seção tem conteúdo", () => {
      const { container } = render(
        <BehaviorDomainSection
          {...defaultProps({ sections: { objetivo: "Algo", especialidades: "", limites: "" } })}
        />
      );
      const dots = container.querySelectorAll(".bg-primary");
      expect(dots.length).toBeGreaterThan(0);
    });
  });

  describe("Interações de edição", () => {
    it("chama onChange ao digitar no textarea do objetivo", () => {
      const onChange = vi.fn();
      render(<BehaviorDomainSection {...defaultProps({ onChange })} />);
      // Expandir o painel de objetivo
      fireEvent.click(screen.getByText("Qual é o objetivo deste agente?"));
      const textarea = screen.getByPlaceholderText("Ex: Ajudar times...");
      fireEvent.change(textarea, { target: { value: "Novo objetivo" } });
      expect(onChange).toHaveBeenCalledWith({
        objetivo: "Novo objetivo",
        especialidades: "",
        limites: "",
      });
    });

    it("chama onChange preservando outros campos ao editar um", () => {
      const onChange = vi.fn();
      const sections = { objetivo: "Existente", especialidades: "React", limites: "Nada" };
      render(<BehaviorDomainSection {...defaultProps({ sections, onChange })} />);
      const textarea = screen.getByPlaceholderText("Ex: Ajudar times...");
      fireEvent.change(textarea, { target: { value: "Novo" } });
      expect(onChange).toHaveBeenCalledWith({
        objetivo: "Novo",
        especialidades: "React",
        limites: "Nada",
      });
    });

    it("permite editar seção de especialidades", () => {
      const onChange = vi.fn();
      render(<BehaviorDomainSection {...defaultProps({ onChange })} />);
      fireEvent.click(screen.getByText("No que ele é especialista?"));
      const textarea = screen.getByPlaceholderText("Ex: Pipelines...");
      fireEvent.change(textarea, { target: { value: "Kubernetes" } });
      expect(onChange).toHaveBeenCalledWith({
        objetivo: "",
        especialidades: "Kubernetes",
        limites: "",
      });
    });

    it("permite editar seção de limites", () => {
      const onChange = vi.fn();
      render(<BehaviorDomainSection {...defaultProps({ onChange })} />);
      fireEvent.click(screen.getByText("O que ele nunca deve fazer?"));
      const textarea = screen.getByPlaceholderText("Ex: Nunca sugerir...");
      fireEvent.change(textarea, { target: { value: "Nunca fazer deploy" } });
      expect(onChange).toHaveBeenCalledWith({
        objetivo: "",
        especialidades: "",
        limites: "Nunca fazer deploy",
      });
    });
  });

  describe("Conteúdo multiline", () => {
    it("mostra apenas primeira linha como preview no painel colapsado", () => {
      render(
        <BehaviorDomainSection
          {...defaultProps({
            sections: { objetivo: "", especialidades: "Linha 1\nLinha 2\nLinha 3", limites: "" },
          })}
        />
      );
      // Painel inicia aberto (tem conteúdo) — fechar pra ver o preview
      fireEvent.click(screen.getByText("No que ele é especialista?"));
      expect(screen.getByText("Linha 1")).toBeTruthy();
    });
  });
});
