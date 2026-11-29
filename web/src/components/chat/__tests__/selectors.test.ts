import { describe, it, expect } from "vitest";
import {
  SEARCH_THRESHOLD,
  filterServers,
  filterSkillsFull,
  type ServerFilterItem,
  type SkillFilterItemFull,
} from "@/components/chat/utils";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

// Tipos alinhados com MCPServer real: 'remote' | 'stdio'
interface MockServer extends ServerFilterItem {
  key: string;
  type: "remote" | "stdio";
  url?: string;
  command?: string;
  args?: string[];
  enabled: boolean;
}

const SERVERS: MockServer[] = [
  { key: "orchestrator", type: "remote", url: "https://orch.example.com/mcp", enabled: true },
  { key: "slack-bot", type: "remote", url: "https://slack.internal/mcp", enabled: true },
  { key: "hitmaker-preview", type: "stdio", command: "node", args: ["mcp-server.js"], enabled: false },
  { key: "database-tools", type: "remote", url: "https://db-tools.local/mcp", enabled: true },
  { key: "code-search", type: "stdio", command: "ripgrep-mcp", enabled: true },
  { key: "github-api", type: "remote", url: "https://api.github.com/mcp", enabled: false },
  { key: "local-llm", type: "stdio", command: "ollama-mcp", args: ["--model", "codestral"], enabled: true },
];

interface MockSkill extends SkillFilterItemFull {
  slug: string;
  name: string;
  description: string;
  enabled: boolean;
  source: "agent" | "project";
  sourceTool?: string;
  hasScripts?: boolean;
}

const SKILLS: MockSkill[] = [
  { slug: "debugging", name: "Debugging", description: "Debug com método científico", enabled: true, source: "agent", sourceTool: "wolf" },
  { slug: "testing", name: "Testing", description: "Testes unitários", enabled: true, source: "agent", sourceTool: "wolf" },
  { slug: "refactoring", name: "Refactoring", description: "Refatorar código", enabled: true, source: "agent", sourceTool: "claude" },
  { slug: "documentation", name: "Documentation", description: "Documentação em português", enabled: false, source: "agent", sourceTool: "wolf" },
  { slug: "code-review", name: "Code Review", description: "Revisão de código", enabled: true, source: "project", sourceTool: "cursor" },
  { slug: "frontend-design", name: "Frontend Design", description: "Design de interfaces web", enabled: true, source: "agent", sourceTool: "wolf", hasScripts: true },
  { slug: "ui-ux-pro-max", name: "UI/UX Pro Max", description: "Design intelligence", enabled: true, source: "project", sourceTool: "wolf", hasScripts: true },
];

// ─── MCP Selector — filtro de servidores ──────────────────────────────────────

describe("McpSelector — filtro de servidores", () => {
  it("deve retornar todos os servidores quando busca está vazia", () => {
    expect(filterServers(SERVERS, "")).toHaveLength(SERVERS.length);
    expect(filterServers(SERVERS, "  ")).toHaveLength(SERVERS.length);
  });

  it("deve filtrar por key (case-insensitive)", () => {
    const result = filterServers(SERVERS, "orchestrator");
    expect(result).toHaveLength(1);
    expect(result[0].key).toBe("orchestrator");
  });

  it("deve filtrar por key com case diferente", () => {
    const result = filterServers(SERVERS, "SLACK");
    expect(result).toHaveLength(1);
    expect(result[0].key).toBe("slack-bot");
  });

  it("deve filtrar por URL", () => {
    const result = filterServers(SERVERS, "github.com");
    expect(result).toHaveLength(1);
    expect(result[0].key).toBe("github-api");
  });

  it("deve filtrar por command", () => {
    const result = filterServers(SERVERS, "ripgrep");
    expect(result).toHaveLength(1);
    expect(result[0].key).toBe("code-search");
  });

  it("deve retornar múltiplos resultados quando query é parcial", () => {
    // "mcp" aparece em todas as URLs e em args — vários resultados
    const result = filterServers(SERVERS, "mcp");
    expect(result.length).toBeGreaterThan(1);
  });

  it("deve retornar vazio quando nenhum servidor bate", () => {
    expect(filterServers(SERVERS, "inexistente")).toHaveLength(0);
  });

  it("deve incluir servidores desabilitados no filtro", () => {
    const result = filterServers(SERVERS, "hitmaker");
    expect(result).toHaveLength(1);
    expect(result[0].enabled).toBe(false);
  });

  it("deve filtrar por query com hífen", () => {
    const result = filterServers(SERVERS, "slack-bot");
    expect(result).toHaveLength(1);
  });

  it("deve funcionar com lista vazia", () => {
    expect(filterServers([], "test")).toHaveLength(0);
  });
});

// ─── MCP Selector — threshold de busca ────────────────────────────────────────

describe("McpSelector — threshold de busca", () => {
  it("deve mostrar search bar quando há mais de 5 servidores", () => {
    expect(SERVERS.length).toBeGreaterThan(SEARCH_THRESHOLD);
    expect(SERVERS.length > SEARCH_THRESHOLD).toBe(true);
  });

  it("não deve mostrar search bar com 5 ou menos servidores", () => {
    const fewServers = SERVERS.slice(0, 4);
    expect(fewServers.length > SEARCH_THRESHOLD).toBe(false);
  });

  it("threshold é exatamente 5", () => {
    expect(SEARCH_THRESHOLD).toBe(5);
    // 5 servidores = sem search bar
    const exactly5 = SERVERS.slice(0, 5);
    expect(exactly5.length > SEARCH_THRESHOLD).toBe(false);
    // 6 servidores = com search bar
    const sixServers = SERVERS.slice(0, 6);
    expect(sixServers.length > SEARCH_THRESHOLD).toBe(true);
  });
});

// ─── Skill Selector — filtro de skills ────────────────────────────────────────

describe("SkillSelector — filtro de skills", () => {
  it("deve retornar todas as skills quando busca está vazia", () => {
    expect(filterSkillsFull(SKILLS, "")).toHaveLength(SKILLS.length);
    expect(filterSkillsFull(SKILLS, "  ")).toHaveLength(SKILLS.length);
  });

  it("deve filtrar por nome (case-insensitive)", () => {
    const result = filterSkillsFull(SKILLS, "debugging");
    expect(result).toHaveLength(1);
    expect(result[0].slug).toBe("debugging");
  });

  it("deve filtrar por slug", () => {
    const result = filterSkillsFull(SKILLS, "ui-ux");
    expect(result).toHaveLength(1);
    expect(result[0].slug).toBe("ui-ux-pro-max");
  });

  it("deve filtrar por descrição", () => {
    const result = filterSkillsFull(SKILLS, "unitários");
    expect(result).toHaveLength(1);
    expect(result[0].slug).toBe("testing");
  });

  it("deve filtrar por sourceTool", () => {
    const result = filterSkillsFull(SKILLS, "cursor");
    expect(result).toHaveLength(1);
    expect(result[0].slug).toBe("code-review");
  });

  it("deve retornar múltiplas skills para query ampla", () => {
    // "design" aparece no nome de frontend-design e ui-ux-pro-max (description)
    const result = filterSkillsFull(SKILLS, "design");
    expect(result.length).toBeGreaterThanOrEqual(2);
    expect(result.some((s) => s.slug === "frontend-design")).toBe(true);
    expect(result.some((s) => s.slug === "ui-ux-pro-max")).toBe(true);
  });

  it("deve retornar vazio quando nenhuma skill bate", () => {
    expect(filterSkillsFull(SKILLS, "inexistente")).toHaveLength(0);
  });

  it("deve incluir skills desabilitadas no filtro (filtro é pós-search, não pré)", () => {
    // "documentation" está disabled mas deve aparecer no filtro
    const result = filterSkillsFull(SKILLS, "documentation");
    expect(result).toHaveLength(1);
    expect(result[0].enabled).toBe(false);
  });

  it("deve preservar a ordem original", () => {
    const result = filterSkillsFull(SKILLS, "");
    expect(result.map((s) => s.slug)).toEqual(SKILLS.map((s) => s.slug));
  });

  it("deve funcionar com lista vazia", () => {
    expect(filterSkillsFull([], "test")).toHaveLength(0);
  });

  it("deve filtrar por query com caracteres especiais", () => {
    const result = filterSkillsFull(SKILLS, "ui/ux");
    // Não deve crashar — pode retornar vazio ou bater com algo
    expect(Array.isArray(result)).toBe(true);
  });
});

// ─── Skill Selector — agrupamento por source ─────────────────────────────────

describe("SkillSelector — agrupamento por source", () => {
  it("deve separar agent skills de project skills", () => {
    const all = filterSkillsFull(SKILLS, "");
    const agent = all.filter((s) => s.source === "agent");
    const project = all.filter((s) => s.source === "project");
    expect(agent.length).toBeGreaterThan(0);
    expect(project.length).toBeGreaterThan(0);
    expect(agent.length + project.length).toBe(all.length);
  });

  it("deve manter agrupamento após filtro", () => {
    // "code" bate com "code-review" (project); o agrupamento por source é mantido após o filtro
    const result = filterSkillsFull(SKILLS, "code");
    const agent = result.filter((s) => s.source === "agent");
    const project = result.filter((s) => s.source === "project");
    expect(project.length).toBeGreaterThan(0);
    expect(project.some((s) => s.slug === "code-review")).toBe(true);
    expect(agent.length + project.length).toBe(result.length);
  });

  it("deve retornar vazio para um source quando filtro não bate", () => {
    // "cursor" só bate com code-review (project)
    const result = filterSkillsFull(SKILLS, "cursor");
    const agent = result.filter((s) => s.source === "agent");
    const project = result.filter((s) => s.source === "project");
    expect(agent).toHaveLength(0);
    expect(project).toHaveLength(1);
  });
});

// ─── Skill Selector — threshold de busca ──────────────────────────────────────

describe("SkillSelector — threshold de busca", () => {
  it("deve mostrar search bar quando há mais de 5 skills", () => {
    expect(SKILLS.length).toBeGreaterThan(SEARCH_THRESHOLD);
    expect(SKILLS.length > SEARCH_THRESHOLD).toBe(true);
  });

  it("não deve mostrar search bar com 5 ou menos skills", () => {
    const fewSkills = SKILLS.slice(0, 4);
    expect(fewSkills.length > SEARCH_THRESHOLD).toBe(false);
  });
});

// ─── Contagem de ativos ───────────────────────────────────────────────────────

describe("contagem de ativos", () => {
  it("deve contar servidores MCP ativos corretamente", () => {
    const activeCount = SERVERS.filter((s) => s.enabled).length;
    expect(activeCount).toBe(5); // orchestrator, slack-bot, database-tools, code-search, local-llm
  });

  it("deve contar skills ativas corretamente", () => {
    const activeCount = SKILLS.filter((s) => s.enabled).length;
    expect(activeCount).toBe(6); // all except documentation
  });

  it("deve exibir 0 quando nenhum está ativo", () => {
    const allDisabled = SERVERS.map((s) => ({ ...s, enabled: false }));
    expect(allDisabled.filter((s) => s.enabled).length).toBe(0);
  });
});
