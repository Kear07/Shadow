import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock("../helpers", () => ({
  extractRelativePath: (p: string) => {
    const parts = p.split("/");
    return parts.length > 3 ? ".../" + parts.slice(-3).join("/") : p;
  },
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ToolResultToggle: ({ children, label, size }: { children: React.ReactNode; label?: string; size?: string }) => (
    <div data-testid="tool-result-toggle" data-label={label} data-size={size}>{children}</div>
  ),
  ToolErrorBlock: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="tool-error-block">{children}</div>
  ),
}));

import { FileWriteStepContent } from "../FileWriteStepContent";
import type { ToolStep } from "@shadow/shared";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeStep(overrides: Partial<ToolStep> = {}): ToolStep {
  return {
    toolName: "write",
    state: "result" as const,
    ...overrides,
  } as ToolStep;
}

// ─── Testes ───────────────────────────────────────────────────────────────────

describe("FileWriteStepContent", () => {
  // ── Caminho do arquivo ──

  it("deve renderizar o caminho do arquivo quando filePath existe", () => {
    const step = makeStep({
      args: { filePath: "/Users/dev/project/src/index.ts", content: "const x = 1;" },
    });

    render(<FileWriteStepContent step={step} />);

    expect(screen.getByText(".../project/src/index.ts")).toBeInTheDocument();
  });

  it("deve usar args.path como fallback quando filePath não existe", () => {
    const step = makeStep({
      args: { path: "/Users/dev/project/src/utils.ts", content: "export {}" },
    });

    render(<FileWriteStepContent step={step} />);

    expect(screen.getByText(".../project/src/utils.ts")).toBeInTheDocument();
  });

  it("deve renderizar ícone FilePlus2 quando filePath existe", () => {
    const step = makeStep({
      args: { filePath: "/src/test.ts", content: "test" },
    });

    render(<FileWriteStepContent step={step} />);

    expect(screen.getByTestId("icon-file-plus2")).toBeInTheDocument();
  });

  it("não deve renderizar caminho quando filePath e path são undefined", () => {
    const step = makeStep({
      args: { content: "some content" },
    });

    render(<FileWriteStepContent step={step} />);

    expect(screen.queryByTestId("icon-file-plus2")).not.toBeInTheDocument();
  });

  // ── Contagem de linhas ──

  it("deve exibir contagem de linhas correta", () => {
    const step = makeStep({
      args: { filePath: "/test.ts", content: "line1\nline2\nline3" },
    });

    render(<FileWriteStepContent step={step} />);

    expect(screen.getByText("3 linhas")).toBeInTheDocument();
  });

  it("deve exibir 'linha' no singular para 1 linha", () => {
    const step = makeStep({
      args: { filePath: "/test.ts", content: "single line" },
    });

    render(<FileWriteStepContent step={step} />);

    expect(screen.getByText("1 linha")).toBeInTheDocument();
  });

  it("não deve exibir contagem de linhas quando content está vazio", () => {
    const step = makeStep({
      args: { filePath: "/test.ts", content: "   " },
    });

    render(<FileWriteStepContent step={step} />);

    expect(screen.queryByText(/linha/)).not.toBeInTheDocument();
  });

  // ── Conteúdo colapsável ──

  it("deve renderizar ToolResultToggle com label 'Conteúdo'", () => {
    const step = makeStep({
      args: { filePath: "/test.ts", content: "const x = 1;" },
    });

    render(<FileWriteStepContent step={step} />);

    const toggle = screen.getByTestId("tool-result-toggle");
    expect(toggle.getAttribute("data-label")).toBe("Conteúdo");
  });

  it("deve exibir tamanho em chars para conteúdo <= 1024", () => {
    const content = "x".repeat(100);
    const step = makeStep({
      args: { filePath: "/test.ts", content },
    });

    render(<FileWriteStepContent step={step} />);

    const toggle = screen.getByTestId("tool-result-toggle");
    expect(toggle.getAttribute("data-size")).toBe("100 chars");
  });

  it("deve exibir tamanho em KB para conteúdo > 1024", () => {
    const content = "x".repeat(2048);
    const step = makeStep({
      args: { filePath: "/test.ts", content },
    });

    render(<FileWriteStepContent step={step} />);

    const toggle = screen.getByTestId("tool-result-toggle");
    expect(toggle.getAttribute("data-size")).toMatch(/KB$/);
  });

  it("deve truncar conteúdo maior que 3000 chars", () => {
    const content = "y".repeat(4000);
    const step = makeStep({
      args: { filePath: "/test.ts", content },
    });

    render(<FileWriteStepContent step={step} />);

    const pre = screen.getByTestId("tool-result-toggle").querySelector("pre");
    expect(pre?.textContent).toContain("... (truncado)");
  });

  it("não deve truncar conteúdo menor que 3000 chars", () => {
    const content = "z".repeat(200);
    const step = makeStep({
      args: { filePath: "/test.ts", content },
    });

    render(<FileWriteStepContent step={step} />);

    const pre = screen.getByTestId("tool-result-toggle").querySelector("pre");
    expect(pre?.textContent).not.toContain("truncado");
  });

  it("não deve renderizar conteúdo quando content é undefined", () => {
    const step = makeStep({
      args: { filePath: "/test.ts" },
    });

    render(<FileWriteStepContent step={step} />);

    expect(screen.queryByTestId("tool-result-toggle")).not.toBeInTheDocument();
  });

  // ── Resultado ──

  it("deve renderizar resultado com ícone CheckCircle2 quando step.result existe", () => {
    const step = makeStep({
      args: { filePath: "/test.ts", content: "test" },
      result: "File written successfully",
    });

    render(<FileWriteStepContent step={step} />);

    expect(screen.getByTestId("icon-check-circle2")).toBeInTheDocument();
    expect(screen.getByText("File written successfully")).toBeInTheDocument();
  });

  it("não deve renderizar resultado quando step.result é undefined", () => {
    const step = makeStep({
      args: { filePath: "/test.ts", content: "test" },
    });

    render(<FileWriteStepContent step={step} />);

    expect(screen.queryByTestId("icon-check-circle2")).not.toBeInTheDocument();
  });

  // ── Erro ──

  it("deve renderizar ToolErrorBlock quando step.error existe", () => {
    const step = makeStep({
      args: { filePath: "/test.ts", content: "test" },
      error: "Permission denied",
    });

    render(<FileWriteStepContent step={step} />);

    const errorBlock = screen.getByTestId("tool-error-block");
    expect(errorBlock.textContent).toBe("Permission denied");
  });

  it("não deve renderizar ToolErrorBlock quando step.error é undefined", () => {
    const step = makeStep({
      args: { filePath: "/test.ts", content: "test" },
    });

    render(<FileWriteStepContent step={step} />);

    expect(screen.queryByTestId("tool-error-block")).not.toBeInTheDocument();
  });

  // ── Sem args ──

  it("deve renderizar sem erros quando args é undefined", () => {
    const step = makeStep({});

    const { container } = render(<FileWriteStepContent step={step} />);

    expect(container.querySelector(".space-y-1\\.5")).toBeInTheDocument();
  });
});
