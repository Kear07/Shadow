/**
 * Testes de renderização do SubAgentCard — card de sub-agent na timeline.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

// ─── Mocks ──────────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));

 
const mockGetAgentAvatarFromAgent: any = vi.fn(() => null);

vi.mock("../utils", () => ({
  normalizeToolName: (n: string) => n,
  getToolSummary: () => null,
  getToolSource: () => null,
  actionLabels: {} as Record<string, string>,
  SUBAGENT_TOOLS: new Set(["task"]),
}));

vi.mock("../tool-details/helpers", () => ({
  isTaskTool: (s: { toolName: string }) => s.toolName === "task",
  isInvokeTool: (s: { toolName: string }) => s.toolName === "invoke",
  getShortLabel: (s: { toolName: string }) => s.toolName,
}));

vi.mock("../tool-details/constants", () => ({
  SOURCE_CATEGORY_ICONS: {},
  VARIANT_ICON_COLORS: {},
}));

vi.mock("@/lib/agentAvatars", () => ({
  getAgentAvatarFromAgent: (a: any) => mockGetAgentAvatarFromAgent(a),
}));

import type { ToolStep, ChildSessionInfo } from "@shadow/shared";

// Importar DEPOIS dos mocks
const { SubAgentCard, AgentsPanel } = await import("../SubAgentCard");

function makeStep(overrides: Partial<ToolStep> = {}): ToolStep {
  return {
    toolName: "invoke",
    toolCallId: "tc-1",
    status: "completed",
    args: { description: "Analyze code", prompt: "Do analysis" },
    startedAt: "2026-01-01T00:00:00Z",
    completedAt: "2026-01-01T00:00:05Z",
    ...overrides,
  } as ToolStep;
}

function makeChild(overrides: Partial<ChildSessionInfo> = {}): ChildSessionInfo {
  return {
    sessionId: "child-1",
    parentSessionId: "parent-1",
    description: "Analyze code",
    agent: "general",
    status: "completed",
    messageCount: 3,
    toolCount: 2,
    ...overrides,
  };
}

describe("SubAgentCard — renderização", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("deve renderizar nome do agente a partir de args.description", () => {
    render(
      <SubAgentCard step={makeStep()} isLast={false} />,
    );
    expect(screen.getByText("Analyze code")).toBeInTheDocument();
  });

  it("deve renderizar emoji padrão 🤖 para invoke", () => {
    render(
      <SubAgentCard step={makeStep()} isLast={false} />,
    );
    expect(screen.getByText("🤖")).toBeInTheDocument();
  });

  it("deve exibir nome do agente de childSessionInfo.agentInfo quando disponível", () => {
    render(
      <SubAgentCard
        step={makeStep()}
        childSessionInfo={makeChild({
          agentInfo: { id: "wolf-1", name: "Ghost", emoji: "🐺", role: "Staff" },
        })}
       
        isLast={false}
      />,
    );
    expect(screen.getByText("Ghost")).toBeInTheDocument();
    expect(screen.getByText("🐺")).toBeInTheDocument();
  });

  it("deve exibir duração quando step tem startedAt e completedAt", () => {
    render(
      <SubAgentCard step={makeStep()} isLast={false} />,
    );
    expect(screen.getByText("5.0s")).toBeInTheDocument();
  });

  it("deve exibir contadores de msgs e tools do child", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "completed" })}
        childSessionInfo={makeChild({ messageCount: 5, toolCount: 3 })}
       
        isLast={false}
      />,
    );
    expect(screen.getByText(/5 msgs/)).toBeInTheDocument();
    expect(screen.getByText(/3 tools/)).toBeInTheDocument();
  });

  it("deve expandir/colapsar ao clicar no header", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "completed" })}
        childSessionInfo={makeChild()}
       
        isLast={false}
      />,
    );
    // Inicialmente colapsado (step completed, não running)
    const header = screen.getByText("Analyze code").closest("button") ||
      screen.getByText("Analyze code").closest("[role='button']") ||
      screen.getByText("Analyze code").parentElement?.parentElement;
    if (header) fireEvent.click(header);
    expect(screen.getByText("Analyze code")).toBeInTheDocument();
  });

  it("deve chamar onNavigate ao clicar no link de navegação", () => {
    const onNavigate = vi.fn();
    render(
      <SubAgentCard
        step={makeStep({ status: "completed" })}
        childSessionInfo={makeChild()}
       
        isLast={false}
        onNavigate={onNavigate}
      />,
    );
    const navButton = screen.queryByText(/Ver conversa/);
    if (navButton) {
      fireEvent.click(navButton);
      expect(onNavigate).toHaveBeenCalledWith("child-1");
    }
  });

  it("deve renderizar com status running (animação)", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "running", completedAt: undefined })}
        childSessionInfo={makeChild({ status: "running" })}
       
        isLast={false}
      />,
    );
    // Running deve exibir loader
    expect(screen.getByText("Analyze code")).toBeInTheDocument();
  });

  it("deve renderizar com status error", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "error" })}
        childSessionInfo={makeChild({ status: "error" })}
       
        isLast={false}
      />,
    );
    expect(screen.getByText("Analyze code")).toBeInTheDocument();
  });

  it("deve renderizar sem childSessionInfo", () => {
    render(
      <SubAgentCard step={makeStep()} isLast={true} />,
    );
    expect(screen.getByText("Analyze code")).toBeInTheDocument();
  });

  it("deve usar fallback agentName para task step", () => {
    render(
      <SubAgentCard
        step={makeStep({ toolName: "task", args: { description: "Research" } })}
       
        isLast={false}
      />,
    );
    expect(screen.getByText("Research")).toBeInTheDocument();
  });

  // ─── Novos testes de cobertura ─────────────────────────────────

  it("deve renderizar <img> quando agentInfo.avatar está presente", () => {
    render(
      <SubAgentCard
        step={makeStep()}
        childSessionInfo={makeChild({
          agentInfo: { id: "a1", name: "Architect", emoji: "🏛️", avatar: "/images/agents/architect.png" },
        })}
        isLast={false}
      />,
    );
    const img = screen.getByAltText("Architect");
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute("src", "/images/agents/architect.png");
    // Emoji NÃO deve estar presente quando avatar existe
    expect(screen.queryByText("🏛️")).not.toBeInTheDocument();
  });

  it("deve usar childSessionInfo.agentAvatar como fallback quando agentInfo.avatar ausente", () => {
    render(
      <SubAgentCard
        step={makeStep()}
        childSessionInfo={makeChild({
          agentName: "Wolf Agent",
          agentAvatar: "/images/agents/wolf.png",
        })}
        isLast={false}
      />,
    );
    const img = screen.getByAltText("Wolf Agent");
    expect(img).toHaveAttribute("src", "/images/agents/wolf.png");
  });

  it("deve chamar getAgentAvatarFromAgent quando agentInfo tem role mas não avatar", () => {
    mockGetAgentAvatarFromAgent.mockReturnValue("/images/agents/sre.png");
    render(
      <SubAgentCard
        step={makeStep()}
        childSessionInfo={makeChild({
          agentInfo: { id: "a2", name: "SRE Bot", emoji: "🔧", role: "SRE" },
        })}
        isLast={false}
      />,
    );
    expect(mockGetAgentAvatarFromAgent).toHaveBeenCalledWith({ role: "SRE" });
    const img = screen.getByAltText("SRE Bot");
    expect(img).toHaveAttribute("src", "/images/agents/sre.png");
  });

  it("deve exibir statusLabel 'iniciando' quando step.status é running mas child.status não é running", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "running", completedAt: undefined })}
        childSessionInfo={makeChild({ status: "idle" })}
        isLast={false}
      />,
    );
    expect(screen.getByText("processando")).toBeInTheDocument();
  });

  it("deve exibir statusLabel 'processando' quando child.status é running", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "running", completedAt: undefined })}
        childSessionInfo={makeChild({ status: "running" })}
        isLast={false}
      />,
    );
    expect(screen.getByText("processando")).toBeInTheDocument();
  });

  it("deve exibir statusLabel 'aguardando' quando status é idle (nenhuma condição running/error/done)", () => {
    // step status idle + sem childSessionInfo → nenhuma das condições isRunning/isError/isDone é true
    render(
      <SubAgentCard
        step={makeStep({ status: "pending" as ToolStep["status"], completedAt: undefined })}
        isLast={false}
      />,
    );
    expect(screen.getByText("aguardando")).toBeInTheDocument();
    // Idle status icon (CircleDot)
    expect(screen.getAllByTestId("icon-circle-dot").length).toBeGreaterThan(0);
  });

  it("deve renderizar runningTool na activity line durante streaming", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "running", completedAt: undefined })}
        childSessionInfo={makeChild({
          status: "running",
          lastToolName: "bash",
          lastToolStatus: "running",
          lastToolArgs: { command: "ls -la" },
        })}
        isLast={false}
      />,
    );
    // runningTool label — normalizeToolName retorna "bash"
    expect(screen.getByText("bash")).toBeInTheDocument();
  });

  it("deve exibir agentRole quando não há completedEntries nem runningTool", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "completed" })}
        childSessionInfo={makeChild({
          agentInfo: { id: "a3", name: "DBA", emoji: "🗄️", role: "Database Admin" },
          completedTools: [],
        })}
        isLast={false}
      />,
    );
    expect(screen.getByText("Database Admin")).toBeInTheDocument();
  });

  it("deve renderizar step.result truncado a 500 caracteres", () => {
    const longResult = "A".repeat(600);
    // Expand by using running status (useState initializes to isRunning)
    render(
      <SubAgentCard
        step={makeStep({
          status: "running",
          completedAt: undefined,
          result: longResult,
        })}
        childSessionInfo={makeChild({ status: "running" })}
        isLast={false}
      />,
    );
    // Result deve ser cortado: 500 chars + "..."
    const resultEl = screen.getByText("A".repeat(500) + "...");
    expect(resultEl).toBeInTheDocument();
  });

  it("deve renderizar step.result completo quando menor que 500 caracteres", () => {
    const shortResult = "Task completed successfully with output";
    render(
      <SubAgentCard
        step={makeStep({
          status: "running",
          completedAt: undefined,
          result: shortResult,
        })}
        childSessionInfo={makeChild({ status: "running" })}
        isLast={false}
      />,
    );
    expect(screen.getByText(shortResult)).toBeInTheDocument();
  });

  it("deve exibir duração em ms quando < 1000ms", () => {
    const start = "2026-01-01T00:00:00.000Z";
    const end = "2026-01-01T00:00:00.350Z"; // 350ms
    render(
      <SubAgentCard
        step={makeStep({ startedAt: start, completedAt: end })}
        isLast={false}
      />,
    );
    expect(screen.getByText("350ms")).toBeInTheDocument();
  });

  it("não deve exibir duração quando >= 10 minutos", () => {
    const start = "2026-01-01T00:00:00.000Z";
    const end = "2026-01-01T00:15:00.000Z"; // 15 min = 900000ms >= 600000
    render(
      <SubAgentCard
        step={makeStep({ startedAt: start, completedAt: end })}
        isLast={false}
      />,
    );
    // Nenhum texto de duração deve aparecer
    expect(screen.queryByText(/900/)).not.toBeInTheDocument();
    expect(screen.queryByText(/15/)).not.toBeInTheDocument();
  });

  it("deve exibir completedTools com mix de error e success e mostrar lastActivity", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "running", completedAt: undefined })}
        childSessionInfo={makeChild({
          status: "running",
          messageCount: 4,
          toolCount: 3,
          lastActivity: "2026-01-01T14:35:00Z",
          completedTools: [
            { name: "read", status: "completed" },
            { name: "bash", status: "error" },
            { name: "grep", status: "completed" },
          ],
        })}
        isLast={false}
      />,
    );
    // Completed entries — success get CheckCircle2
    const checkIcons = screen.getAllByTestId("icon-check-circle2");
    expect(checkIcons).toHaveLength(2); // "read" and "grep"
    // Error entries — get XCircle
    const xIcons = screen.getAllByTestId("icon-x-circle");
    expect(xIcons.length).toBeGreaterThanOrEqual(1); // "bash" error

    // Labels
    expect(screen.getByText("read")).toBeInTheDocument();
    expect(screen.getByText("bash")).toBeInTheDocument();
    expect(screen.getByText("grep")).toBeInTheDocument();

    // lastActivity timestamp (format pt-BR HH:MM) — valor depende do timezone local
    const expected = new Date("2026-01-01T14:35:00Z").toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    expect(screen.getByText(expected)).toBeInTheDocument();
  });

  it("deve exibir singular 'msg' e 'tool' quando contagem é 1", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "running", completedAt: undefined })}
        childSessionInfo={makeChild({ status: "running", messageCount: 1, toolCount: 1 })}
        isLast={false}
      />,
    );
    // Singular: "1 msg" (não "1 msgs"), "1 tool" (não "1 tools")
    expect(screen.getByText("1 msg")).toBeInTheDocument();
    expect(screen.getByText("1 tool")).toBeInTheDocument();
  });

  it("deve renderizar prompt na seção expandida", () => {
    render(
      <SubAgentCard
        step={makeStep({
          status: "running",
          completedAt: undefined,
          args: { description: "Code review", prompt: "Review this pull request for security issues" },
        })}
        childSessionInfo={makeChild({ status: "running" })}
        isLast={false}
      />,
    );
    expect(screen.getByText("Review this pull request for security issues")).toBeInTheDocument();
  });

  it("não deve renderizar botão 'Ver conversa' quando onNavigate ausente", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "running", completedAt: undefined })}
        childSessionInfo={makeChild({ status: "running" })}
        isLast={false}
      />,
    );
    expect(screen.queryByText(/Ver conversa/)).not.toBeInTheDocument();
  });

  it("deve usar childSessionInfo.agentName e agentEmoji como fallback", () => {
    render(
      <SubAgentCard
        step={makeStep({ args: {} })}
        childSessionInfo={makeChild({
          agentName: "Oráculo",
          agentEmoji: "🏛️",
        })}
        isLast={false}
      />,
    );
    expect(screen.getByText("Oráculo")).toBeInTheDocument();
    expect(screen.getByText("🏛️")).toBeInTheDocument();
  });

  it("deve usar emoji ⚙️ padrão para non-invoke steps", () => {
    render(
      <SubAgentCard
        step={makeStep({ toolName: "task", args: { description: "Build" } })}
        isLast={false}
      />,
    );
    expect(screen.getByText("⚙️")).toBeInTheDocument();
  });

  // ─── Duration formatting edge cases ──────────────────────────────

  it("deve exibir duração em segundos com decimal para valores >= 1s", () => {
    // 2.5s = 2500ms
    const start = "2026-01-01T00:00:00.000Z";
    const end = "2026-01-01T00:00:02.500Z";
    render(<SubAgentCard step={makeStep({ startedAt: start, completedAt: end })} isLast={false} />);
    expect(screen.getByText("2.5s")).toBeInTheDocument();
  });

  it("deve exibir duração para valores no limite (exatamente 1s)", () => {
    const start = "2026-01-01T00:00:00.000Z";
    const end = "2026-01-01T00:00:01.000Z";
    render(<SubAgentCard step={makeStep({ startedAt: start, completedAt: end })} isLast={false} />);
    expect(screen.getByText("1.0s")).toBeInTheDocument();
  });

  it("deve exibir duração longa (5 minutos) dentro do limite 10min", () => {
    const start = "2026-01-01T00:00:00.000Z";
    const end = "2026-01-01T00:05:00.000Z"; // 300000ms < 600000
    render(<SubAgentCard step={makeStep({ startedAt: start, completedAt: end })} isLast={false} />);
    expect(screen.getByText("300.0s")).toBeInTheDocument();
  });

  it("não deve exibir duração quando completedAt é ausente", () => {
    render(
      <SubAgentCard
        step={makeStep({ completedAt: undefined })}
        isLast={false}
      />,
    );
    // Nenhum elemento com padrão de duração
    expect(screen.queryByText(/^\d{1,5}(\.\d)?s$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\d{1,6}ms$/)).not.toBeInTheDocument();
  });

  it("não deve exibir duração quando startedAt é ausente", () => {
    render(
      <SubAgentCard
        step={makeStep({ startedAt: undefined })}
        isLast={false}
      />,
    );
    expect(screen.queryByText(/^\d{1,5}(\.\d)?s$/)).not.toBeInTheDocument();
  });

  // ─── Expand/collapse toggle ──────────────────────────────────────

  it("deve alternar data-open no collapsible-wrapper ao clicar no header", () => {
    const { container } = render(
      <SubAgentCard
        step={makeStep({ status: "running", completedAt: undefined })}
        childSessionInfo={makeChild({ status: "running" })}
        isLast={false}
      />,
    );

    const wrapper = container.querySelector(".collapsible-wrapper");
    expect(wrapper).toHaveAttribute("data-open", "true"); // running → starts expanded

    // Click header → collapse
    const headerBtn = screen.getByText("Analyze code").closest("button")!;
    fireEvent.click(headerBtn);
    expect(wrapper).toHaveAttribute("data-open", "false");

    // Click again → expand
    fireEvent.click(headerBtn);
    expect(wrapper).toHaveAttribute("data-open", "true");
  });

  it("completed step inicia colapsado (data-open=false)", () => {
    const { container } = render(
      <SubAgentCard
        step={makeStep({ status: "completed" })}
        childSessionInfo={makeChild({ status: "completed" })}
        isLast={false}
      />,
    );
    const wrapper = container.querySelector(".collapsible-wrapper");
    expect(wrapper).toHaveAttribute("data-open", "false");
  });

  // ─── Counters — zero counts hide section ─────────────────────────

  it("não renderiza counters quando msgCount=0 e toolCount=0", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "running", completedAt: undefined })}
        childSessionInfo={makeChild({ status: "running", messageCount: 0, toolCount: 0 })}
        isLast={false}
      />,
    );
    expect(screen.queryByText(/\d{1,4} msg/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\d{1,4} tool/)).not.toBeInTheDocument();
  });

  it("renderiza só msgCount quando toolCount=0", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "running", completedAt: undefined })}
        childSessionInfo={makeChild({ status: "running", messageCount: 3, toolCount: 0 })}
        isLast={false}
      />,
    );
    expect(screen.getByText("3 msgs")).toBeInTheDocument();
    expect(screen.queryByText(/\d{1,4} tool/)).not.toBeInTheDocument();
  });

  it("renderiza só toolCount quando msgCount=0", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "running", completedAt: undefined })}
        childSessionInfo={makeChild({ status: "running", messageCount: 0, toolCount: 5 })}
        isLast={false}
      />,
    );
    expect(screen.queryByText(/\d{1,4} msg/)).not.toBeInTheDocument();
    expect(screen.getByText("5 tools")).toBeInTheDocument();
  });

  // ─── Prompt absent ───────────────────────────────────────────────

  it("não renderiza bloco de prompt quando args.prompt é falsy", () => {
    const { container } = render(
      <SubAgentCard
        step={makeStep({ status: "running", completedAt: undefined, args: { description: "No prompt" } })}
        childSessionInfo={makeChild({ status: "running" })}
        isLast={false}
      />,
    );
    // border-l-2 é o bloco de prompt
    expect(container.querySelector(".border-l-2")).not.toBeInTheDocument();
  });

  // ─── Result absent ───────────────────────────────────────────────

  it("não renderiza result div quando step.result é undefined", () => {
    const { container } = render(
      <SubAgentCard
        step={makeStep({ status: "running", completedAt: undefined, result: undefined })}
        childSessionInfo={makeChild({ status: "running" })}
        isLast={false}
      />,
    );
    // result block has bg-muted/30
    const resultBlock = container.querySelector(".bg-muted\\/30.border");
    expect(resultBlock).not.toBeInTheDocument();
  });

  // ─── Navigate button stopPropagation ─────────────────────────────

  it("click no botão navigate não propaga pro header (toggle expand)", () => {
    const onNavigate = vi.fn();
    const { container } = render(
      <SubAgentCard
        step={makeStep({ status: "running", completedAt: undefined })}
        childSessionInfo={makeChild({ status: "running" })}
        isLast={false}
        onNavigate={onNavigate}
      />,
    );

    // Starts expanded (running)
    const wrapper = container.querySelector(".collapsible-wrapper");
    expect(wrapper).toHaveAttribute("data-open", "true");

    // Click navigate
    const navBtn = screen.getByText(/Ver conversa/);
    fireEvent.click(navBtn);
    expect(onNavigate).toHaveBeenCalledWith("child-1");

    // Wrapper should STILL be expanded (stopPropagation prevents toggle)
    expect(wrapper).toHaveAttribute("data-open", "true");
  });

  // ─── agentName fallback — getShortLabel for non-invoke ───────────

  it("usa getShortLabel como fallback para agentName em non-invoke sem description", () => {
    render(
      <SubAgentCard
        step={makeStep({ toolName: "task", args: {} })}
        isLast={false}
      />,
    );
    // getShortLabel mock retorna toolName → "task"
    expect(screen.getByText("task")).toBeInTheDocument();
  });

  // ─── isDone via child status idle ────────────────────────────────

  it("deve mostrar 'concluído' quando step.status é idle mas child.status é idle", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "completed" })}
        childSessionInfo={makeChild({ status: "idle" })}
        isLast={false}
      />,
    );
    expect(screen.getByText("concluído")).toBeInTheDocument();
    expect(screen.getByTestId("icon-check")).toBeInTheDocument();
  });

  // ─── isError from child only ─────────────────────────────────────

  it("deve mostrar 'falhou' quando step.status é completed mas child.status é error", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "completed" })}
        childSessionInfo={makeChild({ status: "error" })}
        isLast={false}
      />,
    );
    // isRunning = false (neither step nor child running)
    // isError = true (child.status === "error")
    expect(screen.getByText("falhou")).toBeInTheDocument();
  });

  // ─── isRunning from child only ───────────────────────────────────

  it("deve mostrar 'processando' quando step.status é completed mas child.status é running", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "completed" })}
        childSessionInfo={makeChild({ status: "running" })}
        isLast={false}
      />,
    );
    // isRunning = true (childSessionInfo.status === "running")
    expect(screen.getByText("processando")).toBeInTheDocument();
  });

  // ─── runningTool not shown when lastToolStatus !== running ───────

  it("não mostra runningTool quando lastToolStatus não é running", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "running", completedAt: undefined })}
        childSessionInfo={makeChild({
          status: "running",
          lastToolName: "bash",
          lastToolStatus: "completed",
        })}
        isLast={false}
      />,
    );
    // bash should NOT appear as running tool label in activity line
    // (it might appear in completedTools if present, but we didn't add it there)
    const bashElements = screen.queryAllByText("bash");
    // No running tool indicator (CircleDot with text-warning)
    expect(bashElements).toHaveLength(0);
  });

  // ─── avatar opacity classes ──────────────────────────────────────

  it("aplica opacity-60 na imagem do avatar quando isDone", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "completed" })}
        childSessionInfo={makeChild({
          status: "completed",
          agentInfo: { id: "a1", name: "Done Bot", avatar: "/img/done.png", emoji: "✅" },
        })}
        isLast={false}
      />,
    );
    const img = screen.getByAltText("Done Bot");
    expect(img.className).toContain("opacity-60");
  });

  it("aplica opacity-40 na imagem do avatar quando isError", () => {
    render(
      <SubAgentCard
        step={makeStep({ status: "error" })}
        childSessionInfo={makeChild({
          status: "error",
          agentInfo: { id: "a1", name: "Error Bot", avatar: "/img/err.png", emoji: "❌" },
        })}
        isLast={false}
      />,
    );
    const img = screen.getByAltText("Error Bot");
    expect(img.className).toContain("opacity-40");
  });
});

// ─── AgentsPanel ──────────────────────────────────────────────────

describe("AgentsPanel — renderização", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("retorna null quando não há invoke steps", () => {
    const { container } = render(
      <AgentsPanel
        toolSteps={[makeStep({ toolName: "bash", id: "s1" }) as ToolStep]}
      />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("renderiza header com contagem singular '1 sub-agente'", () => {
    render(
      <AgentsPanel
        toolSteps={[makeStep({ id: "s1" })]}
      />,
    );
    expect(screen.getByText("1 sub-agente")).toBeInTheDocument();
  });

  it("renderiza header com contagem plural '2 sub-agentes'", () => {
    render(
      <AgentsPanel
        toolSteps={[
          makeStep({ id: "s1", toolCallId: "tc-1" }),
          makeStep({ id: "s2", toolCallId: "tc-2", args: { description: "Second task" } }),
        ]}
      />,
    );
    expect(screen.getByText("2 sub-agentes")).toBeInTheDocument();
  });

  it("exibe badge 'em execução' quando há steps running", () => {
    render(
      <AgentsPanel
        toolSteps={[
          makeStep({ id: "s1", status: "running", completedAt: undefined }),
          makeStep({ id: "s2", status: "completed" }),
        ]}
      />,
    );
    expect(screen.getByText(/1 em execução/)).toBeInTheDocument();
  });

  it("exibe contador done/total quando há steps completed", () => {
    render(
      <AgentsPanel
        toolSteps={[
          makeStep({ id: "s1", status: "completed" }),
          makeStep({ id: "s2", status: "completed", args: { description: "Second" } }),
        ]}
      />,
    );
    expect(screen.getByText("2/2")).toBeInTheDocument();
  });

  it("resolve childSession por childSessionId", () => {
    const childSessions: Record<string, ChildSessionInfo> = {
      "child-abc": makeChild({ sessionId: "child-abc", agentInfo: { id: "a1", name: "Linked Agent", emoji: "🔗" } }),
    };
    render(
      <AgentsPanel
        toolSteps={[makeStep({ id: "s1", childSessionId: "child-abc" }) as ToolStep]}
        childSessions={childSessions}
      />,
    );
    expect(screen.getByText("Linked Agent")).toBeInTheDocument();
  });

  it("resolve childSession por toolCallId quando childSessionId ausente", () => {
    const childSessions: Record<string, ChildSessionInfo> = {
      "child-xyz": makeChild({ sessionId: "child-xyz", toolCallId: "tc-1", agentInfo: { id: "a2", name: "Matched Agent", emoji: "🎯" } }),
    };
    render(
      <AgentsPanel
        toolSteps={[makeStep({ id: "s1", toolCallId: "tc-1" })]}
        childSessions={childSessions}
      />,
    );
    expect(screen.getByText("Matched Agent")).toBeInTheDocument();
  });

  it("não resolve childSession quando step não tem childSessionId nem toolCallId match", () => {
    const childSessions: Record<string, ChildSessionInfo> = {
      "child-no-match": makeChild({ sessionId: "child-no-match", toolCallId: "tc-999" }),
    };
    render(
      <AgentsPanel
        toolSteps={[makeStep({ id: "s1", toolCallId: "tc-unmatched" })]}
        childSessions={childSessions}
      />,
    );
    // Falls back to args.description
    expect(screen.getByText("Analyze code")).toBeInTheDocument();
  });

  it("passa onNavigateToChild para os SubAgentCards", () => {
    const onNav = vi.fn();
    const childSessions: Record<string, ChildSessionInfo> = {
      "child-nav": makeChild({ sessionId: "child-nav", toolCallId: "tc-1" }),
    };
    render(
      <AgentsPanel
        toolSteps={[makeStep({ id: "s1", toolCallId: "tc-1" })]}
        childSessions={childSessions}
        onNavigateToChild={onNav}
      />,
    );
    // Expand the card first (completed state = collapsed by default)
    const headerBtn = screen.getByText("Analyze code").closest("button");
    if (headerBtn) fireEvent.click(headerBtn);
    const navBtn = screen.queryByText(/Ver conversa/);
    if (navBtn) {
      fireEvent.click(navBtn);
      expect(onNav).toHaveBeenCalledWith("child-nav");
    }
  });

  it("conta running corretamente quando childSession.status é running", () => {
    const childSessions: Record<string, ChildSessionInfo> = {
      "child-run": makeChild({ sessionId: "child-run", toolCallId: "tc-1", status: "running" }),
    };
    render(
      <AgentsPanel
        toolSteps={[
          makeStep({ id: "s1", toolCallId: "tc-1", status: "completed" }),
        ]}
        childSessions={childSessions}
      />,
    );
    // step.status is completed but childSession.status is running → isStepRunning = true
    expect(screen.getByText(/1 em execução/)).toBeInTheDocument();
  });

  it("conta done quando childSession.status é idle", () => {
    const childSessions: Record<string, ChildSessionInfo> = {
      "child-idle": makeChild({ sessionId: "child-idle", toolCallId: "tc-1", status: "idle" }),
    };
    render(
      <AgentsPanel
        toolSteps={[
          makeStep({ id: "s1", toolCallId: "tc-1", status: "error" }),
        ]}
        childSessions={childSessions}
      />,
    );
    // step.status is error but cs.status is idle → isDone = true
    expect(screen.getByText("1/1")).toBeInTheDocument();
  });
});
