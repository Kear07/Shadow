import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock("@/design-system", () => ({
  Button: ({
    children,
    onClick,
    ...props
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    variant?: string;
    className?: string;
  }) => (
    <button data-testid="ds-button" onClick={onClick} {...props}>
      {children}
    </button>
  ),
  ToolErrorBlock: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="tool-error-block">{children}</div>
  ),
}));

vi.mock("lucide-react", () => ({
  Search: (props: Record<string, unknown>) => (
    <svg data-testid="icon-search" {...props} />
  ),
  FileText: (props: Record<string, unknown>) => (
    <svg data-testid="icon-file-text" {...props} />
  ),
}));

vi.mock("../../utils", () => ({
  normalizeToolName: (name: string) => {
    const dotIdx = name.indexOf(".");
    if (dotIdx > 0) return name.slice(dotIdx + 1);
    return name;
  },
}));

vi.mock("../helpers", () => ({
  extractFileName: (path: string) => path.split("/").pop() || path,
  extractRelativePath: (path: string) => {
    const markers = ["/src/", "/apps/", "/packages/", "/lib/"];
    for (const m of markers) {
      const idx = path.lastIndexOf(m);
      if (idx !== -1) return path.slice(idx + 1);
    }
    const parts = path.split("/");
    return parts.length > 3 ? ".../" + parts.slice(-3).join("/") : path;
  },
}));

import { SearchStepContent } from "../SearchStepContent";
import type { ToolStep } from "@shadow/shared";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeStep(overrides: Partial<ToolStep> = {}): ToolStep {
  return {
    id: "step-1",
    toolName: "grep",
    status: "completed",
    startedAt: new Date().toISOString(),
    ...overrides,
  } as ToolStep;
}

/** Gera N linhas de resultado fake */
function makeLines(count: number, prefix = "./src/file"): string {
  return Array.from({ length: count }, (_, i) => `${prefix}${i}.ts`).join("\n");
}

// ─── Testes ───────────────────────────────────────────────────────────────────

describe("SearchStepContent", () => {
  // ── Detecção glob vs grep ──

  describe("detecção glob vs grep", () => {
    it("deve identificar glob pelo toolName 'glob' e mostrar 'arquivos'", () => {
      const step = makeStep({
        toolName: "glob",
        args: { pattern: "**/*.ts" },
        result: "./src/a.ts\n./src/b.ts\n./src/c.ts",
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByText("3 arquivos")).toBeInTheDocument();
    });

    it("deve identificar glob pelo toolName 'find_files' (via normalizeToolName)", () => {
      const step = makeStep({
        toolName: "find_files",
        args: { pattern: "*.tsx" },
        result: "./a.tsx",
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByText("1 arquivo")).toBeInTheDocument();
    });

    it("deve identificar grep e mostrar 'resultados'", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "TODO" },
        result: "./src/a.ts\n  Line 10: // TODO fix",
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByText("2 resultados")).toBeInTheDocument();
    });

    it("deve tratar toolName com prefixo MCP como grep (ex: server.grep)", () => {
      const step = makeStep({
        toolName: "mcp-server.grep",
        args: { pattern: "test" },
        result: "./file.ts",
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByText("1 resultado")).toBeInTheDocument();
    });
  });

  // ── Header informativo ──

  describe("parsed header (Found N matches)", () => {
    it("deve extrair header 'Found N matches' e exibir como texto informativo", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "import" },
        result: "Found 42 matches in 10 files\n./src/a.ts\n  Line 1: import x",
      });

      render(<SearchStepContent step={step} />);

      expect(
        screen.getByText("Found 42 matches in 10 files"),
      ).toBeInTheDocument();
    });

    it("deve mostrar contagem quando não há header 'Found'", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "TODO" },
        result: "./a.ts\n./b.ts",
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByText("2 resultados")).toBeInTheDocument();
    });

    it("deve ser case-insensitive no match do header", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "x" },
        result: "found 5 matches\n./a.ts",
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByText("found 5 matches")).toBeInTheDocument();
    });
  });

  // ── Truncation (INITIAL_SHOW=15) ──

  describe("truncamento com INITIAL_SHOW=15", () => {
    it("deve exibir todas as linhas quando total <= 15", () => {
      const step = makeStep({
        toolName: "glob",
        args: { pattern: "**/*.ts" },
        result: makeLines(10),
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByText("10 arquivos")).toBeInTheDocument();
      expect(screen.queryByTestId("ds-button")).not.toBeInTheDocument();
    });

    it("deve truncar e mostrar botão 'ver mais' quando total > 15", () => {
      const step = makeStep({
        toolName: "glob",
        args: { pattern: "**/*.ts" },
        result: makeLines(20),
      });

      render(<SearchStepContent step={step} />);

      const btn = screen.getByTestId("ds-button");
      expect(btn.textContent).toBe("+ 5 resultados");
    });

    it("deve expandir todos os resultados ao clicar 'ver mais'", () => {
      const step = makeStep({
        toolName: "glob",
        args: { pattern: "**/*.ts" },
        result: makeLines(20),
      });

      render(<SearchStepContent step={step} />);

      fireEvent.click(screen.getByTestId("ds-button"));

      expect(screen.getByText("ver menos")).toBeInTheDocument();
    });

    it("deve colapsar de volta ao clicar 'ver menos'", () => {
      const step = makeStep({
        toolName: "glob",
        args: { pattern: "**/*.ts" },
        result: makeLines(20),
      });

      render(<SearchStepContent step={step} />);

      const btn = screen.getByTestId("ds-button");
      fireEvent.click(btn); // expand
      fireEvent.click(screen.getByText("ver menos")); // collapse

      expect(screen.getByText("+ 5 resultados")).toBeInTheDocument();
    });
  });

  // ── Renderização de file path vs line match ──

  describe("renderização de file path vs line match", () => {
    it("deve renderizar ícone FileText para linhas de arquivo (começa com ./)", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "test" },
        result: "./src/utils.ts",
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByTestId("icon-file-text")).toBeInTheDocument();
    });

    it("deve renderizar ícone FileText para caminhos absolutos", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "test" },
        result: "/Users/dev/src/utils.ts",
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByTestId("icon-file-text")).toBeInTheDocument();
    });

    it("deve renderizar número da linha para line matches (Line N: ...)", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "TODO" },
        result: "  Line 42: // TODO: fix this",
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByText("Line 42")).toBeInTheDocument();
      expect(screen.getByText("// TODO: fix this")).toBeInTheDocument();
    });

    it("deve extrair fileName de caminhos de arquivo", () => {
      const step = makeStep({
        toolName: "glob",
        args: { pattern: "**/*.ts" },
        result: "./src/components/Button.tsx",
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByText("Button.tsx")).toBeInTheDocument();
    });
  });

  // ── Renderização condicional de pattern/include/searchPath ──

  describe("renderização condicional de filtros", () => {
    it("deve renderizar pattern quando fornecido", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "useEffect" },
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByText("useEffect")).toBeInTheDocument();
    });

    it("não deve renderizar pattern quando ausente", () => {
      const step = makeStep({
        toolName: "glob",
        args: {},
      });

      render(<SearchStepContent step={step} />);

      const codeElements = document.querySelectorAll("code.text-xs");
      const patternCode = Array.from(codeElements).find(
        (el) => el.classList.contains("text-info/80"),
      );
      expect(patternCode).toBeUndefined();
    });

    it("deve renderizar include quando fornecido", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "test", include: "*.tsx" },
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByText("em")).toBeInTheDocument();
      expect(screen.getByText("*.tsx")).toBeInTheDocument();
    });

    it("não deve renderizar include quando ausente", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "test" },
      });

      render(<SearchStepContent step={step} />);

      expect(screen.queryByText("em")).not.toBeInTheDocument();
    });

    it("deve renderizar searchPath quando fornecido", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "test", path: "/Users/dev/src/components" },
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByText("src/components")).toBeInTheDocument();
    });

    it("não deve renderizar searchPath quando ausente", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "test" },
      });

      const { container } = render(<SearchStepContent step={step} />);

      const pathSpans = container.querySelectorAll(
        "span.text-muted-foreground\\/50",
      );
      expect(pathSpans.length).toBe(0);
    });
  });

  // ── Estado de erro ──

  describe("estado de erro", () => {
    it("deve renderizar ToolErrorBlock quando step.error existe", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "x" },
        error: "Permission denied",
      });

      render(<SearchStepContent step={step} />);

      const errorBlock = screen.getByTestId("tool-error-block");
      expect(errorBlock).toBeInTheDocument();
      expect(errorBlock.textContent).toBe("Permission denied");
    });

    it("não deve renderizar ToolErrorBlock quando step.error é undefined", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "x" },
        result: "./file.ts",
      });

      render(<SearchStepContent step={step} />);

      expect(screen.queryByTestId("tool-error-block")).not.toBeInTheDocument();
    });
  });

  // ── Resultado vazio ──

  describe("resultado vazio", () => {
    it("não deve renderizar lista de resultados quando step.result é undefined", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "nope" },
      });

      const { container } = render(<SearchStepContent step={step} />);

      expect(container.querySelector(".max-h-52")).not.toBeInTheDocument();
    });

    it("não deve renderizar contagem quando step.result é undefined", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "nope" },
      });

      render(<SearchStepContent step={step} />);

      expect(screen.queryByText(/resultado/)).not.toBeInTheDocument();
      expect(screen.queryByText(/arquivo/)).not.toBeInTheDocument();
    });

    it("deve mostrar 0 resultados quando resultado é vazio após filtrar linhas em branco", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "x" },
        result: "   \n\n  \n",
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByText("0 resultados")).toBeInTheDocument();
    });
  });

  // ── Singular/plural ──

  describe("singular e plural", () => {
    it("deve usar singular 'arquivo' para glob com 1 resultado", () => {
      const step = makeStep({
        toolName: "glob",
        args: { pattern: "**/*.ts" },
        result: "./src/index.ts",
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByText("1 arquivo")).toBeInTheDocument();
    });

    it("deve usar singular 'resultado' para grep com 1 resultado", () => {
      const step = makeStep({
        toolName: "grep",
        args: { pattern: "x" },
        result: "./src/a.ts",
      });

      render(<SearchStepContent step={step} />);

      expect(screen.getByText("1 resultado")).toBeInTheDocument();
    });
  });
});
