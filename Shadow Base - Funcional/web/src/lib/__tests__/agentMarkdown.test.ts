/**
 * @vitest-environment happy-dom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  exportAgentToMarkdown,
  importAgentFromMarkdown,
  downloadAgentAsMarkdown,
} from "../agentMarkdown";
import { DEFAULT_BEHAVIOR_SLIDERS } from "@shadow/shared";

// ─── exportAgentToMarkdown ──────────────────────────────────────────────────

describe("exportAgentToMarkdown", () => {
  it("gera frontmatter YAML com campos obrigatórios", () => {
    const md = exportAgentToMarkdown({
      name: "Meu Agente",
      role: "Dev Backend",
      summary: "Ajuda com Kotlin",
    });

    expect(md).toContain("---");
    expect(md).toContain('name: "Meu Agente"');
    expect(md).toContain('role: "Dev Backend"');
    expect(md).toContain("summary: >");
    expect(md).toContain("  Ajuda com Kotlin");
  });

  it("inclui emoji e avatar quando presentes", () => {
    const md = exportAgentToMarkdown({
      name: "Bot",
      role: "SRE",
      summary: "Monitora",
      emoji: "🤖",
      avatar: "/images/agents/06-sre.png",
    });

    expect(md).toContain('emoji: "🤖"');
    expect(md).toContain('avatar: "06-sre.png"');
  });

  it("strip /images/agents/ prefix do avatar", () => {
    const md = exportAgentToMarkdown({
      name: "Bot",
      role: "Dev",
      summary: "Ajuda",
      avatar: "/images/agents/custom.png",
    });

    expect(md).toContain('avatar: "custom.png"');
    expect(md).not.toContain("/images/agents/");
  });

  it("omite tone quando é o default (equilibrado)", () => {
    const md = exportAgentToMarkdown({
      name: "Bot",
      role: "Dev",
      summary: "Ajuda",
      tone: "equilibrado",
    });

    expect(md).not.toContain("tone:");
  });

  it("inclui tone quando não é o default", () => {
    const md = exportAgentToMarkdown({
      name: "Bot",
      role: "Dev",
      summary: "Ajuda",
      tone: "formal",
    });

    expect(md).toContain('tone: "formal"');
  });

  it("inclui skillSlugs como lista YAML", () => {
    const md = exportAgentToMarkdown({
      name: "Bot",
      role: "Dev",
      summary: "Ajuda",
      skillSlugs: ["code-review", "testing"],
    });

    expect(md).toContain("skillSlugs:");
    expect(md).toContain("  - code-review");
    expect(md).toContain("  - testing");
  });

  it("omite memoryPolicy quando é o default (full)", () => {
    const md = exportAgentToMarkdown({
      name: "Bot",
      role: "Dev",
      summary: "Ajuda",
      memoryPolicy: "full",
    });

    expect(md).not.toContain("memoryPolicy:");
  });

  it("inclui memoryPolicy quando não é o default", () => {
    const md = exportAgentToMarkdown({
      name: "Bot",
      role: "Dev",
      summary: "Ajuda",
      memoryPolicy: "none",
    });

    expect(md).toContain('memoryPolicy: "none"');
  });

  it("inclui apenas sliders com valores não-default", () => {
    const md = exportAgentToMarkdown({
      name: "Bot",
      role: "Dev",
      summary: "Ajuda",
      sliders: {
        ...DEFAULT_BEHAVIOR_SLIDERS,
        critical_rigor: 5,
        frankness: 1,
      },
    });

    expect(md).toContain("sliders:");
    expect(md).toContain("  critical_rigor: 5");
    expect(md).toContain("  frankness: 1");
    // Não deve incluir sliders com valor default
    expect(md).not.toContain("  analysis_depth:");
  });

  it("inclui behavior como corpo após frontmatter", () => {
    const md = exportAgentToMarkdown({
      name: "Bot",
      role: "Dev",
      summary: "Ajuda",
      behavior: "## Objetivo\nFazer coisas legais",
    });

    const parts = md.split("---");
    const body = parts[2]; // after closing ---
    expect(body).toContain("## Objetivo");
    expect(body).toContain("Fazer coisas legais");
  });
});

// ─── importAgentFromMarkdown ────────────────────────────────────────────────

describe("importAgentFromMarkdown", () => {
  it("parseia frontmatter com campos obrigatórios", () => {
    const md = [
      "---",
      'name: "Test Agent"',
      'role: "Dev"',
      "summary: >",
      "  Helps with code",
      "---",
    ].join("\n");

    const data = importAgentFromMarkdown(md);
    expect(data.name).toBe("Test Agent");
    expect(data.role).toBe("Dev");
    expect(data.summary).toBe("Helps with code");
  });

  it("parseia emoji, avatar, tone, memoryPolicy", () => {
    const md = [
      "---",
      'name: "Bot"',
      'role: "SRE"',
      'emoji: "🤖"',
      'avatar: "06-sre.png"',
      'tone: "formal"',
      'memoryPolicy: "recent"',
      "summary: >",
      "  Monitors",
      "---",
    ].join("\n");

    const data = importAgentFromMarkdown(md);
    expect(data.emoji).toBe("🤖");
    expect(data.avatar).toBe("/images/agents/06-sre.png");
    expect(data.tone).toBe("formal");
    expect(data.memoryPolicy).toBe("recent");
  });

  it("parseia skillSlugs", () => {
    const md = [
      "---",
      'name: "Bot"',
      'role: "Dev"',
      "summary: >",
      "  Helps",
      "skillSlugs:",
      "  - code-review",
      "  - testing",
      "---",
    ].join("\n");

    const data = importAgentFromMarkdown(md);
    expect(data.skillSlugs).toEqual(["code-review", "testing"]);
  });

  it("parseia sliders", () => {
    const md = [
      "---",
      'name: "Bot"',
      'role: "Dev"',
      "summary: >",
      "  Helps",
      "sliders:",
      "  critical_rigor: 5",
      "  frankness: 1",
      "---",
    ].join("\n");

    const data = importAgentFromMarkdown(md);
    expect(data.sliders).toEqual({ critical_rigor: 5, frankness: 1 });
  });

  it("parseia behavior do corpo", () => {
    const md = [
      "---",
      'name: "Bot"',
      'role: "Dev"',
      "summary: >",
      "  Helps",
      "---",
      "",
      "## Objetivo",
      "Fazer coisas legais",
    ].join("\n");

    const data = importAgentFromMarkdown(md);
    expect(data.behavior).toContain("## Objetivo");
    expect(data.behavior).toContain("Fazer coisas legais");
  });

  it("lança erro sem frontmatter", () => {
    expect(() => importAgentFromMarkdown("no frontmatter")).toThrow(
      "falta frontmatter YAML",
    );
  });

  it("lança erro sem campo role", () => {
    const md = ['---', 'name: "Bot"', "summary: >", "  x", "---"].join("\n");
    expect(() => importAgentFromMarkdown(md)).toThrow("role");
  });
});

// ─── roundtrip (export → import) ────────────────────────────────────────────

describe("roundtrip export → import", () => {
  it("export seguido de import preserva todos os campos", () => {
    const original = {
      name: "Roundtrip Agent",
      role: "Fullstack",
      emoji: "🚀",
      avatar: "/images/agents/17-fullstack-developer.png",
      tone: "casual",
      summary: "Ajuda com tudo",
      behavior: "## Objetivo\nResolver bugs",
      skillSlugs: ["kotlin-spring-boot", "php-hyperf"],
      memoryPolicy: "recent",
      sliders: { critical_rigor: 5, frankness: 1 } as Record<string, number>,
    };

    const md = exportAgentToMarkdown(original);
    const imported = importAgentFromMarkdown(md);

    expect(imported.name).toBe(original.name);
    expect(imported.role).toBe(original.role);
    expect(imported.emoji).toBe(original.emoji);
    expect(imported.avatar).toBe(original.avatar);
    expect(imported.tone).toBe(original.tone);
    expect(imported.summary).toBe(original.summary);
    expect(imported.behavior).toContain("## Objetivo");
    expect(imported.skillSlugs).toEqual(original.skillSlugs);
    expect(imported.memoryPolicy).toBe(original.memoryPolicy);
    expect(imported.sliders).toEqual(original.sliders);
  });
});

// ─── downloadAgentAsMarkdown ────────────────────────────────────────────────

describe("downloadAgentAsMarkdown", () => {
  let createURLSpy: ReturnType<typeof vi.spyOn>;
  let revokeURLSpy: ReturnType<typeof vi.spyOn>;
  let appendSpy: ReturnType<typeof vi.spyOn>;
  let removeSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    createURLSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock");
    revokeURLSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    appendSpy = vi.spyOn(document.body, "appendChild");
    removeSpy = vi.spyOn(document.body, "removeChild");
  });

  it("cria blob markdown, anexa ao DOM, clica e remove", () => {
    downloadAgentAsMarkdown({
      name: "Test Agent",
      role: "Dev",
    });

    expect(createURLSpy).toHaveBeenCalledWith(
      expect.objectContaining({ type: "text/markdown" }),
    );
    expect(appendSpy).toHaveBeenCalled();
    expect(removeSpy).toHaveBeenCalled();
    expect(revokeURLSpy).toHaveBeenCalledWith("blob:mock");
  });

  it("gera filename baseado no nome do agente", () => {
    downloadAgentAsMarkdown({ name: "Meu Agente Legal", role: "Dev" });

    const lastCall = appendSpy.mock.calls[appendSpy.mock.calls.length - 1];
    const anchor = lastCall[0] as HTMLAnchorElement;
    expect(anchor.download).toBe("agent-meu-agente-legal.md");
  });

  it("parseia metadata para incluir sliders no export", () => {
    const metadata = JSON.stringify({
      summary: "Custom summary",
      sliders: { critical_rigor: 5 },
    });

    downloadAgentAsMarkdown({
      name: "Agent",
      role: "Dev",
      metadata,
    });

    const blob = createURLSpy.mock.calls[0][0] as Blob;
    expect(blob.type).toBe("text/markdown");
  });
});
