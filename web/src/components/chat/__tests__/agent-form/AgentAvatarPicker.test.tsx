import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import React from "react";

// ─── Mocks ───────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/lib/agentAvatars", () => ({
  AGENT_AVATARS: {
    "Desenvolvedor": "/avatars/dev.png",
    "Designer": "/avatars/designer.png",
    "QA": "/avatars/qa.png",
  },
  AVATAR_POOL: ["/avatars/dev.png", "/avatars/designer.png", "/avatars/qa.png", "/avatars/pool-1.png", "/avatars/pool-2.png"],
  getAgentAvatar: () => "/avatars/default.png",
}));

const mockSetOpen = vi.fn();

vi.mock("@/design-system", () => ({
  Popover: ({ children }: { children: React.ReactNode | ((arg: { setOpen: (v: boolean) => void }) => React.ReactNode); placement?: string; offset?: number }) => (
    <div data-testid="popover">
      {typeof children === "function" ? children({ setOpen: mockSetOpen }) : children}
    </div>
  ),
  PopoverTrigger: ({ children }: { children: React.ReactNode; asChild?: boolean }) => (
    <div data-testid="popover-trigger">{children}</div>
  ),
  PopoverContent: ({ children, ...props }: { children: React.ReactNode; width?: string; maxHeight?: string; className?: string }) => (
    <div data-testid="popover-content">{children}</div>
  ),
  SectionHeader: ({ children }: { children: React.ReactNode; size?: string }) => (
    <h3 data-testid="section-header">{children}</h3>
  ),
  IconButton: ({ children, onClick, title, className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button onClick={onClick} title={title} className={className} data-testid={`icon-button-${title}`} {...props}>
      {children}
    </button>
  ),
}));

// ─── Import under test ───────────────────────────────────────

import { AgentAvatarPicker } from "../../agent-form/AgentAvatarPicker";

// ─── Helpers ─────────────────────────────────────────────────

function defaultProps(overrides: Partial<React.ComponentProps<typeof AgentAvatarPicker>> = {}) {
  return {
    value: "/avatars/dev.png",
    onChange: vi.fn(),
    name: "Meu Agente",
    ...overrides,
  };
}

// ─── Tests ───────────────────────────────────────────────────

describe("AgentAvatarPicker", () => {
  beforeEach(() => {
    mockSetOpen.mockClear();
  });

  afterEach(cleanup);

  describe("Renderização básica", () => {
    it("renderiza o Popover wrapper", () => {
      render(<AgentAvatarPicker {...defaultProps()} />);
      expect(screen.getByTestId("popover")).toBeTruthy();
    });

    it("renderiza o trigger com imagem do avatar atual", () => {
      render(<AgentAvatarPicker {...defaultProps()} />);
      const img = screen.getAllByRole("img").find(
        (i) => (i as HTMLImageElement).src.includes("/avatars/dev.png")
      );
      expect(img).toBeTruthy();
    });

    it("renderiza alt com nome do agente", () => {
      render(<AgentAvatarPicker {...defaultProps({ name: "AgentX" })} />);
      const img = screen.getAllByRole("img").find(
        (i) => (i as HTMLImageElement).alt === "AgentX"
      );
      expect(img).toBeTruthy();
    });

    it("renderiza alt 'avatar' quando nome não é fornecido", () => {
      render(<AgentAvatarPicker {...defaultProps({ name: undefined })} />);
      const img = screen.getAllByRole("img").find(
        (i) => (i as HTMLImageElement).alt === "avatar"
      );
      expect(img).toBeTruthy();
    });

    it("renderiza botão trigger com título 'Trocar avatar'", () => {
      render(<AgentAvatarPicker {...defaultProps()} />);
      expect(screen.getByTestId("icon-button-Trocar avatar")).toBeTruthy();
    });

    it("renderiza texto 'Trocar' no overlay do trigger", () => {
      render(<AgentAvatarPicker {...defaultProps()} />);
      expect(screen.getByText("Trocar")).toBeTruthy();
    });
  });

  describe("Grid de avatares — seção Roles", () => {
    it("renderiza header 'Roles'", () => {
      render(<AgentAvatarPicker {...defaultProps()} />);
      expect(screen.getByText("Roles")).toBeTruthy();
    });

    it("renderiza botões para cada role avatar", () => {
      render(<AgentAvatarPicker {...defaultProps()} />);
      expect(screen.getByTestId("icon-button-Desenvolvedor")).toBeTruthy();
      expect(screen.getByTestId("icon-button-Designer")).toBeTruthy();
      expect(screen.getByTestId("icon-button-QA")).toBeTruthy();
    });

    it("marca avatar selecionado com classe border-primary", () => {
      render(<AgentAvatarPicker {...defaultProps({ value: "/avatars/dev.png" })} />);
      const btn = screen.getByTestId("icon-button-Desenvolvedor");
      expect(btn.className).toContain("border-primary");
    });

    it("avatar não selecionado não tem border-primary", () => {
      render(<AgentAvatarPicker {...defaultProps({ value: "/avatars/dev.png" })} />);
      const btn = screen.getByTestId("icon-button-Designer");
      expect(btn.className).not.toContain("border-primary");
    });
  });

  describe("Grid de avatares — seção Pool", () => {
    it("renderiza header 'Todos os avatares' quando há pool extra", () => {
      render(<AgentAvatarPicker {...defaultProps()} />);
      expect(screen.getByText("Todos os avatares")).toBeTruthy();
    });

    it("renderiza apenas avatares do pool que não estão nas roles", () => {
      render(<AgentAvatarPicker {...defaultProps()} />);
      // pool-1 e pool-2 não estão no AGENT_AVATARS, então devem aparecer
      expect(screen.getByTestId("icon-button-pool 1")).toBeTruthy();
      expect(screen.getByTestId("icon-button-pool 2")).toBeTruthy();
    });

    it("gera label a partir do nome do arquivo", () => {
      render(<AgentAvatarPicker {...defaultProps()} />);
      // "/avatars/pool-1.png" → "pool 1"
      expect(screen.getByTestId("icon-button-pool 1")).toBeTruthy();
    });
  });

  describe("Seleção de avatar", () => {
    it("chama onChange ao clicar em avatar de role", () => {
      const onChange = vi.fn();
      render(<AgentAvatarPicker {...defaultProps({ onChange })} />);
      fireEvent.click(screen.getByTestId("icon-button-Designer"));
      expect(onChange).toHaveBeenCalledWith("/avatars/designer.png");
    });

    it("chama onChange ao clicar em avatar do pool", () => {
      const onChange = vi.fn();
      render(<AgentAvatarPicker {...defaultProps({ onChange })} />);
      fireEvent.click(screen.getByTestId("icon-button-pool 1"));
      expect(onChange).toHaveBeenCalledWith("/avatars/pool-1.png");
    });

    it("fecha popover após seleção", () => {
      render(<AgentAvatarPicker {...defaultProps()} />);
      fireEvent.click(screen.getByTestId("icon-button-Designer"));
      expect(mockSetOpen).toHaveBeenCalledWith(false);
    });
  });

  describe("Seleção visual", () => {
    it("destaca avatar do pool quando selecionado", () => {
      render(<AgentAvatarPicker {...defaultProps({ value: "/avatars/pool-1.png" })} />);
      const btn = screen.getByTestId("icon-button-pool 1");
      expect(btn.className).toContain("border-primary");
    });

    it("mostra imagens de role com alt do role", () => {
      render(<AgentAvatarPicker {...defaultProps()} />);
      const imgs = screen.getAllByRole("img");
      const roleImg = imgs.find((i) => (i as HTMLImageElement).alt === "Desenvolvedor");
      expect(roleImg).toBeTruthy();
    });

    it("mostra imagens do pool com lazy loading", () => {
      render(<AgentAvatarPicker {...defaultProps()} />);
      const imgs = screen.getAllByRole("img");
      const lazyImgs = imgs.filter((i) => (i as HTMLImageElement).loading === "lazy");
      // Role + pool images should have lazy loading (at least pool ones)
      expect(lazyImgs.length).toBeGreaterThan(0);
    });
  });
});
