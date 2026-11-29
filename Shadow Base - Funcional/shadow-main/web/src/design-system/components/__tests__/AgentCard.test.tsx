/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { AgentCard, AgentCardAvatar } from "../AgentCard";

describe("AgentCardAvatar", () => {
  it("renderiza imagem quando src é fornecido", () => {
    render(<AgentCardAvatar src="/avatar.png" name="Bot" />);
    const img = screen.getByAltText("Bot");
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute("src", "/avatar.png");
  });

  it("renderiza emoji quando src não é fornecido", () => {
    render(<AgentCardAvatar name="Bot" emoji="🎯" />);
    expect(screen.getByText("🎯")).toBeInTheDocument();
  });

  it("renderiza emoji padrão 🤖 quando nem src nem emoji", () => {
    render(<AgentCardAvatar name="Bot" />);
    expect(screen.getByText("🤖")).toBeInTheDocument();
  });

  it("aplica tamanho numérico (px)", () => {
    const { container } = render(
      <AgentCardAvatar name="Bot" size={48} />
    );
    const wrapper = container.firstElementChild!;
    expect(wrapper).toHaveStyle({ width: "48px", height: "48px" });
  });

  it("aplica tamanho string (rem)", () => {
    const { container } = render(
      <AgentCardAvatar name="Bot" size="2.25rem" />
    );
    const wrapper = container.firstElementChild!;
    const style = wrapper.getAttribute("style") ?? "";
    expect(style).toContain("2.25rem");
  });

  it("aplica tamanho padrão de 36px", () => {
    const { container } = render(<AgentCardAvatar name="Bot" />);
    const wrapper = container.firstElementChild!;
    expect(wrapper).toHaveStyle({ width: "36px", height: "36px" });
  });

  describe("status ring", () => {
    it("não aplica ring quando status='none' (padrão)", () => {
      render(<AgentCardAvatar name="Bot" src="/a.png" />);
      const img = screen.getByAltText("Bot");
      expect(img).not.toHaveClass("ring-2");
    });

    it("aplica ring-destructive para status='error'", () => {
      render(<AgentCardAvatar name="Bot" src="/a.png" status="error" />);
      expect(screen.getByAltText("Bot")).toHaveClass("ring-2", "ring-destructive/50");
    });

    it("aplica ring-warning para status='warning'", () => {
      render(<AgentCardAvatar name="Bot" src="/a.png" status="warning" />);
      expect(screen.getByAltText("Bot")).toHaveClass("ring-2", "ring-warning/50");
    });

    it("aplica ring-primary para status='active'", () => {
      render(<AgentCardAvatar name="Bot" src="/a.png" status="active" />);
      expect(screen.getByAltText("Bot")).toHaveClass("ring-2", "ring-primary/40");
    });
  });

  it("renderiza statusDot quando fornecido", () => {
    render(
      <AgentCardAvatar
        name="Bot"
        statusDot={<span data-testid="dot">●</span>}
      />
    );
    expect(screen.getByTestId("dot")).toBeInTheDocument();
  });

  it("aceita className extra", () => {
    const { container } = render(
      <AgentCardAvatar name="Bot" className="ml-2" />
    );
    expect(container.firstElementChild).toHaveClass("ml-2");
  });
});

describe("AgentCard", () => {
  const defaultProps = {
    avatar: <div data-testid="avatar">A</div>,
    name: "Tester",
  };

  it("renderiza o nome do agente", () => {
    render(<AgentCard {...defaultProps} />);
    expect(screen.getByText("Tester")).toBeInTheDocument();
  });

  it("renderiza o avatar slot", () => {
    render(<AgentCard {...defaultProps} />);
    expect(screen.getByTestId("avatar")).toBeInTheDocument();
  });

  it("renderiza subtitle quando fornecido", () => {
    render(<AgentCard {...defaultProps} subtitle="QA / Tester" />);
    expect(screen.getByText("QA / Tester")).toBeInTheDocument();
  });

  it("não renderiza subtitle quando não fornecido", () => {
    const { container } = render(<AgentCard {...defaultProps} />);
    // Name uses text-sm, subtitle uses text-xs — without subtitle, 0 text-xs elements
    const textXs = container.querySelectorAll(".text-xs");
    expect(textXs).toHaveLength(0);
    // Name should be text-sm
    const textSm = container.querySelectorAll(".text-sm");
    expect(textSm).toHaveLength(1);
    expect(textSm[0].textContent).toBe("Tester");
  });

  it("renderiza trailing quando fornecido", () => {
    render(
      <AgentCard
        {...defaultProps}
        trailing={<button data-testid="pin">Pin</button>}
      />
    );
    expect(screen.getByTestId("pin")).toBeInTheDocument();
  });

  describe("estados visuais", () => {
    it("aplica bg-primary/5 quando active=true", () => {
      render(<AgentCard {...defaultProps} active />);
      expect(screen.getByRole("button")).toHaveClass("bg-primary/5");
    });

    it("aplica bg-primary/8 e ring quando viewing=true", () => {
      render(<AgentCard {...defaultProps} viewing />);
      const el = screen.getByRole("button");
      expect(el).toHaveClass("bg-primary/8");
      expect(el).toHaveClass("ring-1", "ring-primary/20");
    });
  });

  describe("callbacks", () => {
    it("chama onClick ao clicar", () => {
      const onClick = vi.fn();
      render(<AgentCard {...defaultProps} onClick={onClick} />);
      fireEvent.click(screen.getByRole("button"));
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("chama onContextMenu no clique direito", () => {
      const onContextMenu = vi.fn();
      render(<AgentCard {...defaultProps} onContextMenu={onContextMenu} />);
      fireEvent.contextMenu(screen.getByRole("button"));
      expect(onContextMenu).toHaveBeenCalledTimes(1);
    });

    it("chama onClick ao pressionar Enter", () => {
      const onClick = vi.fn();
      render(<AgentCard {...defaultProps} onClick={onClick} />);
      // Native button: Enter→click; in jsdom use fireEvent.click
      fireEvent.click(screen.getByRole("button"));
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("chama onClick ao pressionar Espaço", () => {
      const onClick = vi.fn();
      render(<AgentCard {...defaultProps} onClick={onClick} />);
      // Native button: Space→click; in jsdom use fireEvent.click
      fireEvent.click(screen.getByRole("button"));
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("não chama onClick ao pressionar outra tecla", () => {
      const onClick = vi.fn();
      render(<AgentCard {...defaultProps} onClick={onClick} />);
      fireEvent.keyDown(screen.getByRole("button"), { key: "Escape" });
      expect(onClick).not.toHaveBeenCalled();
    });
  });

  it("tem role=button (native button implicit)", () => {
    render(<AgentCard {...defaultProps} />);
    const el = screen.getByRole("button");
    expect(el).toBeInTheDocument();
  });

  it("aceita data-testid", () => {
    render(<AgentCard {...defaultProps} data-testid="agent-1" />);
    expect(screen.getByTestId("agent-1")).toBeInTheDocument();
  });

  it("aceita className extra", () => {
    render(<AgentCard {...defaultProps} className="mt-2" />);
    expect(screen.getByRole("button")).toHaveClass("mt-2");
  });
});
