import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { silenceConsole } from "@/__tests__/suppress-console";

// Mock das dependências externas antes dos imports
vi.mock("@/lib/agentMarkdown", () => ({
  importAgentFromMarkdown: vi.fn(),
}));

vi.mock("@/lib/behaviorSliders", () => ({
  DEFAULT_BEHAVIOR_SLIDERS: { creativity: 50, verbosity: 50, formality: 50 },
  buildAgentMetadata: vi.fn(),
}));

import {
  isMarkdownImport,
  parseJsonAgent,
  parseMarkdownAgent,
  classifyImportError,
} from "../import-agent-utils";
import { importAgentFromMarkdown } from "@/lib/agentMarkdown";
import { buildAgentMetadata } from "@/lib/behaviorSliders";

const mockImportMd = vi.mocked(importAgentFromMarkdown);
const mockBuildMeta = vi.mocked(buildAgentMetadata);

beforeEach(() => {
  silenceConsole("error", "warn");
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ─── isMarkdownImport ────────────────────────────────────────────

describe("isMarkdownImport", () => {
  it("retorna true para arquivo com extensão .md", () => {
    expect(isMarkdownImport("agent.md", "qualquer conteúdo")).toBe(true);
  });

  it("retorna true para conteúdo que começa com frontmatter ---", () => {
    expect(isMarkdownImport("agent.json", "---\nname: Test\n---")).toBe(true);
  });

  it("retorna true para frontmatter com whitespace antes", () => {
    expect(isMarkdownImport("agent.json", "  \n---\nname: Test\n---")).toBe(true);
  });

  it("retorna false para arquivo JSON sem frontmatter", () => {
    expect(isMarkdownImport("agent.json", '{"_type": "shadow-agent-export"}')).toBe(false);
  });

  it("retorna false para conteúdo vazio com nome .json", () => {
    expect(isMarkdownImport("agent.json", "")).toBe(false);
  });

  it("retorna true para .md mesmo com conteúdo JSON", () => {
    expect(isMarkdownImport("agent.md", '{"_type": "shadow-agent-export"}')).toBe(true);
  });
});

// ─── parseJsonAgent ──────────────────────────────────────────────

describe("parseJsonAgent", () => {
  const validExport = {
    _type: "shadow-agent-export",
    agent: {
      name: "Test Agent",
      role: "helper",
      emoji: "🤖",
      behavior: "Seja útil",
    },
  };

  it("parseia export JSON válido", () => {
    const result = parseJsonAgent(JSON.stringify(validExport));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.request.name).toBe("Test Agent");
      expect(result.request.role).toBe("helper");
      expect(result.request.emoji).toBe("🤖");
      expect(result.request.behavior).toBe("Seja útil");
    }
  });

  it("retorna erro para JSON inválido (sintaxe)", () => {
    const result = parseJsonAgent("não é json {{{");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("parse-error");
      expect(result.message).toContain("formato não reconhecido");
    }
  });

  it("retorna erro quando _type não é shadow-agent-export", () => {
    const result = parseJsonAgent(JSON.stringify({ _type: "outro", agent: { name: "X" } }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("invalid-json-format");
      expect(result.message).toContain("não é um export de agente Shadow");
    }
  });

  it("retorna erro quando agent.name está ausente", () => {
    const result = parseJsonAgent(JSON.stringify({ _type: "shadow-agent-export", agent: { role: "x" } }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("invalid-json-format");
    }
  });

  it("retorna erro quando agent é null", () => {
    const result = parseJsonAgent(JSON.stringify({ _type: "shadow-agent-export", agent: null }));
    expect(result.ok).toBe(false);
  });

  it("retorna erro quando agent.name é string vazia", () => {
    const result = parseJsonAgent(
      JSON.stringify({ _type: "shadow-agent-export", agent: { name: "" } }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("invalid-json-format");
    }
  });

  it("preserva campos opcionais (tone, skillSlugs, metadata)", () => {
    const full = {
      _type: "shadow-agent-export",
      agent: {
        name: "Full Agent",
        role: "coder",
        tone: "casual",
        skillSlugs: ["git", "code-review"],
        metadata: '{"summary":"test"}',
      },
    };
    const result = parseJsonAgent(JSON.stringify(full));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.request.tone).toBe("casual");
      expect(result.request.skillSlugs).toEqual(["git", "code-review"]);
      expect(result.request.metadata).toBe('{"summary":"test"}');
    }
  });

  it("parseia JSON vazio como erro", () => {
    const result = parseJsonAgent("{}");
    expect(result.ok).toBe(false);
  });
});

// ─── parseMarkdownAgent ──────────────────────────────────────────

describe("parseMarkdownAgent", () => {
  it("chama importAgentFromMarkdown e monta CreateAgentRequest", () => {
    mockImportMd.mockReturnValue({
      name: "MD Agent",
      role: "reviewer",
      emoji: "📝",
      tone: "formal",
      behavior: "Review code",
      summary: "Code reviewer",
      sliders: { creativity: 80 },
    } as ReturnType<typeof importAgentFromMarkdown>);
    mockBuildMeta.mockReturnValue('{"summary":"Code reviewer"}');

    const req = parseMarkdownAgent("---\nname: MD Agent\n---\n# Content");

    expect(mockImportMd).toHaveBeenCalledWith("---\nname: MD Agent\n---\n# Content");
    expect(req.name).toBe("MD Agent");
    expect(req.role).toBe("reviewer");
    expect(req.metadata).toBe('{"summary":"Code reviewer"}');
  });

  it("merge sliders com defaults (parcial override)", () => {
    mockImportMd.mockReturnValue({
      name: "Agent",
      role: "test",
      summary: "",
      sliders: { creativity: 90 },
    } as unknown as ReturnType<typeof importAgentFromMarkdown>);
    mockBuildMeta.mockReturnValue("meta");

    parseMarkdownAgent("---\nname: Agent\n---");

    // buildAgentMetadata é chamado com os sliders merged
    expect(mockBuildMeta).toHaveBeenCalledWith(
      "",
      { creativity: 90, verbosity: 50, formality: 50 },
    );
  });

  it("usa string vazia quando summary é undefined", () => {
    mockImportMd.mockReturnValue({
      name: "Agent",
      role: "test",
      summary: undefined,
      sliders: {},
    } as unknown as ReturnType<typeof importAgentFromMarkdown>);
    mockBuildMeta.mockReturnValue("");

    parseMarkdownAgent("---\nname: Agent\n---");

    expect(mockBuildMeta).toHaveBeenCalledWith("", expect.any(Object));
  });

  it("metadata undefined quando buildAgentMetadata retorna falsy", () => {
    mockImportMd.mockReturnValue({
      name: "Agent",
      role: "test",
      summary: "",
      sliders: {},
    } as unknown as ReturnType<typeof importAgentFromMarkdown>);
    mockBuildMeta.mockReturnValue("");

    const req = parseMarkdownAgent("---\nname: Agent\n---");
    expect(req.metadata).toBeUndefined();
  });
});

// ─── classifyImportError ─────────────────────────────────────────

describe("classifyImportError", () => {
  it("retorna mensagem de formato para SyntaxError", () => {
    expect(classifyImportError(new SyntaxError("Unexpected token"))).toBe(
      "Arquivo inválido — formato não reconhecido",
    );
  });

  it("retorna mensagem genérica para TypeError", () => {
    expect(classifyImportError(new TypeError("Cannot read property"))).toBe(
      "Falha ao importar agente",
    );
  });

  it("retorna mensagem genérica para Error genérico", () => {
    expect(classifyImportError(new Error("network failure"))).toBe(
      "Falha ao importar agente",
    );
  });

  it("retorna mensagem genérica para valor não-Error", () => {
    expect(classifyImportError("string error")).toBe("Falha ao importar agente");
    expect(classifyImportError(null)).toBe("Falha ao importar agente");
    expect(classifyImportError(undefined)).toBe("Falha ao importar agente");
  });
});
