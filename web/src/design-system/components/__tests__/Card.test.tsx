/** @vitest-environment happy-dom */
import { describe, it, expect } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { Card, CardHeader, CardBody } from "../Card";

describe("Card", () => {
  it("renderiza o children", () => {
    render(<Card>Conteúdo</Card>);
    expect(screen.getByText("Conteúdo")).toBeInTheDocument();
  });

  it("aplica rounded-lg em todos os variants", () => {
    const { container } = render(<Card>C</Card>);
    expect(container.firstElementChild).toHaveClass("rounded-lg");
  });

  describe("variantes", () => {
    it("aplica bg-card e border para variant='default' (padrão)", () => {
      const { container } = render(<Card>C</Card>);
      const el = container.firstElementChild!;
      expect(el).toHaveClass("bg-card", "border", "border-border");
    });

    it("aplica classe bubble para variant='glass'", () => {
      const { container } = render(<Card variant="glass">C</Card>);
      expect(container.firstElementChild).toHaveClass("bubble");
    });

    it("aplica shadow-md para variant='raised'", () => {
      const { container } = render(<Card variant="raised">C</Card>);
      const el = container.firstElementChild!;
      expect(el).toHaveClass("bg-card", "border", "shadow-md");
    });

    it("aplica bg-transparent para variant='ghost'", () => {
      const { container } = render(<Card variant="ghost">C</Card>);
      expect(container.firstElementChild).toHaveClass("bg-transparent");
    });
  });

  it("aceita className extra", () => {
    const { container } = render(<Card className="p-4">C</Card>);
    expect(container.firstElementChild).toHaveClass("p-4");
  });

  it("repassa props HTML extras", () => {
    render(<Card data-testid="card-1">C</Card>);
    expect(screen.getByTestId("card-1")).toBeInTheDocument();
  });
});

describe("CardHeader", () => {
  it("renderiza o children", () => {
    render(<CardHeader>Título</CardHeader>);
    expect(screen.getByText("Título")).toBeInTheDocument();
  });

  it("aplica classes base de estilo", () => {
    const { container } = render(<CardHeader>T</CardHeader>);
    const el = container.firstElementChild!;
    expect(el).toHaveClass("px-4", "py-3", "border-b", "border-border");
  });

  it("aceita className extra", () => {
    const { container } = render(<CardHeader className="bg-muted">T</CardHeader>);
    expect(container.firstElementChild).toHaveClass("bg-muted");
  });

  it("repassa props HTML extras", () => {
    render(<CardHeader data-testid="header">T</CardHeader>);
    expect(screen.getByTestId("header")).toBeInTheDocument();
  });
});

describe("CardBody", () => {
  it("renderiza o children", () => {
    render(<CardBody>Corpo</CardBody>);
    expect(screen.getByText("Corpo")).toBeInTheDocument();
  });

  it("aplica classe p-4 base", () => {
    const { container } = render(<CardBody>C</CardBody>);
    expect(container.firstElementChild).toHaveClass("p-4");
  });

  it("aceita className extra", () => {
    const { container } = render(<CardBody className="text-sm">C</CardBody>);
    expect(container.firstElementChild).toHaveClass("text-sm");
  });

  it("repassa props HTML extras", () => {
    render(<CardBody data-testid="body">C</CardBody>);
    expect(screen.getByTestId("body")).toBeInTheDocument();
  });
});

describe("Card composição completa", () => {
  it("renderiza Card com Header e Body juntos", () => {
    render(
      <Card data-testid="card">
        <CardHeader data-testid="header">Título</CardHeader>
        <CardBody data-testid="body">Conteúdo</CardBody>
      </Card>
    );
    const card = screen.getByTestId("card");
    expect(card).toContainElement(screen.getByTestId("header"));
    expect(card).toContainElement(screen.getByTestId("body"));
    expect(screen.getByText("Título")).toBeInTheDocument();
    expect(screen.getByText("Conteúdo")).toBeInTheDocument();
  });
});
