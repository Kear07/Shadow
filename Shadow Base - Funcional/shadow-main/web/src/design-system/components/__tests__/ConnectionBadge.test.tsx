/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("../Badge", () => ({
  Badge: ({ variant, children, className }: { variant?: string; children: React.ReactNode; className?: string }) => (
    <span data-testid="badge" data-variant={variant} className={className}>
      {children}
    </span>
  ),
}));

vi.mock("../StatusDot", () => ({
  StatusDot: ({ color, pulse, className }: { color?: string; pulse?: boolean; className?: string }) => (
    <span data-testid="status-dot" data-color={color} data-pulse={pulse} className={className} />
  ),
}));

import { ConnectionBadge } from "../ConnectionBadge";

beforeEach(() => cleanup());

describe("ConnectionBadge", () => {
  describe("modo badge (default)", () => {
    it("exibe 'Conectado' com variant success para status connected", () => {
      render(<ConnectionBadge status="connected" />);
      const badge = screen.getByTestId("badge");
      expect(badge).toHaveAttribute("data-variant", "success");
      expect(screen.getByText("Conectado")).toBeInTheDocument();
    });

    it("exibe 'Desconectado' com variant outline para status disconnected", () => {
      render(<ConnectionBadge status="disconnected" />);
      const badge = screen.getByTestId("badge");
      expect(badge).toHaveAttribute("data-variant", "outline");
      expect(screen.getByText("Desconectado")).toBeInTheDocument();
    });

    it("exibe 'Conectando...' com variant warning para status connecting", () => {
      render(<ConnectionBadge status="connecting" />);
      const badge = screen.getByTestId("badge");
      expect(badge).toHaveAttribute("data-variant", "warning");
      expect(screen.getByText("Conectando...")).toBeInTheDocument();
    });

    it("exibe 'Erro' com variant destructive para status error", () => {
      render(<ConnectionBadge status="error" />);
      const badge = screen.getByTestId("badge");
      expect(badge).toHaveAttribute("data-variant", "destructive");
      expect(screen.getByText("Erro")).toBeInTheDocument();
    });

    it("exibe 'Autenticação' com variant warning para status auth_required", () => {
      render(<ConnectionBadge status="auth_required" />);
      const badge = screen.getByTestId("badge");
      expect(badge).toHaveAttribute("data-variant", "warning");
      expect(screen.getByText("Autenticação")).toBeInTheDocument();
    });

    it("exibe ícone Wifi para connected", () => {
      render(<ConnectionBadge status="connected" />);
      expect(screen.getByTestId("icon-wifi")).toBeInTheDocument();
    });

    it("exibe ícone WifiOff para disconnected", () => {
      render(<ConnectionBadge status="disconnected" />);
      expect(screen.getByTestId("icon-wifi-off")).toBeInTheDocument();
    });

    it("exibe ícone Loader2 para connecting", () => {
      render(<ConnectionBadge status="connecting" />);
      expect(screen.getByTestId("icon-loader2")).toBeInTheDocument();
    });

    it("exibe ícone Key para auth_required", () => {
      render(<ConnectionBadge status="auth_required" />);
      expect(screen.getByTestId("icon-key")).toBeInTheDocument();
    });

    it("aplica ds-spin ao ícone quando connecting", () => {
      render(<ConnectionBadge status="connecting" />);
      const icon = screen.getByTestId("icon-loader2");
      expect(icon.className).toContain("ds-spin");
    });

    it("não aplica ds-spin para status non-connecting", () => {
      render(<ConnectionBadge status="connected" />);
      const icon = screen.getByTestId("icon-wifi");
      expect(icon.className).not.toContain("ds-spin");
    });

    it("esconde ícone quando showIcon=false", () => {
      render(<ConnectionBadge status="connected" showIcon={false} />);
      expect(screen.queryByTestId("icon-wifi")).not.toBeInTheDocument();
      expect(screen.getByText("Conectado")).toBeInTheDocument();
    });

    it("usa label override quando fornecido", () => {
      render(<ConnectionBadge status="connected" label="Online" />);
      expect(screen.getByText("Online")).toBeInTheDocument();
      expect(screen.queryByText("Conectado")).not.toBeInTheDocument();
    });

    it("aceita className customizado", () => {
      render(<ConnectionBadge status="connected" className="extra" />);
      const badge = screen.getByTestId("badge");
      expect(badge.className).toContain("extra");
    });
  });

  describe("modo dotOnly", () => {
    it("renderiza StatusDot quando dotOnly=true", () => {
      render(<ConnectionBadge status="connected" dotOnly />);
      expect(screen.getByTestId("status-dot")).toBeInTheDocument();
      expect(screen.queryByTestId("badge")).not.toBeInTheDocument();
    });

    it("passa color correto para StatusDot — connected=success", () => {
      render(<ConnectionBadge status="connected" dotOnly />);
      expect(screen.getByTestId("status-dot")).toHaveAttribute("data-color", "success");
    });

    it("passa color correto para StatusDot — error=error", () => {
      render(<ConnectionBadge status="error" dotOnly />);
      expect(screen.getByTestId("status-dot")).toHaveAttribute("data-color", "error");
    });

    it("passa color correto para StatusDot — disconnected=idle", () => {
      render(<ConnectionBadge status="disconnected" dotOnly />);
      expect(screen.getByTestId("status-dot")).toHaveAttribute("data-color", "idle");
    });

    it("passa pulse=true para connecting", () => {
      render(<ConnectionBadge status="connecting" dotOnly />);
      expect(screen.getByTestId("status-dot")).toHaveAttribute("data-pulse", "true");
    });

    it("passa pulse=false para non-connecting", () => {
      render(<ConnectionBadge status="connected" dotOnly />);
      // pulse is undefined when not connecting, so data-pulse won't be "true"
      const dot = screen.getByTestId("status-dot");
      expect(dot.getAttribute("data-pulse")).not.toBe("true");
    });

    it("aceita className no modo dotOnly", () => {
      render(<ConnectionBadge status="connected" dotOnly className="extra" />);
      expect(screen.getByTestId("status-dot").className).toContain("extra");
    });
  });
});
