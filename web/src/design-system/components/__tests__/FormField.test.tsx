/** @vitest-environment happy-dom */
import { describe, it, expect, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { FormField } from "../FormField";

beforeEach(() => cleanup());

describe("FormField", () => {
  it("renderiza o label", () => {
    render(
      <FormField label="Nome">
        <input />
      </FormField>
    );
    expect(screen.getByText("Nome")).toBeInTheDocument();
  });

  it("renderiza o children (form control)", () => {
    render(
      <FormField label="Email">
        <input data-testid="input" />
      </FormField>
    );
    expect(screen.getByTestId("input")).toBeInTheDocument();
  });

  it("mostra asterisco quando required=true", () => {
    render(
      <FormField label="Nome" required>
        <input />
      </FormField>
    );
    expect(screen.getByText("*")).toBeInTheDocument();
    expect(screen.getByText("*").className).toContain("text-destructive");
  });

  it("não mostra asterisco quando required não é passado", () => {
    render(
      <FormField label="Nome">
        <input />
      </FormField>
    );
    expect(screen.queryByText("*")).not.toBeInTheDocument();
  });

  it("mostra mensagem de erro quando error é passado", () => {
    render(
      <FormField label="URL" error="URL inválida">
        <input />
      </FormField>
    );
    expect(screen.getByText("URL inválida")).toBeInTheDocument();
  });

  it("aplica estilo destrutivo na mensagem de erro", () => {
    render(
      <FormField label="URL" error="Erro">
        <input />
      </FormField>
    );
    const errorEl = screen.getByText("Erro");
    expect(errorEl.className).toContain("text-destructive");
  });

  it("mostra description quando não há erro", () => {
    render(
      <FormField label="URL" description="Endereço do servidor MCP">
        <input />
      </FormField>
    );
    expect(screen.getByText("Endereço do servidor MCP")).toBeInTheDocument();
  });

  it("não mostra description quando há erro (erro tem prioridade)", () => {
    render(
      <FormField label="URL" error="Inválida" description="Endereço do servidor">
        <input />
      </FormField>
    );
    expect(screen.getByText("Inválida")).toBeInTheDocument();
    expect(screen.queryByText("Endereço do servidor")).not.toBeInTheDocument();
  });

  it("aceita className customizado", () => {
    const { container } = render(
      <FormField label="X" className="custom-wrapper">
        <input />
      </FormField>
    );
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("custom-wrapper");
  });

  it("label tem estilo correto", () => {
    render(
      <FormField label="Nome">
        <input />
      </FormField>
    );
    const label = screen.getByText("Nome");
    expect(label.className).toContain("text-xs");
    expect(label.className).toContain("font-medium");
  });
});
