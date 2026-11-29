/**
 * Testes da RequirementsTab (Settings).
 *
 * Testa a lógica pura (contagem, estados, SSE parsing, labels)
 * sem renderizar componentes React.
 */
import { describe, it, expect } from "vitest";

// ── Tipos replicados da RequirementsTab ──────────────────────────────────

interface Dependency {
  id: string;
  name: string;
  description: string;
  installed: boolean;
  version?: string;
  required: boolean;
}

interface DepsResponse {
  dependencies: Dependency[];
  allMet: boolean;
  platform: string;
}

type InstallStatus = "idle" | "installing" | "done" | "error";

interface InstallState {
  status: InstallStatus;
  output: string[];
  error?: string;
}

// ── Helpers replicados da lógica interna ──────────────────────────────────

function computeMissingCount(deps: Dependency[]): number {
  return deps.filter((d) => !d.installed).length;
}

function computeInstalledCount(deps: Dependency[]): number {
  return deps.filter((d) => d.installed).length;
}

function isAnyInstalling(states: Record<string, InstallState>): boolean {
  return Object.values(states).some((s) => s.status === "installing");
}

function getPlatformLabel(platform: string): string {
  if (platform === "darwin") return "macOS";
  if (platform === "linux") return "Linux";
  if (platform === "windows") return "Windows";
  return platform;
}

function parseSSELine(line: string): { event?: string; data?: string } {
  if (line.startsWith("event: ")) return { event: line.slice(7) };
  if (line.startsWith("data: ")) return { data: line.slice(6) };
  return {};
}

function processSSEChunk(chunk: string) {
  const lines = chunk.split("\n");
  const events: Array<{ event: string; data: unknown }> = [];
  let currentEvent = "";

  for (const line of lines) {
    const parsed = parseSSELine(line);
    if (parsed.event) currentEvent = parsed.event;
    if (parsed.data) {
      try {
        events.push({ event: currentEvent, data: JSON.parse(parsed.data) });
      } catch {
        // Ignore
      }
    }
  }

  return events;
}

// ── Factory ─────────────────────────────────────────────────────────────

const makeDep = (overrides: Partial<Dependency> & { id: string }): Dependency => ({
  name: "Test Tool",
  description: "A test dependency",
  installed: false,
  required: true,
  ...overrides,
});

// ── Testes ──────────────────────────────────────────────────────────────

describe("RequirementsTab — contagem de dependências", () => {
  it("conta zero instaladas e todas faltando quando nenhuma instalada", () => {
    const deps = [makeDep({ id: "git" }), makeDep({ id: "rg" }), makeDep({ id: "node" })];
    expect(computeInstalledCount(deps)).toBe(0);
    expect(computeMissingCount(deps)).toBe(3);
  });

  it("conta corretamente mix de instaladas e faltando", () => {
    const deps = [
      makeDep({ id: "git", installed: true }),
      makeDep({ id: "rg", installed: false }),
      makeDep({ id: "python3", installed: true }),
      makeDep({ id: "node", installed: false }),
      makeDep({ id: "brew", installed: true }),
    ];
    expect(computeInstalledCount(deps)).toBe(3);
    expect(computeMissingCount(deps)).toBe(2);
  });

  it("conta todas instaladas quando tudo ok", () => {
    const deps = [
      makeDep({ id: "git", installed: true }),
      makeDep({ id: "rg", installed: true }),
      makeDep({ id: "node", installed: true }),
    ];
    expect(computeInstalledCount(deps)).toBe(3);
    expect(computeMissingCount(deps)).toBe(0);
  });

  it("lida com lista vazia", () => {
    expect(computeInstalledCount([])).toBe(0);
    expect(computeMissingCount([])).toBe(0);
  });
});

describe("RequirementsTab — estados de instalação", () => {
  it("detecta quando alguma dep está instalando", () => {
    const states: Record<string, InstallState> = {
      git: { status: "done", output: [] },
      rg: { status: "installing", output: ["$ brew install ripgrep"] },
    };
    expect(isAnyInstalling(states)).toBe(true);
  });

  it("retorna false quando nenhuma está instalando", () => {
    const states: Record<string, InstallState> = {
      git: { status: "done", output: [] },
      rg: { status: "error", output: [], error: "falhou" },
    };
    expect(isAnyInstalling(states)).toBe(false);
  });

  it("retorna false pra mapa vazio", () => {
    expect(isAnyInstalling({})).toBe(false);
  });

  it("detecta instalação entre vários estados mistos", () => {
    const states: Record<string, InstallState> = {
      git: { status: "done", output: [] },
      rg: { status: "idle", output: [] },
      python3: { status: "error", output: [], error: "fail" },
      node: { status: "installing", output: ["downloading..."] },
    };
    expect(isAnyInstalling(states)).toBe(true);
  });
});

describe("RequirementsTab — platform labels", () => {
  it("mapeia darwin para macOS", () => {
    expect(getPlatformLabel("darwin")).toBe("macOS");
  });

  it("mapeia linux para Linux", () => {
    expect(getPlatformLabel("linux")).toBe("Linux");
  });

  it("mapeia windows para Windows", () => {
    expect(getPlatformLabel("windows")).toBe("Windows");
  });

  it("retorna a string original pra plataformas desconhecidas", () => {
    expect(getPlatformLabel("freebsd")).toBe("freebsd");
    expect(getPlatformLabel("")).toBe("");
  });
});

describe("RequirementsTab — SSE parsing", () => {
  it("parse linhas individuais de event e data", () => {
    expect(parseSSELine("event: output")).toEqual({ event: "output" });
    expect(parseSSELine("event: status")).toEqual({ event: "status" });
    expect(parseSSELine('data: {"text":"hello"}')).toEqual({ data: '{"text":"hello"}' });
    expect(parseSSELine("")).toEqual({});
    expect(parseSSELine("random")).toEqual({});
  });

  it("processa chunk SSE de instalação completa", () => {
    const chunk = [
      "event: output",
      'data: {"text":"$ brew install ripgrep"}',
      "",
      "event: output",
      'data: {"text":"==> Downloading ripgrep-14.1.0"}',
      "",
      "event: status",
      'data: {"status":"done","message":"Ripgrep instalado (v14.1.0)"}',
      "",
    ].join("\n");

    const events = processSSEChunk(chunk);
    expect(events).toHaveLength(3);
    expect(events[0]).toEqual({ event: "output", data: { text: "$ brew install ripgrep" } });
    expect(events[1]).toEqual({ event: "output", data: { text: "==> Downloading ripgrep-14.1.0" } });
    expect(events[2]).toEqual({ event: "status", data: { status: "done", message: "Ripgrep instalado (v14.1.0)" } });
  });

  it("processa chunk SSE com erro", () => {
    const chunk = [
      "event: output",
      'data: {"text":"$ apt-get install git"}',
      "",
      "event: status",
      'data: {"status":"error","message":"apt-get not found"}',
      "",
    ].join("\n");

    const events = processSSEChunk(chunk);
    expect(events).toHaveLength(2);
    expect(events[1]).toEqual({ event: "status", data: { status: "error", message: "apt-get not found" } });
  });

  it("ignora JSON malformado", () => {
    const chunk = ["event: output", "data: not-json", "", "event: output", 'data: {"text":"ok"}', ""].join("\n");

    const events = processSSEChunk(chunk);
    expect(events).toHaveLength(1);
    expect(events[0].data).toEqual({ text: "ok" });
  });

  it("lida com chunk vazio", () => {
    expect(processSSEChunk("")).toHaveLength(0);
    expect(processSSEChunk("\n\n")).toHaveLength(0);
  });
});

describe("RequirementsTab — DepsResponse", () => {
  it("resposta com todas deps instaladas (macOS)", () => {
    const response: DepsResponse = {
      dependencies: [
        makeDep({ id: "brew", name: "Homebrew", installed: true, version: "4.5.0" }),
        makeDep({ id: "git", name: "Git", installed: true, version: "2.51.0" }),
        makeDep({ id: "rg", name: "Ripgrep", installed: true, version: "14.1.0" }),
        makeDep({ id: "python3", name: "Python 3", installed: true, version: "3.12.0" }),
        makeDep({ id: "node", name: "Node.js", installed: true, version: "22.22.0" }),
      ],
      allMet: true,
      platform: "darwin",
    };

    expect(response.allMet).toBe(true);
    expect(computeMissingCount(response.dependencies)).toBe(0);
    expect(computeInstalledCount(response.dependencies)).toBe(5);
    expect(getPlatformLabel(response.platform)).toBe("macOS");
  });

  it("resposta com deps faltando (Linux sem brew)", () => {
    const response: DepsResponse = {
      dependencies: [
        makeDep({ id: "git", name: "Git", installed: true, version: "2.44.0" }),
        makeDep({ id: "rg", name: "Ripgrep", installed: false }),
        makeDep({ id: "python3", name: "Python 3", installed: false }),
        makeDep({ id: "node", name: "Node.js", installed: true, version: "20.0.0" }),
      ],
      allMet: false,
      platform: "linux",
    };

    expect(response.allMet).toBe(false);
    expect(computeMissingCount(response.dependencies)).toBe(2);
    expect(computeInstalledCount(response.dependencies)).toBe(2);
    expect(getPlatformLabel(response.platform)).toBe("Linux");
  });
});

describe("RequirementsTab — status badge text logic", () => {
  it("singular quando 1 requisito pendente", () => {
    const missing = 1;
    const text =
      missing === 1 ? `${missing} requisito pendente` : `${missing} requisitos pendentes`;
    expect(text).toBe("1 requisito pendente");
  });

  it("plural quando múltiplos requisitos pendentes", () => {
    const missing: number = 3;
    const text =
      missing === 1 ? `${missing} requisito pendente` : `${missing} requisitos pendentes`;
    expect(text).toBe("3 requisitos pendentes");
  });

  it("texto de sucesso quando todos atendidos", () => {
    const installed = 5;
    const total = 5;
    const text = `Todos os requisitos atendidos · ${installed} de ${total}`;
    expect(text).toBe("Todos os requisitos atendidos · 5 de 5");
  });
});

describe("RequirementsTab — output colorization", () => {
  function getColorClass(line: string): string {
    if (line.startsWith("$")) return "text-[#79c0ff]";
    if (line.startsWith("✓")) return "text-[#3fb950]";
    return "text-[#c9d1d9]";
  }

  it("linhas de comando em azul", () => {
    expect(getColorClass("$ brew install git")).toBe("text-[#79c0ff]");
  });

  it("linhas de sucesso em verde", () => {
    expect(getColorClass("✓ Git instalado")).toBe("text-[#3fb950]");
  });

  it("linhas normais em cinza", () => {
    expect(getColorClass("Downloading...")).toBe("text-[#c9d1d9]");
    expect(getColorClass("==> Installing")).toBe("text-[#c9d1d9]");
  });
});
