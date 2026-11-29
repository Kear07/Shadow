/**
 * Testes unitários para tool-details/helpers.ts — funções de parsing de tool steps.
 */
import { describe, it, expect, vi } from "vitest";

// Mock utils antes do import
vi.mock("../../utils", () => ({
  normalizeToolName: (name: string) => name.replace(/^(tool_|mcp__|skill_)/, ""),
  getToolSummary: (_name: string, args?: Record<string, unknown>) =>
    (args?.filePath as string) || null,
  actionLabels: {
    bash: "Terminal",
    read: "Ler arquivo",
    write: "Escrever",
    question: "Pergunta",
  } as Record<string, string>,
  SUBAGENT_TOOLS: new Set(["task"]),
}));

import {
  extractFileName,
  extractRelativePath,
  truncateCode,
  isTaskTool,
  isInvokeTool,
  getShortLabel,
  getStepDescription,
} from "../helpers";
import type { ToolStep } from "@shadow/shared";

// ─── extractFileName ──────────────────────────────────────────

describe("extractFileName", () => {
  it("deve extrair nome do arquivo de path completo", () => {
    expect(extractFileName("/home/user/project/src/main.ts")).toBe("main.ts");
  });

  it("deve retornar o próprio nome se não tem barra", () => {
    expect(extractFileName("file.txt")).toBe("file.txt");
  });
});

// ─── extractRelativePath ──────────────────────────────────────

describe("extractRelativePath", () => {
  it("deve extrair path relativo a partir de /src/", () => {
    expect(extractRelativePath("/Users/me/proj/src/components/App.tsx")).toBe(
      "src/components/App.tsx",
    );
  });

  it("deve extrair path relativo a partir de /apps/", () => {
    expect(extractRelativePath("/Users/me/proj/apps/web/index.ts")).toBe(
      "apps/web/index.ts",
    );
  });

  it("deve extrair path relativo a partir de /packages/", () => {
    expect(extractRelativePath("/root/packages/shared/types.ts")).toBe(
      "packages/shared/types.ts",
    );
  });

  it("deve extrair path relativo a partir de /lib/", () => {
    // O regex captura desde a última ocorrência de /lib/ — slice(idx+1) mantém o marker
    expect(extractRelativePath("/root/lib/utils.ts")).toBe("lib/utils.ts");
  });

  it("deve usar fallback com últimos 3 segmentos para paths desconhecidos", () => {
    expect(extractRelativePath("/a/b/c/d/e.ts")).toBe(".../c/d/e.ts");
  });

  it("deve retornar path curto como está", () => {
    expect(extractRelativePath("a/b/c")).toBe("a/b/c");
  });
});

// ─── truncateCode ─────────────────────────────────────────────

describe("truncateCode", () => {
  it("deve retornar código inteiro quando menor que maxLines", () => {
    const code = "line1\nline2\nline3";
    expect(truncateCode(code, 5)).toEqual({ text: code, truncated: false });
  });

  it("deve truncar quando excede maxLines", () => {
    const code = Array.from({ length: 20 }, (_, i) => `line${i}`).join("\n");
    const result = truncateCode(code, 5);
    expect(result.truncated).toBe(true);
    expect(result.text.split("\n").length).toBe(5);
  });

  it("deve normalizar \\r\\n para \\n", () => {
    const code = "a\r\nb\r\nc";
    // truncateCode with maxLines > actual lines should not truncate
    const result = truncateCode(code, 10);
    expect(result.truncated).toBe(false);
    // The content is the same (replace happens during split)
    expect(result.text.split("\n").length).toBe(3);
  });

  it("deve usar default de 8 linhas", () => {
    const code = Array.from({ length: 10 }, (_, i) => `l${i}`).join("\n");
    const result = truncateCode(code);
    expect(result.truncated).toBe(true);
    expect(result.text.split("\n").length).toBe(8);
  });
});

// ─── isTaskTool ───────────────────────────────────────────────

describe("isTaskTool", () => {
  it("deve retornar true para tool que está em SUBAGENT_TOOLS", () => {
    expect(isTaskTool({ toolName: "task", status: "completed" } as ToolStep)).toBe(true);
  });

  it("deve retornar false para invoke (tem renderer próprio)", () => {
    expect(isTaskTool({ toolName: "invoke", status: "completed" } as ToolStep)).toBe(false);
  });

  it("deve retornar true quando args tem prompt + subagent_type", () => {
    const step = {
      toolName: "custom_tool",
      status: "completed",
      args: { prompt: "do something", subagent_type: "general" },
    } as unknown as ToolStep;
    expect(isTaskTool(step)).toBe(true);
  });

  it("deve retornar false para tool normal", () => {
    expect(isTaskTool({ toolName: "bash", status: "completed" } as ToolStep)).toBe(false);
  });
});

// ─── isInvokeTool ─────────────────────────────────────────────

describe("isInvokeTool", () => {
  it("deve retornar true para 'invoke'", () => {
    expect(isInvokeTool({ toolName: "invoke", status: "completed" } as ToolStep)).toBe(true);
  });

  it("deve retornar false para outro tool", () => {
    expect(isInvokeTool({ toolName: "bash", status: "completed" } as ToolStep)).toBe(false);
  });
});

// ─── getShortLabel ────────────────────────────────────────────

describe("getShortLabel", () => {
  it("deve retornar description para invoke", () => {
    const step = {
      toolName: "invoke",
      status: "completed",
      args: { description: "Run analysis" },
    } as unknown as ToolStep;
    expect(getShortLabel(step)).toBe("Run analysis");
  });

  it("deve retornar 'invoke' quando invoke sem description", () => {
    const step = { toolName: "invoke", status: "completed" } as ToolStep;
    expect(getShortLabel(step)).toBe("invoke");
  });

  it("deve retornar description para task", () => {
    const step = {
      toolName: "task",
      status: "completed",
      args: { description: "Explore code" },
    } as unknown as ToolStep;
    expect(getShortLabel(step)).toBe("Explore code");
  });

  it("deve retornar 'pergunta' para question", () => {
    const step = { toolName: "question", status: "completed" } as ToolStep;
    expect(getShortLabel(step)).toBe("pergunta");
  });

  it("deve retornar actionLabel quando disponível", () => {
    const step = { toolName: "bash", status: "completed" } as ToolStep;
    expect(getShortLabel(step)).toBe("Terminal");
  });

  it("deve retornar nome normalizado quando sem label", () => {
    const step = { toolName: "mcp__custom_tool", status: "completed" } as ToolStep;
    expect(getShortLabel(step)).toBe("custom_tool");
  });
});

// ─── getStepDescription ───────────────────────────────────────

describe("getStepDescription", () => {
  it("deve retornar summary do getToolSummary", () => {
    const step = {
      toolName: "read",
      status: "completed",
      args: { filePath: "/src/main.ts" },
    } as unknown as ToolStep;
    expect(getStepDescription(step)).toBe("/src/main.ts");
  });

  it("deve retornar null quando sem args", () => {
    const step = { toolName: "bash", status: "completed" } as ToolStep;
    expect(getStepDescription(step)).toBeNull();
  });
});
