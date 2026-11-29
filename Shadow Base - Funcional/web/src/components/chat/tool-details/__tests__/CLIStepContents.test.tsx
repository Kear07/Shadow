import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ToolStep } from "@shadow/shared";

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock("../../utils", () => ({
  normalizeToolName: (name: string) => name.toLowerCase(),
  TERMINAL_TOOLS: new Set(["bash"]),
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ToolResultToggle: ({ children, size, label }: { children: React.ReactNode; size?: string; label?: string }) => (
    <div data-testid="tool-result-toggle" data-size={size} data-label={label}>{children}</div>
  ),
  ToolErrorBlock: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="tool-error-block">{children}</div>
  ),
}));

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeStep(overrides: Partial<ToolStep> = {}): ToolStep {
  return {
    id: "step-1",
    toolName: "bash",
    status: "completed",
    ...overrides,
  } as ToolStep;
}

// ═══════════════════════════════════════════════════════════════════════════════
// BashStepContent
// ═══════════════════════════════════════════════════════════════════════════════

import { BashStepContent } from "../BashStepContent";

describe("BashStepContent", () => {
  it("renderiza comando bash com $ prefix", () => {
    render(<BashStepContent step={makeStep({ args: { command: "ls -la" } })} />);
    expect(screen.getByText("ls -la")).toBeTruthy();
    expect(screen.getByText("$")).toBeTruthy();
  });

  it("renderiza descrição quando fornecida", () => {
    render(<BashStepContent step={makeStep({ args: { command: "npm test", description: "Run tests" } })} />);
    expect(screen.getByText("Run tests")).toBeInTheDocument();
  });

  it("mostra cursor piscando quando running", () => {
    const { container } = render(
      <BashStepContent step={makeStep({ status: "running", args: { command: "sleep 10" } })} />,
    );
    expect(container.querySelector(".animate-pulse")).toBeTruthy();
  });

  it("não mostra cursor quando completed", () => {
    const { container } = render(
      <BashStepContent step={makeStep({ status: "completed", args: { command: "echo ok" } })} />,
    );
    expect(container.querySelector(".animate-pulse")).toBeNull();
  });

  it("renderiza output em toggle", () => {
    render(<BashStepContent step={makeStep({ args: { command: "ls" }, result: "file.txt\ndir/" })} />);
    expect(screen.getByTestId("tool-result-toggle")).toBeInTheDocument();
    expect(screen.getByText(/file\.txt/)).toBeInTheDocument();
  });

  it("renderiza erro", () => {
    render(<BashStepContent step={makeStep({ args: { command: "fail" }, error: "command not found" })} />);
    expect(screen.getByTestId("tool-error-block")).toBeInTheDocument();
    expect(screen.getByText("command not found")).toBeInTheDocument();
  });

  it("renderiza args JSON quando sem command/input", () => {
    render(<BashStepContent step={makeStep({ args: { custom_param: "value" } })} />);
    expect(screen.getByText(/custom_param/)).toBeInTheDocument();
  });

  it("trunca output longo", () => {
    const longResult = "x".repeat(4000);
    render(<BashStepContent step={makeStep({ args: { command: "cat" }, result: longResult })} />);
    expect(screen.getByText(/truncado/)).toBeInTheDocument();
  });

  it("renderiza sub-tool label (write_bash)", () => {
    render(<BashStepContent step={makeStep({ toolName: "write_bash", args: { command: "input data" } })} />);
    expect(screen.getByText("stdin")).toBeInTheDocument();
  });

  it("renderiza sub-tool label (stop_bash)", () => {
    render(<BashStepContent step={makeStep({ toolName: "stop_bash", args: { command: "kill" } })} />);
    expect(screen.getByText("stop")).toBeInTheDocument();
  });

  it("renderiza sub-tool label (list_bash)", () => {
    render(<BashStepContent step={makeStep({ toolName: "list_bash", args: { command: "ps" } })} />);
    expect(screen.getByText("processes")).toBeInTheDocument();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// ViewStepContent
// ═══════════════════════════════════════════════════════════════════════════════

import { ViewStepContent } from "../ViewStepContent";

describe("ViewStepContent", () => {
  it("renderiza file path", () => {
    render(<ViewStepContent step={makeStep({ toolName: "view", args: { file_path: "/src/main.go" } })} />);
    expect(screen.getByText("/src/main.go")).toBeInTheDocument();
  });

  it("mostra extensão do arquivo", () => {
    render(<ViewStepContent step={makeStep({ toolName: "view", args: { file_path: "/a/b.tsx" } })} />);
    expect(screen.getByText("tsx")).toBeInTheDocument();
  });

  it("mostra line range quando offset/limit fornecidos", () => {
    render(<ViewStepContent step={makeStep({ toolName: "view", args: { file_path: "/a.go", offset: 9, limit: 20 } })} />);
    expect(screen.getByText("L10–29")).toBeInTheDocument();
  });

  it("renderiza conteúdo do arquivo", () => {
    render(<ViewStepContent step={makeStep({ toolName: "view", args: { file_path: "/a.txt" }, result: "hello world" })} />);
    expect(screen.getByText("hello world")).toBeInTheDocument();
  });

  it("renderiza erro", () => {
    render(<ViewStepContent step={makeStep({ toolName: "view", error: "file not found" })} />);
    expect(screen.getByTestId("tool-error-block")).toBeInTheDocument();
  });

  it("trunca conteúdo longo", () => {
    const longContent = "x\n".repeat(3000);
    render(<ViewStepContent step={makeStep({ toolName: "view", args: { file_path: "/big.txt" }, result: longContent })} />);
    expect(screen.getByText(/truncado/)).toBeInTheDocument();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// WebFetchStepContent
// ═══════════════════════════════════════════════════════════════════════════════

import { WebFetchStepContent } from "../WebFetchStepContent";

describe("WebFetchStepContent", () => {
  it("renderiza domain como link", () => {
    render(<WebFetchStepContent step={makeStep({ toolName: "web_fetch", args: { url: "https://example.com/page" } })} />);
    expect(screen.getByText("example.com")).toBeInTheDocument();
  });

  it("mostra badge 200 OK quando completed sem erro", () => {
    render(<WebFetchStepContent step={makeStep({ toolName: "web_fetch", args: { url: "https://a.com" }, result: "content" })} />);
    expect(screen.getByText("200 OK")).toBeInTheDocument();
  });

  it("mostra format tag", () => {
    render(<WebFetchStepContent step={makeStep({ toolName: "web_fetch", args: { url: "https://a.com", format: "json" } })} />);
    expect(screen.getByText("json")).toBeInTheDocument();
  });

  it("renderiza response em toggle", () => {
    render(<WebFetchStepContent step={makeStep({ toolName: "web_fetch", args: { url: "https://a.com" }, result: '{"ok":true}' })} />);
    expect(screen.getByTestId("tool-result-toggle")).toBeInTheDocument();
  });

  it("renderiza erro", () => {
    render(<WebFetchStepContent step={makeStep({ toolName: "web_fetch", error: "timeout" })} />);
    expect(screen.getByTestId("tool-error-block")).toBeInTheDocument();
  });

  it("lida com URL inválida graciosamente", () => {
    render(<WebFetchStepContent step={makeStep({ toolName: "web_fetch", args: { url: "not-a-url" } })} />);
    expect(screen.getByText("not-a-url")).toBeInTheDocument();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// IntentStepContent
// ═══════════════════════════════════════════════════════════════════════════════

import { IntentStepContent } from "../IntentStepContent";

describe("IntentStepContent", () => {
  it("renderiza intent text em itálico", () => {
    render(<IntentStepContent step={makeStep({ toolName: "report_intent", args: { intent: "Loading skill" } })} />);
    expect(screen.getByText("Loading skill")).toBeInTheDocument();
  });

  it("aceita description como fallback", () => {
    render(<IntentStepContent step={makeStep({ toolName: "report_intent", args: { description: "Analyzing code" } })} />);
    expect(screen.getByText("Analyzing code")).toBeInTheDocument();
  });

  it("retorna null quando sem intent", () => {
    const { container } = render(<IntentStepContent step={makeStep({ toolName: "report_intent", args: {} })} />);
    expect(container.innerHTML).toBe("");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// SQLStepContent
// ═══════════════════════════════════════════════════════════════════════════════

import { SQLStepContent } from "../SQLStepContent";

describe("SQLStepContent", () => {
  it("renderiza query SQL", () => {
    render(<SQLStepContent step={makeStep({ toolName: "sql", args: { query: "SELECT * FROM users" } })} />);
    expect(screen.getByText("SELECT * FROM users")).toBeInTheDocument();
  });

  it("mostra database name quando fornecido", () => {
    render(<SQLStepContent step={makeStep({ toolName: "sql", args: { query: "SELECT 1", database: "prod_db" } })} />);
    expect(screen.getByText("prod_db")).toBeInTheDocument();
  });

  it("mostra header SQL", () => {
    render(<SQLStepContent step={makeStep({ toolName: "sql", args: { query: "SELECT 1" } })} />);
    expect(screen.getByText("SQL")).toBeInTheDocument();
  });

  it("renderiza resultado em toggle", () => {
    render(<SQLStepContent step={makeStep({ toolName: "sql", args: { query: "SELECT 1" }, result: "1\n2\n3" })} />);
    expect(screen.getByTestId("tool-result-toggle")).toBeInTheDocument();
  });

  it("renderiza erro", () => {
    render(<SQLStepContent step={makeStep({ toolName: "sql", error: "syntax error" })} />);
    expect(screen.getByTestId("tool-error-block")).toBeInTheDocument();
  });

  it("trunca query longa", () => {
    const longQuery = "SELECT " + "col, ".repeat(200);
    render(<SQLStepContent step={makeStep({ toolName: "sql", args: { query: longQuery } })} />);
    expect(screen.getByText(/…/)).toBeInTheDocument();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// AgentStepContent
// ═══════════════════════════════════════════════════════════════════════════════

import { AgentStepContent } from "../AgentStepContent";

describe("AgentStepContent", () => {
  it("renderiza nome do agent pra read_agent", () => {
    render(<AgentStepContent step={makeStep({ toolName: "read_agent", args: { name: "code-reviewer" } })} />);
    expect(screen.getByText("code-reviewer")).toBeInTheDocument();
  });

  it("renderiza label 'Listar agents' pra list_agents", () => {
    render(<AgentStepContent step={makeStep({ toolName: "list_agents" })} />);
    expect(screen.getByText("Listar agents")).toBeInTheDocument();
  });

  it("renderiza resultado em toggle", () => {
    render(<AgentStepContent step={makeStep({ toolName: "list_agents", result: "agent1\nagent2" })} />);
    expect(screen.getByTestId("tool-result-toggle")).toBeInTheDocument();
  });

  it("renderiza erro", () => {
    render(<AgentStepContent step={makeStep({ toolName: "read_agent", error: "not found" })} />);
    expect(screen.getByTestId("tool-error-block")).toBeInTheDocument();
  });

  it("fallback label quando sem nome", () => {
    render(<AgentStepContent step={makeStep({ toolName: "read_agent", args: {} })} />);
    expect(screen.getByText("Agent info")).toBeInTheDocument();
  });
});
