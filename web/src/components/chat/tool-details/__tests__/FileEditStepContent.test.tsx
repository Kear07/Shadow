import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock("@/design-system", () => ({
  Badge: ({
    children,
    variant,
    className,
  }: {
    children: React.ReactNode;
    variant?: string;
    className?: string;
  }) => (
    <span data-testid="ds-badge" data-variant={variant} className={className}>
      {children}
    </span>
  ),
  Button: ({
    children,
    onClick,
    ...rest
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    variant?: string;
    size?: string;
    className?: string;
  }) => (
    <button data-testid="ds-button" onClick={onClick} {...rest}>
      {children}
    </button>
  ),
  ToolErrorBlock: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="tool-error-block">{children}</div>
  ),
}));

vi.mock("lucide-react", () => ({
  CheckCircle2: (props: Record<string, unknown>) => (
    <svg data-testid="icon-check-circle" {...props} />
  ),
  FilePen: (props: Record<string, unknown>) => (
    <svg data-testid="icon-file-pen" {...props} />
  ),
  Minus: (props: Record<string, unknown>) => (
    <svg data-testid="icon-minus" {...props} />
  ),
}));

vi.mock("../helpers", () => ({
  extractRelativePath: (path: string) => {
    const markers = ["/src/", "/apps/", "/packages/", "/lib/"];
    for (const m of markers) {
      const idx = path.lastIndexOf(m);
      if (idx !== -1) return path.slice(idx + 1);
    }
    const parts = path.split("/");
    return parts.length > 3 ? ".../" + parts.slice(-3).join("/") : path;
  },
  truncateCode: (code: string, maxLines: number = 8) => {
    const lines = code.replaceAll('\r\n', "\n").split("\n");
    if (lines.length <= maxLines)
      return { text: code, truncated: false };
    return {
      text: lines.slice(0, maxLines).join("\n"),
      truncated: true,
    };
  },
}));

import { FileEditStepContent } from "../FileEditStepContent";
import type { ToolStep } from "@shadow/shared";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeStep(overrides: Partial<ToolStep> = {}): ToolStep {
  return {
    id: "step-1",
    toolName: "edit",
    status: "completed",
    startedAt: new Date().toISOString(),
    ...overrides,
  } as ToolStep;
}

/** Gera string com N linhas de código */
function makeCode(lines: number): string {
  return Array.from({ length: lines }, (_, i) => `const x${i} = ${i};`).join(
    "\n",
  );
}

// ─── Testes ───────────────────────────────────────────────────────────────────

describe("FileEditStepContent", () => {
  // ── Extração de filePath ──

  describe("extração de filePath", () => {
    it("deve extrair filePath de args.filePath", () => {
      const step = makeStep({
        args: {
          filePath: "/Users/dev/src/components/Button.tsx",
          oldString: "a",
          newString: "b",
        },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.getByText("src/components/Button.tsx")).toBeInTheDocument();
    });

    it("deve usar args.path como fallback quando filePath ausente", () => {
      const step = makeStep({
        args: {
          path: "/Users/dev/src/utils/helpers.ts",
          oldString: "x",
          newString: "y",
        },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.getByText("src/utils/helpers.ts")).toBeInTheDocument();
    });

    it("deve priorizar args.filePath sobre args.path", () => {
      const step = makeStep({
        args: {
          filePath: "/src/primary.ts",
          path: "/src/secondary.ts",
          oldString: "a",
          newString: "b",
        },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.getByText("src/primary.ts")).toBeInTheDocument();
      expect(screen.queryByText("src/secondary.ts")).not.toBeInTheDocument();
    });

    it("deve renderizar ícone FilePen quando filePath existe", () => {
      const step = makeStep({
        args: { filePath: "/src/index.ts", oldString: "a", newString: "b" },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.getByTestId("icon-file-pen")).toBeInTheDocument();
    });

    it("não deve renderizar header de arquivo quando filePath e path estão ausentes", () => {
      const step = makeStep({
        args: { oldString: "a", newString: "b" },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.queryByTestId("icon-file-pen")).not.toBeInTheDocument();
    });
  });

  // ── oldString/newString camelCase e snake_case ──

  describe("extração oldString/newString (camelCase e snake_case)", () => {
    it("deve usar args.oldString (camelCase)", () => {
      const step = makeStep({
        args: {
          filePath: "/src/a.ts",
          oldString: "const old = 1;",
          newString: "const new_ = 2;",
        },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.getByText("Removido")).toBeInTheDocument();
      expect(screen.getByText("const old = 1;")).toBeInTheDocument();
    });

    it("deve usar args.old_string (snake_case) como fallback", () => {
      const step = makeStep({
        args: {
          filePath: "/src/a.ts",
          old_string: "const snake = true;",
          new_string: "const snake = false;",
        },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.getByText("const snake = true;")).toBeInTheDocument();
      expect(screen.getByText("const snake = false;")).toBeInTheDocument();
    });

    it("deve usar args.new_string (snake_case) como fallback", () => {
      const step = makeStep({
        args: {
          filePath: "/src/a.ts",
          old_string: "old",
          new_string: "new value here",
        },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.getByText("Adicionado")).toBeInTheDocument();
      expect(screen.getByText("new value here")).toBeInTheDocument();
    });
  });

  // ── Badge replaceAll ──

  describe("badge replaceAll", () => {
    it("deve renderizar badge 'replaceAll' quando replaceAll é true", () => {
      const step = makeStep({
        args: {
          filePath: "/src/a.ts",
          oldString: "a",
          newString: "b",
          replaceAll: true,
        },
      });

      render(<FileEditStepContent step={step} />);

      const badge = screen.getByTestId("ds-badge");
      expect(badge).toBeInTheDocument();
      expect(badge.textContent).toBe("replaceAll");
    });

    it("não deve renderizar badge quando replaceAll é false", () => {
      const step = makeStep({
        args: {
          filePath: "/src/a.ts",
          oldString: "a",
          newString: "b",
          replaceAll: false,
        },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.queryByTestId("ds-badge")).not.toBeInTheDocument();
    });

    it("não deve renderizar badge quando replaceAll é undefined", () => {
      const step = makeStep({
        args: { filePath: "/src/a.ts", oldString: "a", newString: "b" },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.queryByTestId("ds-badge")).not.toBeInTheDocument();
    });
  });

  // ── Renderização independente de hasOld/hasNew ──

  describe("renderização independente de hasOld e hasNew", () => {
    it("deve renderizar apenas bloco 'Removido' quando só oldString é fornecido", () => {
      const step = makeStep({
        args: { filePath: "/src/a.ts", oldString: "dead code" },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.getByText("Removido")).toBeInTheDocument();
      expect(screen.queryByText("Adicionado")).not.toBeInTheDocument();
    });

    it("deve renderizar apenas bloco 'Adicionado' quando só newString é fornecido", () => {
      const step = makeStep({
        args: { filePath: "/src/a.ts", newString: "new import" },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.queryByText("Removido")).not.toBeInTheDocument();
      expect(screen.getByText("Adicionado")).toBeInTheDocument();
    });

    it("deve renderizar ambos os blocos quando oldString e newString são fornecidos", () => {
      const step = makeStep({
        args: {
          filePath: "/src/a.ts",
          oldString: "const a = 1;",
          newString: "const a = 2;",
        },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.getByText("Removido")).toBeInTheDocument();
      expect(screen.getByText("Adicionado")).toBeInTheDocument();
    });

    it("não deve renderizar 'Removido' quando oldString é apenas whitespace", () => {
      const step = makeStep({
        args: { filePath: "/src/a.ts", oldString: "   ", newString: "code" },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.queryByText("Removido")).not.toBeInTheDocument();
      expect(screen.getByText("Adicionado")).toBeInTheDocument();
    });

    it("não deve renderizar 'Adicionado' quando newString é string vazia", () => {
      const step = makeStep({
        args: { filePath: "/src/a.ts", oldString: "remove me", newString: "" },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.getByText("Removido")).toBeInTheDocument();
      expect(screen.queryByText("Adicionado")).not.toBeInTheDocument();
    });
  });

  // ── Truncamento + show/hide ──

  describe("truncamento e expand/collapse", () => {
    it("não deve mostrar botão expandir quando código cabe em 8 linhas", () => {
      const step = makeStep({
        args: {
          filePath: "/src/a.ts",
          oldString: makeCode(5),
          newString: makeCode(3),
        },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.queryByText("ver código completo")).not.toBeInTheDocument();
    });

    it("deve mostrar botão 'ver código completo' quando código excede 8 linhas", () => {
      const step = makeStep({
        args: {
          filePath: "/src/a.ts",
          oldString: makeCode(15),
          newString: makeCode(3),
        },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.getByText("ver código completo")).toBeInTheDocument();
    });

    it("deve expandir código ao clicar 'ver código completo' e mostrar 'ver menos' quando conteúdo é grande", () => {
      // Precisa de >999 linhas pra que truncateCode(code, 999) retorne truncated=true
      // Com <999 linhas, showFull desabilita truncamento e o botão 'ver menos' não aparece
      // Testamos com código enorme pra cobrir o fluxo completo
      const hugeCode = makeCode(1100);
      const step = makeStep({
        args: {
          filePath: "/src/a.ts",
          oldString: hugeCode,
          newString: "short",
        },
      });

      render(<FileEditStepContent step={step} />);

      fireEvent.click(screen.getByText("ver código completo"));

      expect(screen.getByText("ver menos")).toBeInTheDocument();
      expect(
        screen.queryByText("ver código completo"),
      ).not.toBeInTheDocument();
    });

    it("deve colapsar código ao clicar 'ver menos'", () => {
      const step = makeStep({
        args: {
          filePath: "/src/a.ts",
          oldString: makeCode(1100),
          newString: "x",
        },
      });

      render(<FileEditStepContent step={step} />);

      fireEvent.click(screen.getByText("ver código completo"));
      fireEvent.click(screen.getByText("ver menos"));

      expect(screen.getByText("ver código completo")).toBeInTheDocument();
    });

    it("não deve mostrar 'ver menos' quando código expandido cabe em 999 linhas", () => {
      // Com 15 linhas, showFull→truncateCode(code,999) retorna truncated=false
      // Logo o botão 'ver menos' NÃO aparece (comportamento intencional do componente)
      const step = makeStep({
        args: {
          filePath: "/src/a.ts",
          oldString: makeCode(15),
          newString: "short",
        },
      });

      render(<FileEditStepContent step={step} />);

      fireEvent.click(screen.getByText("ver código completo"));

      expect(screen.queryByText("ver menos")).not.toBeInTheDocument();
      expect(
        screen.queryByText("ver código completo"),
      ).not.toBeInTheDocument();
    });

    it("deve mostrar expand quando apenas newString é longo", () => {
      const step = makeStep({
        args: {
          filePath: "/src/a.ts",
          oldString: "short",
          newString: makeCode(20),
        },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.getByText("ver código completo")).toBeInTheDocument();
    });
  });

  // ── step.result ──

  describe("exibição de resultado", () => {
    it("deve renderizar resultado com ícone de sucesso", () => {
      const step = makeStep({
        args: { filePath: "/src/a.ts", oldString: "a", newString: "b" },
        result: "Successfully edited file",
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.getByTestId("icon-check-circle")).toBeInTheDocument();
      expect(
        screen.getByText("Successfully edited file"),
      ).toBeInTheDocument();
    });

    it("não deve renderizar resultado quando step.result é undefined", () => {
      const step = makeStep({
        args: { filePath: "/src/a.ts", oldString: "a", newString: "b" },
      });

      render(<FileEditStepContent step={step} />);

      expect(
        screen.queryByTestId("icon-check-circle"),
      ).not.toBeInTheDocument();
    });
  });

  // ── step.error ──

  describe("exibição de erro", () => {
    it("deve renderizar ToolErrorBlock quando step.error existe", () => {
      const step = makeStep({
        args: { filePath: "/src/a.ts", oldString: "a", newString: "b" },
        error: "File not found",
      });

      render(<FileEditStepContent step={step} />);

      const errorBlock = screen.getByTestId("tool-error-block");
      expect(errorBlock).toBeInTheDocument();
      expect(errorBlock.textContent).toBe("File not found");
    });

    it("não deve renderizar ToolErrorBlock quando step.error é undefined", () => {
      const step = makeStep({
        args: { filePath: "/src/a.ts", oldString: "a", newString: "b" },
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.queryByTestId("tool-error-block")).not.toBeInTheDocument();
    });

    it("deve renderizar resultado e erro simultaneamente", () => {
      const step = makeStep({
        args: { filePath: "/src/a.ts", oldString: "a", newString: "b" },
        result: "partial write",
        error: "disk full",
      });

      render(<FileEditStepContent step={step} />);

      expect(screen.getByText("partial write")).toBeInTheDocument();
      expect(screen.getByTestId("tool-error-block")).toBeInTheDocument();
    });
  });

  // ── Edge case: sem filePath ──

  describe("edge case sem filePath", () => {
    it("não deve renderizar header de arquivo quando nem filePath nem path existem", () => {
      const step = makeStep({
        args: { oldString: "a", newString: "b" },
      });

      const { container } = render(<FileEditStepContent step={step} />);

      expect(screen.queryByTestId("icon-file-pen")).not.toBeInTheDocument();
      // Blocos diff ainda devem renderizar
      expect(screen.getByText("Removido")).toBeInTheDocument();
      expect(screen.getByText("Adicionado")).toBeInTheDocument();
    });

    it("não deve renderizar badge replaceAll quando filePath ausente", () => {
      const step = makeStep({
        args: { oldString: "a", newString: "b", replaceAll: true },
      });

      render(<FileEditStepContent step={step} />);

      // Badge é filho do div de filePath, que não renderiza
      expect(screen.queryByTestId("ds-badge")).not.toBeInTheDocument();
    });
  });
});
