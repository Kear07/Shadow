/**
 * Design System compliance tests — verifies that tool-details components
 * use semantic theme tokens instead of hardcoded colors.
 *
 * Scenarios covered:
 * - BashStepContent uses bg-code-block, bg-code-subtle, text-primary, border-border
 * - SQLStepContent uses bg-code-block, bg-code-subtle, text-info, border-border
 * - WebFetchStepContent uses text-info, bg-success, border-success
 * - ViewStepContent uses text-info
 * - IntentStepContent uses text-purple
 * - AgentStepContent uses text-info
 * - No component uses hardcoded colors (#hex, zinc, emerald, blue-400, etc.)
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import type { ToolStep } from "@shadow/shared";

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock("../../utils", () => ({
  normalizeToolName: (name: string) => name.toLowerCase(),
  TERMINAL_TOOLS: new Set(["bash"]),
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ToolResultToggle: ({ children, size, label }: { children: ReactNode; size?: string; label?: string }) => (
    <div data-testid="tool-result-toggle" data-size={size} data-label={label}>{children}</div>
  ),
  ToolErrorBlock: ({ children }: { children: ReactNode }) => (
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

/** Collects all CSS classes from every element in the container */
function collectAllClasses(container: HTMLElement): string {
  const allElements = container.querySelectorAll("*");
  const classes: string[] = [];
  allElements.forEach((el) => {
    if (el.className && typeof el.className === "string") {
      classes.push(...el.className.split(/\s+/));
    }
  });
  return classes.join(" ");
}

/** Regex to detect hardcoded colors that should be semantic tokens */
const HARDCODED_COLOR_PATTERN = /\b(bg|text|border)-\[#[\da-f]+\]|\b(bg|text|border)-(zinc|emerald|blue-\d|amber-\d|purple-\d)/i;

// ═══════════════════════════════════════════════════════════════════════════════
// BashStepContent — DS Compliance
// ═══════════════════════════════════════════════════════════════════════════════

import { BashStepContent } from "../BashStepContent";

describe("BashStepContent — tokens semânticos do DS", () => {
  it("deve usar bg-code-block no bloco de terminal", () => {
    const { container } = render(
      <BashStepContent step={makeStep({ args: { command: "ls" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("bg-code-block");
  });

  it("deve usar bg-code-subtle no header do terminal", () => {
    const { container } = render(
      <BashStepContent step={makeStep({ args: { command: "ls" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("bg-code-subtle");
  });

  it("deve usar border-border em vez de cores hex", () => {
    const { container } = render(
      <BashStepContent step={makeStep({ args: { command: "ls" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("border-border");
  });

  it("deve usar text-primary no $ prefix", () => {
    const { container } = render(
      <BashStepContent step={makeStep({ args: { command: "ls" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("text-primary/60");
  });

  it("deve usar text-primary no cursor pulsante", () => {
    const { container } = render(
      <BashStepContent step={makeStep({ status: "running", args: { command: "sleep" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("bg-primary/70");
  });

  it("deve usar text-foreground no texto do comando", () => {
    const { container } = render(
      <BashStepContent step={makeStep({ args: { command: "ls" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("text-foreground/80");
  });

  it("deve usar text-muted-foreground no output", () => {
    const { container } = render(
      <BashStepContent step={makeStep({ args: { command: "ls" }, result: "output" })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("text-muted-foreground");
  });

  it("NÃO deve usar cores hardcoded", () => {
    const { container } = render(
      <BashStepContent step={makeStep({ args: { command: "ls" }, result: "out" })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).not.toMatch(HARDCODED_COLOR_PATTERN);
  });

  it("NÃO deve usar cores hardcoded com args JSON fallback", () => {
    const { container } = render(
      <BashStepContent step={makeStep({ args: { foo: "bar" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).not.toMatch(HARDCODED_COLOR_PATTERN);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// SQLStepContent — DS Compliance
// ═══════════════════════════════════════════════════════════════════════════════

import { SQLStepContent } from "../SQLStepContent";

describe("SQLStepContent — tokens semânticos do DS", () => {
  it("deve usar bg-code-block no bloco de query", () => {
    const { container } = render(
      <SQLStepContent step={makeStep({ toolName: "sql", args: { query: "SELECT 1" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("bg-code-block");
  });

  it("deve usar bg-code-subtle no header", () => {
    const { container } = render(
      <SQLStepContent step={makeStep({ toolName: "sql", args: { query: "SELECT 1" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("bg-code-subtle");
  });

  it("deve usar text-info na query", () => {
    const { container } = render(
      <SQLStepContent step={makeStep({ toolName: "sql", args: { query: "SELECT 1" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("text-info/70");
  });

  it("deve usar text-info no ícone de database", () => {
    const { container } = render(
      <SQLStepContent step={makeStep({ toolName: "sql", args: { query: "SELECT 1", database: "db" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("text-info/50");
  });

  it("NÃO deve usar cores hardcoded", () => {
    const { container } = render(
      <SQLStepContent step={makeStep({ toolName: "sql", args: { query: "SELECT 1", database: "db" }, result: "1" })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).not.toMatch(HARDCODED_COLOR_PATTERN);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// WebFetchStepContent — DS Compliance
// ═══════════════════════════════════════════════════════════════════════════════

import { WebFetchStepContent } from "../WebFetchStepContent";

describe("WebFetchStepContent — tokens semânticos do DS", () => {
  it("deve usar text-info no ícone globe e no link", () => {
    const { container } = render(
      <WebFetchStepContent step={makeStep({ toolName: "web_fetch", args: { url: "https://example.com" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("text-info/60");
    expect(allClasses).toContain("text-info/70");
  });

  it("deve usar bg-success/text-success no badge 200 OK", () => {
    const { container } = render(
      <WebFetchStepContent step={makeStep({ toolName: "web_fetch", args: { url: "https://a.com" }, result: "ok" })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("bg-success/10");
    expect(allClasses).toContain("text-success");
    expect(allClasses).toContain("border-success/20");
  });

  it("NÃO deve usar cores hardcoded", () => {
    const { container } = render(
      <WebFetchStepContent step={makeStep({ toolName: "web_fetch", args: { url: "https://a.com" }, result: "ok" })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).not.toMatch(HARDCODED_COLOR_PATTERN);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// ViewStepContent — DS Compliance
// ═══════════════════════════════════════════════════════════════════════════════

import { ViewStepContent } from "../ViewStepContent";

describe("ViewStepContent — tokens semânticos do DS", () => {
  it("deve usar text-info no ícone de arquivo", () => {
    const { container } = render(
      <ViewStepContent step={makeStep({ toolName: "view", args: { file_path: "/a.ts" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("text-info/60");
  });

  it("NÃO deve usar cores hardcoded", () => {
    const { container } = render(
      <ViewStepContent step={makeStep({ toolName: "view", args: { file_path: "/a.ts" }, result: "code" })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).not.toMatch(HARDCODED_COLOR_PATTERN);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// IntentStepContent — DS Compliance
// ═══════════════════════════════════════════════════════════════════════════════

import { IntentStepContent } from "../IntentStepContent";

describe("IntentStepContent — tokens semânticos do DS", () => {
  it("deve usar text-purple no ícone crosshair", () => {
    const { container } = render(
      <IntentStepContent step={makeStep({ toolName: "report_intent", args: { intent: "test" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("text-purple/50");
  });

  it("NÃO deve usar cores hardcoded", () => {
    const { container } = render(
      <IntentStepContent step={makeStep({ toolName: "report_intent", args: { intent: "test" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).not.toMatch(HARDCODED_COLOR_PATTERN);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// AgentStepContent — DS Compliance
// ═══════════════════════════════════════════════════════════════════════════════

import { AgentStepContent } from "../AgentStepContent";

describe("AgentStepContent — tokens semânticos do DS", () => {
  it("deve usar text-info no ícone de agent", () => {
    const { container } = render(
      <AgentStepContent step={makeStep({ toolName: "read_agent", args: { name: "a" } })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).toContain("text-info/60");
  });

  it("NÃO deve usar cores hardcoded", () => {
    const { container } = render(
      <AgentStepContent step={makeStep({ toolName: "read_agent", args: { name: "a" }, result: "data" })} />,
    );
    const allClasses = collectAllClasses(container);
    expect(allClasses).not.toMatch(HARDCODED_COLOR_PATTERN);
  });
});
