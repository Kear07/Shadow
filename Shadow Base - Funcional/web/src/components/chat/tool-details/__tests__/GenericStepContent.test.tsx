import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock("../../utils", () => ({
  normalizeToolName: (name: string) => name.toLowerCase(),
  TERMINAL_TOOLS: new Set(["bash", "terminal", "shell"]),
}));

vi.mock("../constants", () => ({
  READABLE_TOOL_NAMES: new Set(["read", "read_file", "fetch", "webfetch"]),
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ToolResultToggle: ({ children, size }: { children: React.ReactNode; size?: string }) => (
    <div data-testid="tool-result-toggle" data-size={size}>{children}</div>
  ),
  ToolCodeBlock: ({ children, caption, icon }: { children: React.ReactNode; caption?: string; icon?: React.ReactNode }) => (
    <div data-testid="tool-code-block" data-caption={caption}>{icon}{children}</div>
  ),
  ToolArgsBlock: ({ args }: { args: Record<string, unknown> }) => (
    <div data-testid="tool-args-block">{JSON.stringify(args)}</div>
  ),
  ToolErrorBlock: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="tool-error-block">{children}</div>
  ),
}));

import { GenericStepContent } from "../GenericStepContent";
import type { ToolStep } from "@shadow/shared";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeStep(overrides: Partial<ToolStep> = {}): ToolStep {
  return {
    toolName: "unknown_tool",
    state: "result" as const,
    ...overrides,
  } as ToolStep;
}

// ─── Testes ───────────────────────────────────────────────────────────────────

describe("GenericStepContent", () => {
  // ── Bash-like tool ──

  it("deve renderizar ToolCodeBlock com command e description para bash-like tools", () => {
    const step = makeStep({
      toolName: "bash",
      args: { command: "ls -la", description: "Listar arquivos" },
    });

    render(<GenericStepContent step={step} />);

    const codeBlock = screen.getByTestId("tool-code-block");
    expect(codeBlock).toBeInTheDocument();
    expect(codeBlock.textContent).toContain("ls -la");
    expect(codeBlock.getAttribute("data-caption")).toBe("Listar arquivos");
  });

  it("deve renderizar ícone Terminal para bash-like tools", () => {
    const step = makeStep({
      toolName: "bash",
      args: { command: "echo hello" },
    });

    render(<GenericStepContent step={step} />);

    expect(screen.getByTestId("icon-terminal")).toBeInTheDocument();
  });

  // ── Readable tool ──

  it("deve renderizar ToolCodeBlock com filePath para readable tools", () => {
    const step = makeStep({
      toolName: "read",
      args: { filePath: "/src/index.ts" },
    });

    render(<GenericStepContent step={step} />);

    const codeBlock = screen.getByTestId("tool-code-block");
    expect(codeBlock.textContent).toContain("/src/index.ts");
  });

  it("deve usar args.path como fallback quando filePath não existe", () => {
    const step = makeStep({
      toolName: "fetch",
      args: { url: "https://example.com" },
    });

    render(<GenericStepContent step={step} />);

    const codeBlock = screen.getByTestId("tool-code-block");
    expect(codeBlock.textContent).toContain("https://example.com");
  });

  it("deve renderizar ícone FileText para readable tools", () => {
    const step = makeStep({
      toolName: "read",
      args: { filePath: "/test.ts" },
    });

    render(<GenericStepContent step={step} />);

    expect(screen.getByTestId("icon-file-text")).toBeInTheDocument();
  });

  // ── Generic tool com args ──

  it("deve renderizar ToolArgsBlock para tools genéricas com args", () => {
    const step = makeStep({
      toolName: "custom_tool",
      args: { param1: "value1", param2: 42 },
    });

    render(<GenericStepContent step={step} />);

    const argsBlock = screen.getByTestId("tool-args-block");
    expect(argsBlock).toBeInTheDocument();
    expect(argsBlock.textContent).toContain("param1");
    expect(argsBlock.textContent).toContain("value1");
  });

  it("não deve renderizar ToolArgsBlock quando args está vazio", () => {
    const step = makeStep({
      toolName: "custom_tool",
      args: {},
    });

    render(<GenericStepContent step={step} />);

    expect(screen.queryByTestId("tool-args-block")).not.toBeInTheDocument();
  });

  it("não deve renderizar ToolArgsBlock quando args é undefined", () => {
    const step = makeStep({
      toolName: "custom_tool",
    });

    render(<GenericStepContent step={step} />);

    expect(screen.queryByTestId("tool-args-block")).not.toBeInTheDocument();
  });

  // ── Result ──

  it("deve renderizar ToolResultToggle com resultado", () => {
    const step = makeStep({
      toolName: "custom_tool",
      result: "Some result content",
    });

    render(<GenericStepContent step={step} />);

    const toggle = screen.getByTestId("tool-result-toggle");
    expect(toggle).toBeInTheDocument();
    expect(toggle.textContent).toContain("Some result content");
  });

  it("deve truncar resultado maior que 2000 chars", () => {
    const longResult = "x".repeat(2500);
    const step = makeStep({
      toolName: "custom_tool",
      result: longResult,
    });

    render(<GenericStepContent step={step} />);

    const pre = screen.getByTestId("tool-result-toggle").querySelector("pre");
    expect(pre?.textContent).toContain("... (truncado)");
    expect(pre?.textContent?.length).toBeLessThan(2500);
  });

  it("não deve truncar resultado menor que 2000 chars", () => {
    const shortResult = "x".repeat(100);
    const step = makeStep({
      toolName: "custom_tool",
      result: shortResult,
    });

    render(<GenericStepContent step={step} />);

    const pre = screen.getByTestId("tool-result-toggle").querySelector("pre");
    expect(pre?.textContent).not.toContain("truncado");
  });

  it("deve exibir tamanho em KB para resultados > 100 chars", () => {
    const result = "x".repeat(150);
    const step = makeStep({
      toolName: "custom_tool",
      result,
    });

    render(<GenericStepContent step={step} />);

    const toggle = screen.getByTestId("tool-result-toggle");
    expect(toggle.getAttribute("data-size")).toMatch(/KB$/);
  });

  it("deve exibir tamanho em chars para resultados <= 100 chars", () => {
    const step = makeStep({
      toolName: "custom_tool",
      result: "short",
    });

    render(<GenericStepContent step={step} />);

    const toggle = screen.getByTestId("tool-result-toggle");
    expect(toggle.getAttribute("data-size")).toBe("5 chars");
  });

  it("não deve renderizar resultado quando step.result é undefined", () => {
    const step = makeStep({ toolName: "custom_tool" });

    render(<GenericStepContent step={step} />);

    expect(screen.queryByTestId("tool-result-toggle")).not.toBeInTheDocument();
  });

  // ── Error ──

  it("deve renderizar ToolErrorBlock quando step.error existe", () => {
    const step = makeStep({
      toolName: "custom_tool",
      error: "Something went wrong",
    });

    render(<GenericStepContent step={step} />);

    const errorBlock = screen.getByTestId("tool-error-block");
    expect(errorBlock).toBeInTheDocument();
    expect(errorBlock.textContent).toBe("Something went wrong");
  });

  it("não deve renderizar ToolErrorBlock quando step.error é undefined", () => {
    const step = makeStep({ toolName: "custom_tool" });

    render(<GenericStepContent step={step} />);

    expect(screen.queryByTestId("tool-error-block")).not.toBeInTheDocument();
  });

  // ── Result + Error ──

  it("deve renderizar resultado e erro quando ambos existem", () => {
    const step = makeStep({
      toolName: "custom_tool",
      result: "partial output",
      error: "failed midway",
    });

    render(<GenericStepContent step={step} />);

    expect(screen.getByTestId("tool-result-toggle")).toBeInTheDocument();
    expect(screen.getByTestId("tool-error-block")).toBeInTheDocument();
  });
});
