/** @vitest-environment happy-dom */
import { describe, it, expect, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MetadataGrid } from "../MetadataGrid";

beforeEach(() => cleanup());

describe("MetadataGrid — layout grid (padrão)", () => {
  it("renderiza labels e valores", () => {
    render(
      <MetadataGrid
        items={[
          ["Autor", "PicPay"],
          ["Versão", "1.0.0"],
        ]}
      />
    );
    expect(screen.getByText("Autor")).toBeInTheDocument();
    expect(screen.getByText("PicPay")).toBeInTheDocument();
    expect(screen.getByText("Versão")).toBeInTheDocument();
    expect(screen.getByText("1.0.0")).toBeInTheDocument();
  });

  it("usa dl/dt/dd no layout grid", () => {
    const { container } = render(
      <MetadataGrid items={[["Tipo", "MCP Tool"]]} />
    );
    expect(container.querySelector("dl")).toBeInTheDocument();
    expect(container.querySelector("dt")).toBeInTheDocument();
    expect(container.querySelector("dd")).toBeInTheDocument();
  });

  it("filtra itens null, undefined e false", () => {
    render(
      <MetadataGrid
        items={[
          ["Autor", "PicPay"],
          null,
          undefined,
          false,
          ["Versão", "2.0"],
        ]}
      />
    );
    expect(screen.getByText("Autor")).toBeInTheDocument();
    expect(screen.getByText("Versão")).toBeInTheDocument();
    // Deve ter exatamente 2 dt's
    const dts = document.querySelectorAll("dt");
    expect(dts).toHaveLength(2);
  });

  it("retorna null quando todos os itens são filtrados", () => {
    const { container } = render(
      <MetadataGrid items={[null, undefined, false]} />
    );
    expect(container.firstElementChild).toBeNull();
  });

  it("retorna null para array vazio", () => {
    const { container } = render(<MetadataGrid items={[]} />);
    expect(container.firstElementChild).toBeNull();
  });

  it("aplica grid-cols-2 no layout grid", () => {
    const { container } = render(
      <MetadataGrid items={[["K", "V"]]} />
    );
    const dl = container.querySelector("dl") as HTMLElement;
    expect(dl.className).toContain("grid-cols-2");
  });

  it("aceita className customizado no grid", () => {
    const { container } = render(
      <MetadataGrid items={[["K", "V"]]} className="my-grid" />
    );
    const dl = container.querySelector("dl") as HTMLElement;
    expect(dl.className).toContain("my-grid");
  });
});

describe("MetadataGrid — layout inline", () => {
  it("renderiza com flex no layout inline", () => {
    const { container } = render(
      <MetadataGrid
        items={[["Autor", "PicPay"], ["Versão", "1.0"]]}
        layout="inline"
      />
    );
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("flex");
    expect(wrapper.className).toContain("flex-wrap");
  });

  it("não usa dl no layout inline", () => {
    const { container } = render(
      <MetadataGrid items={[["K", "V"]]} layout="inline" />
    );
    expect(container.querySelector("dl")).toBeNull();
  });

  it("renderiza label com ':' e valor", () => {
    render(
      <MetadataGrid items={[["Tipo", "Plugin"]]} layout="inline" />
    );
    expect(screen.getByText("Tipo:")).toBeInTheDocument();
    expect(screen.getByText("Plugin")).toBeInTheDocument();
  });

  it("aceita className customizado no inline", () => {
    const { container } = render(
      <MetadataGrid
        items={[["K", "V"]]}
        layout="inline"
        className="my-inline"
      />
    );
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("my-inline");
  });

  it("aceita ReactNode como valor", () => {
    render(
      <MetadataGrid
        items={[["Status", <span key="s" data-testid="badge">Ativo</span>]]}
      />
    );
    expect(screen.getByTestId("badge")).toBeInTheDocument();
    expect(screen.getByText("Ativo")).toBeInTheDocument();
  });
});
