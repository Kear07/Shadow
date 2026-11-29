/** @vitest-environment happy-dom */
import { describe, it, expect, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { DataRow } from "../DataRow";

beforeEach(() => cleanup());

describe("DataRow", () => {
  describe("layout horizontal (default)", () => {
    it("renderiza label e valor", () => {
      render(<DataRow label="Email" value="user@picpay.com" />);
      expect(screen.getByText("Email")).toBeInTheDocument();
      expect(screen.getByText("user@picpay.com")).toBeInTheDocument();
    });

    it("renderiza valor como ReactNode", () => {
      render(
        <DataRow label="Status" value={<span data-testid="badge">Ativo</span>} />,
      );
      expect(screen.getByTestId("badge")).toBeInTheDocument();
    });

    it("usa layout flex horizontal", () => {
      const { container } = render(<DataRow label="L" value="V" />);
      const el = container.firstElementChild!;
      expect(el.className).toContain("flex");
      expect(el.className).toContain("items-baseline");
      expect(el.className).toContain("justify-between");
    });

    it("aplica text-right e truncate no valor", () => {
      render(<DataRow label="L" value="texto valor" />);
      const dd = screen.getByText("texto valor");
      expect(dd.className).toContain("text-right");
      expect(dd.className).toContain("truncate");
    });

    it("aplica font-mono quando mono=true", () => {
      render(<DataRow label="ID" value="abc-123" mono />);
      const dd = screen.getByText("abc-123");
      expect(dd.className).toContain("font-mono");
    });

    it("não aplica font-mono quando mono=false (default)", () => {
      render(<DataRow label="Nome" value="Lucas" />);
      const dd = screen.getByText("Lucas");
      expect(dd.className).not.toContain("font-mono");
    });

    it("renderiza label como <dt> e valor como <dd>", () => {
      render(<DataRow label="Email" value="a@b.com" />);
      expect(screen.getByText("Email").tagName).toBe("DT");
      expect(screen.getByText("a@b.com").tagName).toBe("DD");
    });
  });

  describe("layout stacked", () => {
    it("renderiza label acima do valor", () => {
      const { container } = render(
        <DataRow label="Criado em" value="2026-03-29" layout="stacked" />,
      );
      expect(screen.getByText("Criado em")).toBeInTheDocument();
      expect(screen.getByText("2026-03-29")).toBeInTheDocument();
      expect(container.firstElementChild!.className).toContain("space-y-0.5");
    });

    it("aplica uppercase e tracking-wider no label stacked", () => {
      render(<DataRow label="Data" value="hoje" layout="stacked" />);
      const dt = screen.getByText("Data");
      expect(dt.className).toContain("uppercase");
      expect(dt.className).toContain("tracking-wider");
    });

    it("aplica font-mono no valor stacked quando mono=true", () => {
      render(<DataRow label="Hash" value="a1b2c3" layout="stacked" mono />);
      const dd = screen.getByText("a1b2c3");
      expect(dd.className).toContain("font-mono");
    });

    it("valor stacked usa text-xs text-foreground", () => {
      render(<DataRow label="Nome" value="Lucas" layout="stacked" />);
      const dd = screen.getByText("Lucas");
      expect(dd.className).toContain("text-xs");
      expect(dd.className).toContain("text-foreground");
    });
  });

  it("aceita className customizado", () => {
    const { container } = render(
      <DataRow label="L" value="V" className="extra" />,
    );
    expect(container.firstElementChild!.className).toContain("extra");
  });

  it("aceita className customizado no layout stacked", () => {
    const { container } = render(
      <DataRow label="L" value="V" layout="stacked" className="extra" />,
    );
    expect(container.firstElementChild!.className).toContain("extra");
  });
});
