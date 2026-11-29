import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import React from "react";

// ─── Mocks ───────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/lib/agentAvatars", () => ({
  AGENT_AVATARS: { Role1: "/path1.png" },
  AVATAR_POOL: ["/pool1.png", "/pool2.png"],
  getAgentAvatar: () => "/default.png",
}));

vi.mock("@/design-system", () => ({
  Card: ({ children, ...props }: { children: React.ReactNode; variant?: string }) => (
    <div data-testid="card" data-variant={props.variant}>{children}</div>
  ),
  CardBody: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div data-testid="card-body" className={className}>{children}</div>
  ),
  StepIndicator: ({ step, label, subtitle }: { step: number; label: string; subtitle?: string; className?: string }) => (
    <div data-testid="step-indicator"><span>{step}</span><span>{label}</span>{subtitle && <span>{subtitle}</span>}</div>
  ),
  FormField: ({ label, children, required, error, description }: { label: string; children: React.ReactNode; required?: boolean; error?: string; description?: string }) => (
    <div data-testid={`formfield-${label}`}>
      <label>{label}{required && <span>*</span>}</label>
      {children}
      {error && <span data-testid="field-error">{error}</span>}
      {description && <span>{description}</span>}
    </div>
  ),
  Input: (props: React.InputHTMLAttributes<HTMLInputElement> & { "data-testid"?: string }) => (
    <input {...props} />
  ),
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { autoResize?: boolean }) => {
    const { autoResize: _, ...rest } = props;
    return <textarea {...rest} />;
  },
  Popover: ({ children }: { children: React.ReactNode | ((arg: { setOpen: (v: boolean) => void }) => React.ReactNode) }) => (
    <div data-testid="popover">{typeof children === "function" ? children({ setOpen: vi.fn() }) : children}</div>
  ),
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => <div data-testid="popover-trigger">{children}</div>,
  PopoverContent: ({ children }: { children: React.ReactNode }) => <div data-testid="popover-content">{children}</div>,
  SectionHeader: ({ children }: { children: React.ReactNode }) => <h3>{children}</h3>,
  IconButton: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { children?: React.ReactNode }) => (
    <button {...props}>{children}</button>
  ),
}));

// ─── Import under test ───────────────────────────────────────

import { AgentPreviewCard } from "../../agent-form/AgentPreviewCard";

// ─── Helpers ─────────────────────────────────────────────────

function defaultProps(overrides: Partial<React.ComponentProps<typeof AgentPreviewCard>> = {}) {
  return {
    name: "",
    onNameChange: vi.fn(),
    role: "",
    onRoleChange: vi.fn(),
    avatar: "/default.png",
    onAvatarChange: vi.fn(),
    summary: "",
    onSummaryChange: vi.fn(),
    ...overrides,
  };
}

// ─── Tests ───────────────────────────────────────────────────

describe("AgentPreviewCard", () => {
  afterEach(cleanup);

  describe("Renderização básica", () => {
    it("renderiza o card com título da seção 'Identidade'", () => {
      render(<AgentPreviewCard {...defaultProps()} />);
      expect(screen.getByText("Identidade")).toBeTruthy();
    });

    it("renderiza o subtítulo da seção", () => {
      render(<AgentPreviewCard {...defaultProps()} />);
      expect(screen.getByText("— como ele se apresenta")).toBeTruthy();
    });

    it("renderiza o número 1 como indicador de seção", () => {
      render(<AgentPreviewCard {...defaultProps()} />);
      expect(screen.getByText("1")).toBeTruthy();
    });

    it("renderiza Card com variant glass", () => {
      render(<AgentPreviewCard {...defaultProps()} />);
      expect(screen.getByTestId("card").getAttribute("data-variant")).toBe("glass");
    });

    it("renderiza labels obrigatórios com asterisco", () => {
      render(<AgentPreviewCard {...defaultProps()} />);
      const labels = screen.getAllByText("*");
      expect(labels.length).toBe(2);
    });

    it("renderiza label 'Nome' e 'Especialidade'", () => {
      render(<AgentPreviewCard {...defaultProps()} />);
      expect(screen.getByText("Nome")).toBeTruthy();
      expect(screen.getByText("Especialidade")).toBeTruthy();
    });

    it("renderiza label 'Resumo'", () => {
      render(<AgentPreviewCard {...defaultProps()} />);
      expect(screen.getByText("Resumo")).toBeTruthy();
    });

    it("renderiza helper text do campo resumo", () => {
      render(<AgentPreviewCard {...defaultProps()} />);
      expect(screen.getByText("Aparece no card da sidebar e no contexto do agente.")).toBeTruthy();
    });
  });

  describe("Inputs com valores", () => {
    it("mostra valor de name no input", () => {
      render(<AgentPreviewCard {...defaultProps({ name: "Meu Agente" })} />);
      const input = screen.getByTestId("agent-name-input") as HTMLInputElement;
      expect(input.value).toBe("Meu Agente");
    });

    it("mostra valor de role no input", () => {
      render(<AgentPreviewCard {...defaultProps({ role: "Dev Senior" })} />);
      const input = screen.getByTestId("agent-role-input") as HTMLInputElement;
      expect(input.value).toBe("Dev Senior");
    });

    it("mostra placeholder correto para nome", () => {
      render(<AgentPreviewCard {...defaultProps()} />);
      const input = screen.getByTestId("agent-name-input");
      expect(input.getAttribute("placeholder")).toBe("Ex: Oráculo dos Sistemas");
    });

    it("mostra placeholder correto para role", () => {
      render(<AgentPreviewCard {...defaultProps()} />);
      const input = screen.getByTestId("agent-role-input");
      expect(input.getAttribute("placeholder")).toBe("Ex: Arquiteto de Software");
    });
  });

  describe("Interações", () => {
    it("chama onNameChange ao digitar no campo nome", () => {
      const onNameChange = vi.fn();
      render(<AgentPreviewCard {...defaultProps({ onNameChange })} />);
      fireEvent.change(screen.getByTestId("agent-name-input"), { target: { value: "Teste" } });
      expect(onNameChange).toHaveBeenCalledWith("Teste");
    });

    it("trunca nome no MAX_NAME_LENGTH (30 caracteres)", () => {
      const onNameChange = vi.fn();
      render(<AgentPreviewCard {...defaultProps({ onNameChange })} />);
      const longName = "A".repeat(35);
      fireEvent.change(screen.getByTestId("agent-name-input"), { target: { value: longName } });
      expect(onNameChange).toHaveBeenCalledWith("A".repeat(30));
    });

    it("chama onRoleChange ao digitar no campo role", () => {
      const onRoleChange = vi.fn();
      render(<AgentPreviewCard {...defaultProps({ onRoleChange })} />);
      fireEvent.change(screen.getByTestId("agent-role-input"), { target: { value: "Arquiteto" } });
      expect(onRoleChange).toHaveBeenCalledWith("Arquiteto");
    });

    it("mostra contador de caracteres quando nome está focado", () => {
      render(<AgentPreviewCard {...defaultProps({ name: "Teste" })} />);
      fireEvent.focus(screen.getByTestId("agent-name-input"));
      expect(screen.getByText("5/30")).toBeTruthy();
    });

    it("esconde contador de caracteres ao perder foco", () => {
      render(<AgentPreviewCard {...defaultProps({ name: "Teste" })} />);
      const input = screen.getByTestId("agent-name-input");
      fireEvent.focus(input);
      expect(screen.getByText("5/30")).toBeTruthy();
      fireEvent.blur(input);
      expect(screen.queryByText("5/30")).toBeNull();
    });

    it("chama onSummaryChange ao digitar no resumo", () => {
      const onSummaryChange = vi.fn();
      render(<AgentPreviewCard {...defaultProps({ onSummaryChange })} />);
      const textarea = screen.getByPlaceholderText(
        "Ex: Especialista em arquitetura distribuída, trade-offs e design patterns..."
      );
      fireEvent.change(textarea, { target: { value: "Resumo teste" } });
      expect(onSummaryChange).toHaveBeenCalledWith("Resumo teste");
    });
  });

  describe("Validação", () => {
    it("não mostra erro quando showValidation é false", () => {
      render(<AgentPreviewCard {...defaultProps({ showValidation: false })} />);
      expect(screen.queryByText("Nome é obrigatório")).toBeNull();
      expect(screen.queryByText("Especialidade é obrigatória")).toBeNull();
    });

    it("mostra erro de nome obrigatório quando showValidation é true e nome está vazio", () => {
      render(<AgentPreviewCard {...defaultProps({ showValidation: true, name: "" })} />);
      expect(screen.getByText("Nome é obrigatório")).toBeTruthy();
    });

    it("mostra erro de especialidade obrigatória quando showValidation é true e role está vazio", () => {
      render(<AgentPreviewCard {...defaultProps({ showValidation: true, role: "" })} />);
      expect(screen.getByText("Especialidade é obrigatória")).toBeTruthy();
    });

    it("não mostra erro quando campos estão preenchidos", () => {
      render(
        <AgentPreviewCard
          {...defaultProps({ showValidation: true, name: "Agent", role: "Dev" })}
        />
      );
      expect(screen.queryByText("Nome é obrigatório")).toBeNull();
      expect(screen.queryByText("Especialidade é obrigatória")).toBeNull();
    });

    it("mostra helper text de role quando não há erro", () => {
      render(
        <AgentPreviewCard {...defaultProps({ showValidation: true, role: "Dev" })} />
      );
      expect(screen.getByText("Área de atuação principal")).toBeTruthy();
    });

    it("esconde helper text de role quando há erro de validação", () => {
      render(
        <AgentPreviewCard {...defaultProps({ showValidation: true, role: "" })} />
      );
      expect(screen.queryByText("Área de atuação principal")).toBeNull();
    });

    it("não mostra erro se nome contém só espaços", () => {
      render(<AgentPreviewCard {...defaultProps({ showValidation: true, name: "   " })} />);
      expect(screen.getByText("Nome é obrigatório")).toBeTruthy();
    });
  });

  describe("Avatar", () => {
    it("renderiza o componente AgentAvatarPicker", () => {
      render(<AgentPreviewCard {...defaultProps()} />);
      expect(screen.getByTestId("popover")).toBeTruthy();
    });
  });
});
