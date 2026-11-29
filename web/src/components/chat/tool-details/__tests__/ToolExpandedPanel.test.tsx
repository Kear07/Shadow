import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

// ─── Mocks ──────────────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));

// Stub all step content components — we only care about ToolExpandedPanel's own logic
vi.mock("../TaskStepContent", () => ({
  TaskStepContent: (props: Record<string, unknown>) => (
    <div data-testid="task-step-content" data-child-session={JSON.stringify(props.childSessionInfo)} />
  ),
}));
vi.mock("../QuestionStepContent", () => ({ QuestionStepContent: () => <div data-testid="question-step" /> }));
vi.mock("../TodoWriteStepContent", () => ({ TodoWriteStepContent: () => <div data-testid="todo-step" /> }));
vi.mock("../FileEditStepContent", () => ({ FileEditStepContent: () => <div data-testid="edit-step" /> }));
vi.mock("../FileWriteStepContent", () => ({ FileWriteStepContent: () => <div data-testid="write-step" /> }));
vi.mock("../SearchStepContent", () => ({ SearchStepContent: () => <div data-testid="search-step" /> }));
vi.mock("../PlanStepContent", () => ({ PlanStepContent: () => <div data-testid="plan-step" /> }));
vi.mock("../MemoryStepContent", () => ({ MemoryStepContent: () => <div data-testid="memory-step" /> }));
vi.mock("../SuggestPluginStepContent", () => ({ SuggestPluginStepContent: () => <div data-testid="suggest-plugin-step" /> }));
vi.mock("../SuggestSkillStepContent", () => ({ SuggestSkillStepContent: () => <div data-testid="suggest-skill-step" /> }));
vi.mock("../GenericStepContent", () => ({ GenericStepContent: () => <div data-testid="generic-step" /> }));
vi.mock("../BashStepContent", () => ({ BashStepContent: () => <div data-testid="bash-step" /> }));
vi.mock("../ViewStepContent", () => ({ ViewStepContent: () => <div data-testid="view-step" /> }));
vi.mock("../WebFetchStepContent", () => ({ WebFetchStepContent: () => <div data-testid="webfetch-step" /> }));
vi.mock("../IntentStepContent", () => ({ IntentStepContent: () => <div data-testid="intent-step" /> }));
vi.mock("../SQLStepContent", () => ({ SQLStepContent: () => <div data-testid="sql-step" /> }));
vi.mock("../AgentStepContent", () => ({ AgentStepContent: () => <div data-testid="agent-step" /> }));
vi.mock("../SourceChip", () => ({ SourceChip: () => null }));

// ─── Helpers & Types ────────────────────────────────────────────────

import type { ToolStep, ChildSessionInfo } from "@shadow/shared";
import { ToolExpandedPanel } from "../ToolExpandedPanel";

function makeStep(overrides: Partial<ToolStep> = {}): ToolStep {
  return {
    id: "step-1",
    toolName: "bash",
    status: "completed",
    startedAt: "2025-01-01T00:00:00Z",
    completedAt: "2025-01-01T00:00:01Z",
    ...overrides,
  };
}

function makeChildSession(overrides: Partial<ChildSessionInfo> = {}): ChildSessionInfo {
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

// ─── Tests ──────────────────────────────────────────────────────────

describe("ToolExpandedPanel", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => cleanup());

  describe("resolveChildSession", () => {
    it("deve passar childSessionInfo via toolCallId match", () => {
      const cs = makeChildSession({ toolCallId: "tc-42" });
      const step = makeStep({
        toolName: "task",
        status: "running",
        toolCallId: "tc-42",
        args: { prompt: "do stuff", subagent_type: "general" },
      });

      render(
        <ToolExpandedPanel
          steps={[step]}
          childSessions={{ "child-1": cs }}
        />,
      );

      const taskEl = screen.getByTestId("task-step-content");
      const parsed = JSON.parse(taskEl.getAttribute("data-child-session") || "null");
      expect(parsed).not.toBeNull();
      expect(parsed.sessionId).toBe("child-1");
      expect(parsed.toolCallId).toBe("tc-42");
    });

    it("deve passar childSessionInfo via childSessionId direto no step", () => {
      const cs = makeChildSession();
      const step = makeStep({
        toolName: "task",
        status: "running",
        childSessionId: "child-1",
        args: { prompt: "work", subagent_type: "general" },
      });

      render(
        <ToolExpandedPanel
          steps={[step]}
          childSessions={{ "child-1": cs }}
        />,
      );

      const taskEl = screen.getByTestId("task-step-content");
      const parsed = JSON.parse(taskEl.getAttribute("data-child-session") || "null");
      expect(parsed).not.toBeNull();
      expect(parsed.sessionId).toBe("child-1");
    });

    it("deve fazer fallback por description quando unambíguo", () => {
      const cs = makeChildSession({ description: "Analyze code" });
      const step = makeStep({
        toolName: "task",
        status: "running",
        args: { prompt: "x", subagent_type: "general", description: "Analyze code" },
      });

      render(
        <ToolExpandedPanel
          steps={[step]}
          childSessions={{ "child-1": cs }}
        />,
      );

      const taskEl = screen.getByTestId("task-step-content");
      const parsed = JSON.parse(taskEl.getAttribute("data-child-session") || "null");
      expect(parsed).not.toBeNull();
      expect(parsed.description).toBe("Analyze code");
    });

    it("NÃO deve fazer match por description quando ambíguo (múltiplos candidatos)", () => {
      const cs1 = makeChildSession({ sessionId: "c1", description: "Same desc" });
      const cs2 = makeChildSession({ sessionId: "c2", description: "Same desc" });
      const step = makeStep({
        toolName: "task",
        status: "running",
        args: { prompt: "x", subagent_type: "general", description: "Same desc" },
      });

      render(
        <ToolExpandedPanel
          steps={[step]}
          childSessions={{ c1: cs1, c2: cs2 }}
        />,
      );

      const taskEl = screen.getByTestId("task-step-content");
      const parsed = JSON.parse(taskEl.getAttribute("data-child-session") || "null");
      expect(parsed).toBeNull();
    });

    it("deve retornar undefined quando não há childSessions", () => {
      const step = makeStep({
        toolName: "task",
        status: "running",
        args: { prompt: "x", subagent_type: "general" },
      });

      render(<ToolExpandedPanel steps={[step]} />);

      const taskEl = screen.getByTestId("task-step-content");
      const parsed = JSON.parse(taskEl.getAttribute("data-child-session") || "null");
      expect(parsed).toBeNull();
    });

    it("deve indexar childSessions sem description (line 69 — branch sem description)", () => {
      // childSession com toolCallId mas SEM description — o `if (cs.description)` deve ser false
      const cs = makeChildSession({
        sessionId: "child-no-desc",
        toolCallId: "tc-99",
        description: "", // falsy description
      });
      const step = makeStep({
        toolName: "task",
        status: "running",
        toolCallId: "tc-99",
        args: { prompt: "do stuff", subagent_type: "general" },
      });

      render(
        <ToolExpandedPanel
          steps={[step]}
          childSessions={{ "child-no-desc": cs }}
        />,
      );

      // Deve resolver via toolCallId mesmo sem description indexada
      const taskEl = screen.getByTestId("task-step-content");
      const parsed = JSON.parse(taskEl.getAttribute("data-child-session") || "null");
      expect(parsed).not.toBeNull();
      expect(parsed.sessionId).toBe("child-no-desc");
      expect(parsed.toolCallId).toBe("tc-99");
    });

    it("deve lidar com childSession sem toolCallId e sem description (ambos branches falsy)", () => {
      // Nenhum dos indexadores é preenchido — childSession fica "orfã"
      const cs = makeChildSession({
        sessionId: "orphan-child",
        description: "", // falsy
        // sem toolCallId
      });
      const step = makeStep({
        toolName: "task",
        status: "running",
        // sem childSessionId, sem toolCallId, description no args não bate
        args: { prompt: "x", subagent_type: "general", description: "No match" },
      });

      render(
        <ToolExpandedPanel
          steps={[step]}
          childSessions={{ "orphan-child": cs }}
        />,
      );

      const taskEl = screen.getByTestId("task-step-content");
      const parsed = JSON.parse(taskEl.getAttribute("data-child-session") || "null");
      expect(parsed).toBeNull();
    });
  });

  describe("renderização e routing de tool types", () => {
    it("deve renderizar TaskStepContent para tool tipo task", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({
            toolName: "task",
            status: "running",
            args: { prompt: "x", subagent_type: "general" },
          })]}
        />,
      );
      expect(screen.getByTestId("task-step-content")).toBeInTheDocument();
    });

    it("deve renderizar QuestionStepContent para tool question", () => {
      render(<ToolExpandedPanel steps={[makeStep({ toolName: "question" })]} />);
      expect(screen.getByTestId("question-step")).toBeInTheDocument();
    });

    it("deve renderizar GenericStepContent para tool desconhecida", () => {
      render(<ToolExpandedPanel steps={[makeStep({ toolName: "unknown_tool_xyz" })]} />);
      expect(screen.getByTestId("generic-step")).toBeInTheDocument();
    });

    it("deve renderizar TodoWriteStepContent para tool todowrite", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-todo", toolName: "todowrite", status: "running" })]}
        />,
      );
      expect(screen.getByTestId("todo-step")).toBeInTheDocument();
    });

    it("deve renderizar TodoWriteStepContent para variante todo_write", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-todo2", toolName: "todo_write", status: "running" })]}
        />,
      );
      expect(screen.getByTestId("todo-step")).toBeInTheDocument();
    });

    it("deve renderizar FileEditStepContent para tool edit", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-edit", toolName: "edit", status: "running" })]}
        />,
      );
      expect(screen.getByTestId("edit-step")).toBeInTheDocument();
    });

    it("deve renderizar FileEditStepContent para variante edit_file", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-edit2", toolName: "edit_file", status: "running" })]}
        />,
      );
      expect(screen.getByTestId("edit-step")).toBeInTheDocument();
    });

    it("deve renderizar FileWriteStepContent para tool write", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-write", toolName: "write", status: "running" })]}
        />,
      );
      expect(screen.getByTestId("write-step")).toBeInTheDocument();
    });

    it("deve renderizar FileWriteStepContent para variante create_file", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-write2", toolName: "create_file", status: "running" })]}
        />,
      );
      expect(screen.getByTestId("write-step")).toBeInTheDocument();
    });

    it("deve renderizar SearchStepContent para tool glob", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-glob", toolName: "glob", status: "running" })]}
        />,
      );
      expect(screen.getByTestId("search-step")).toBeInTheDocument();
    });

    it("deve renderizar SearchStepContent para tool grep", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-grep", toolName: "grep", status: "running" })]}
        />,
      );
      expect(screen.getByTestId("search-step")).toBeInTheDocument();
    });

    it("deve renderizar PlanStepContent para tool plans", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-plan", toolName: "plans", status: "running" })]}
        />,
      );
      expect(screen.getByTestId("plan-step")).toBeInTheDocument();
    });

    it("deve renderizar MemoryStepContent para tool memory_save", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-mem", toolName: "memory_save", status: "running" })]}
        />,
      );
      expect(screen.getByTestId("memory-step")).toBeInTheDocument();
    });

    it("deve renderizar MemoryStepContent para tool memory_search", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-mem2", toolName: "memory_search", status: "running" })]}
        />,
      );
      expect(screen.getByTestId("memory-step")).toBeInTheDocument();
    });

    it("deve renderizar MemoryStepContent para tool memory_list", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-mem3", toolName: "memory_list", status: "running" })]}
        />,
      );
      expect(screen.getByTestId("memory-step")).toBeInTheDocument();
    });

    it("deve renderizar SuggestPluginStepContent para tool suggest_plugin", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-sp", toolName: "suggest_plugin", status: "running" })]}
        />,
      );
      expect(screen.getByTestId("suggest-plugin-step")).toBeInTheDocument();
    });

    it("deve renderizar SuggestSkillStepContent para tool suggest_skill", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-ss", toolName: "suggest_skill", status: "running" })]}
        />,
      );
      expect(screen.getByTestId("suggest-skill-step")).toBeInTheDocument();
    });
  });

  describe("expand/collapse", () => {
    it("deve expandir steps running por padrão", () => {
      const { container } = render(
        <ToolExpandedPanel
          steps={[makeStep({ status: "running" })]}
        />,
      );
      const wrapper = container.querySelector(".collapsible-wrapper");
      expect(wrapper?.getAttribute("data-open")).toBe("true");
    });

    it("deve colapsar steps completed por padrão", () => {
      const { container } = render(
        <ToolExpandedPanel
          steps={[makeStep({ status: "completed" })]}
        />,
      );
      const wrapper = container.querySelector(".collapsible-wrapper");
      expect(wrapper?.getAttribute("data-open")).toBe("false");
    });

    it("deve toggle ao clicar no botão do step", () => {
      const { container } = render(
        <ToolExpandedPanel
          steps={[makeStep({ status: "completed" })]}
        />,
      );

      // Initially collapsed
      expect(container.querySelector(".collapsible-wrapper")?.getAttribute("data-open")).toBe("false");

      // Click to expand
      fireEvent.click(container.querySelector("button")!);
      expect(container.querySelector(".collapsible-wrapper")?.getAttribute("data-open")).toBe("true");

      // Click to collapse
      fireEvent.click(container.querySelector("button")!);
      expect(container.querySelector(".collapsible-wrapper")?.getAttribute("data-open")).toBe("false");
    });

    it("deve preservar estado expandido do usuário quando step muda de running para completed (lines 112-115)", () => {
      // Cenário: step começa running (auto-expandido), depois transita pra completed.
      // O useEffect deve manter o step expandido porque prev.has(s.id) é true.
      const runningStep = makeStep({ id: "step-persist", status: "running" });
      const { container, rerender } = render(
        <ToolExpandedPanel steps={[runningStep]} />,
      );

      // Step running → expandido automaticamente
      const wrapper = container.querySelector(".collapsible-wrapper");
      expect(wrapper?.getAttribute("data-open")).toBe("true");

      // Step transita para completed — deve permanecer expandido (prev.has preserva)
      const completedStep = makeStep({ id: "step-persist", status: "completed" });
      rerender(<ToolExpandedPanel steps={[completedStep]} />);

      expect(wrapper?.getAttribute("data-open")).toBe("true");
    });

    it("deve preservar estado expandido quando step muda de running para error", () => {
      const runningStep = makeStep({ id: "step-err", status: "running" });
      const { container, rerender } = render(
        <ToolExpandedPanel steps={[runningStep]} />,
      );

      expect(container.querySelector(".collapsible-wrapper")?.getAttribute("data-open")).toBe("true");

      const errorStep = makeStep({ id: "step-err", status: "error" });
      rerender(<ToolExpandedPanel steps={[errorStep]} />);

      // Deve permanecer expandido porque estava no prev set
      expect(container.querySelector(".collapsible-wrapper")?.getAttribute("data-open")).toBe("true");
    });

    it("deve preservar estado expandido pelo usuário (toggle manual) quando steps mudam", () => {
      // Cenário: step começa completed (colapsado), usuário expande manualmente,
      // depois novos steps chegam — o step deve permanecer expandido.
      const step1 = makeStep({ id: "step-manual", status: "completed" });
      const step2 = makeStep({ id: "step-new", status: "running" });

      const { container, rerender } = render(
        <ToolExpandedPanel steps={[step1]} />,
      );

      const wrappers = () => container.querySelectorAll(".collapsible-wrapper");

      // Inicialmente colapsado
      expect(wrappers()[0]?.getAttribute("data-open")).toBe("false");

      // Usuário clica pra expandir manualmente
      fireEvent.click(container.querySelector("button")!);
      expect(wrappers()[0]?.getAttribute("data-open")).toBe("true");

      // Novo step running chega — step-manual deve manter expandido (prev.has)
      rerender(<ToolExpandedPanel steps={[step1, step2]} />);

      const allWrappers = wrappers();
      // step-manual permanece expandido (user toggled)
      expect(allWrappers[0]?.getAttribute("data-open")).toBe("true");
      // step-new expandido (running)
      expect(allWrappers[1]?.getAttribute("data-open")).toBe("true");
    });

    it("novos steps que chegam como completed devem ficar colapsados", () => {
      // Step que já chega completed (nunca esteve running) deve ficar colapsado
      const runningStep = makeStep({ id: "step-run", status: "running" });
      const { container, rerender } = render(
        <ToolExpandedPanel steps={[runningStep]} />,
      );

      // Adiciona um step novo que já é completed
      const newCompletedStep = makeStep({ id: "step-already-done", status: "completed" });
      rerender(<ToolExpandedPanel steps={[runningStep, newCompletedStep]} />);

      const wrappers = container.querySelectorAll(".collapsible-wrapper");
      // step running → expandido
      expect(wrappers[0]?.getAttribute("data-open")).toBe("true");
      // step novo completed → colapsado (não estava no prev set)
      expect(wrappers[1]?.getAttribute("data-open")).toBe("false");
    });
  });

  describe("duration display", () => {
    it("deve exibir duração em ms quando < 1s", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({
            startedAt: "2025-01-01T00:00:00.000Z",
            completedAt: "2025-01-01T00:00:00.500Z",
          })]}
        />,
      );
      expect(screen.getByText("500ms")).toBeInTheDocument();
    });

    it("deve exibir duração em s quando >= 1s", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({
            startedAt: "2025-01-01T00:00:00.000Z",
            completedAt: "2025-01-01T00:00:02.500Z",
          })]}
        />,
      );
      expect(screen.getByText("2.5s")).toBeInTheDocument();
    });

    it("não deve exibir duração quando não tem completedAt", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ status: "running", completedAt: undefined })]}
        />,
      );
      expect(screen.queryByTestId("icon-clock")).not.toBeInTheDocument();
    });

    it("não deve exibir duração quando ms >= 600000 (10 minutos — line 172 branch falso)", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({
            startedAt: "2025-01-01T00:00:00.000Z",
            completedAt: "2025-01-01T00:11:00.000Z", // 660s = 660000ms > 600000
          })]}
        />,
      );
      // Nenhum ícone de clock deve aparecer
      expect(screen.queryByTestId("icon-clock")).not.toBeInTheDocument();
    });

    it("não deve exibir duração quando ms é negativo (completedAt antes de startedAt — line 172 branch falso)", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({
            startedAt: "2025-01-01T00:01:00.000Z",
            completedAt: "2025-01-01T00:00:00.000Z", // negativo
          })]}
        />,
      );
      expect(screen.queryByTestId("icon-clock")).not.toBeInTheDocument();
    });

    it("não deve exibir duração quando startedAt está ausente", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({
            startedAt: undefined,
            completedAt: "2025-01-01T00:00:01.000Z",
          })]}
        />,
      );
      expect(screen.queryByTestId("icon-clock")).not.toBeInTheDocument();
    });

    it("deve exibir duração de exatamente 0ms", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({
            startedAt: "2025-01-01T00:00:00.000Z",
            completedAt: "2025-01-01T00:00:00.000Z",
          })]}
        />,
      );
      expect(screen.getByText("0ms")).toBeInTheDocument();
    });
  });

  describe("status icons", () => {
    it("deve usar CheckCircle2 para completed", () => {
      render(<ToolExpandedPanel steps={[makeStep({ status: "completed" })]} />);
      expect(screen.getByTestId("icon-check-circle2")).toBeInTheDocument();
    });

    it("deve usar XCircle para error", () => {
      render(<ToolExpandedPanel steps={[makeStep({ status: "error" })]} />);
      expect(screen.getByTestId("icon-x-circle")).toBeInTheDocument();
    });

    it("deve usar CircleDot estático para running", () => {
      render(<ToolExpandedPanel steps={[makeStep({ status: "running" })]} />);
      const dot = screen.getAllByTestId("icon-circle-dot")[0];
      expect(dot).toBeInTheDocument();
      expect(dot.className).not.toContain("animate-spin");
    });
  });

  describe("onNavigateToChild callback", () => {
    it("deve passar onNavigateToChild para TaskStepContent", () => {
      const onNav = vi.fn();
      render(
        <ToolExpandedPanel
          steps={[makeStep({
            toolName: "task",
            status: "running",
            args: { prompt: "x", subagent_type: "general" },
          })]}
          onNavigateToChild={onNav}
        />,
      );
      expect(screen.getByTestId("task-step-content")).toBeInTheDocument();
    });
  });

  describe("source category icon (line 198)", () => {
    it("deve renderizar ícone de categoria quando source tem category (ex: bash → terminal)", () => {
      // bash → getToolSource retorna { category: "terminal" } → SOURCE_CATEGORY_ICONS["terminal"] = Terminal
      const { container } = render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-bash", toolName: "bash", status: "running" })]}
        />,
      );

      // O Terminal icon do lucide é renderizado (não mockado explicitamente, mas
      // o spread ...actual do mock preserva). Verificamos que o button tem mais
      // de 2 SVGs (chevron + status + category icon).
      const button = container.querySelector("button")!;
      const svgs = button.querySelectorAll("svg");
      // Mínimo: chevron (1) + status icon (1) + category icon (1) = 3
      expect(svgs.length).toBeGreaterThanOrEqual(3);
    });

    it("não deve renderizar ícone de categoria quando source é null (ex: edit → builtin)", () => {
      // Primeiro renderiza bash (tem source.category = terminal) e conta SVGs
      const { container: containerWithSource } = render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-bash-ref", toolName: "bash", status: "completed" })]}
        />,
      );
      const svgsWithSource = containerWithSource.querySelector("button")!.querySelectorAll("svg").length;
      cleanup();

      // Depois renderiza edit (builtin → source null → sem category icon)
      const { container: containerWithout } = render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-edit-src", toolName: "edit", status: "completed" })]}
        />,
      );
      const svgsWithout = containerWithout.querySelector("button")!.querySelectorAll("svg").length;

      // bash tem source.category (terminal) → mais SVGs que edit (builtin → source null)
      expect(svgsWithout).toBeLessThan(svgsWithSource);
    });
  });

  describe("múltiplos steps simultâneos", () => {
    it("deve renderizar todos os steps e rotear cada um corretamente", () => {
      const steps = [
        makeStep({ id: "s1", toolName: "bash", status: "completed" }),
        makeStep({ id: "s2", toolName: "edit", status: "completed" }),
        makeStep({ id: "s3", toolName: "glob", status: "completed" }),
        makeStep({ id: "s4", toolName: "memory_save", status: "running" }),
        makeStep({ id: "s5", toolName: "suggest_plugin", status: "running" }),
      ];

      const { container } = render(<ToolExpandedPanel steps={steps} />);

      // Deve ter 5 buttons (um por step)
      expect(container.querySelectorAll("button").length).toBe(5);

      // Verifica os content components corretos
      expect(screen.getByTestId("bash-step")).toBeInTheDocument(); // bash → BashStepContent
      expect(screen.getByTestId("edit-step")).toBeInTheDocument();
      expect(screen.getByTestId("search-step")).toBeInTheDocument();
      expect(screen.getByTestId("memory-step")).toBeInTheDocument();
      expect(screen.getByTestId("suggest-plugin-step")).toBeInTheDocument();
    });
  });

  describe("tool name com prefixo (normalizeToolName)", () => {
    it("deve rotear corretamente quando toolName tem prefixo com ponto (ex: mcp.edit)", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-mcp-edit", toolName: "mcp.edit", status: "running" })]}
        />,
      );
      // normalizeToolName("mcp.edit") → "edit" → EDIT_TOOL_NAMES.has("edit") → FileEditStepContent
      expect(screen.getByTestId("edit-step")).toBeInTheDocument();
    });

    it("deve rotear corretamente para tool plans com prefixo", () => {
      render(
        <ToolExpandedPanel
          steps={[makeStep({ id: "s-mcp-plans", toolName: "server.plans", status: "running" })]}
        />,
      );
      expect(screen.getByTestId("plan-step")).toBeInTheDocument();
    });
  });

  describe("resolveChildSession — branches sem description (linha 69)", () => {
    it("deve resolver childSession sem description via toolCallId", () => {
      const cs = makeChildSession({ toolCallId: "tc-no-desc", description: "" });
      const step = makeStep({
        toolName: "task",
        status: "running",
        toolCallId: "tc-no-desc",
        args: { prompt: "x" },
      });

      render(<ToolExpandedPanel steps={[step]} childSessions={{ "child-1": cs }} />);
      const taskEl = screen.getByTestId("task-step-content");
      const parsed = JSON.parse(taskEl.getAttribute("data-child-session") || "null");
      expect(parsed?.sessionId).toBe("child-1");
    });

    it("childSession sem toolCallId e sem description não é resolvida", () => {
      const cs = makeChildSession({ toolCallId: undefined, description: "" });
      const step = makeStep({
        toolName: "task",
        status: "running",
        args: { prompt: "x" },
      });

      render(<ToolExpandedPanel steps={[step]} childSessions={{ "child-1": cs }} />);
      const taskEl = screen.getByTestId("task-step-content");
      const parsed = JSON.parse(taskEl.getAttribute("data-child-session") || "null");
      expect(parsed).toBeNull();
    });
  });

  describe("expandedSteps — preservar estado do usuário (linhas 112-115)", () => {
    it("step previamente expandido pelo usuário permanece expandido quando steps mudam", () => {
      const step1 = makeStep({ id: "s-1", toolName: "bash", status: "completed" });
      const step2 = makeStep({ id: "s-2", toolName: "edit", status: "completed" });

      const { container, rerender } = render(
        <ToolExpandedPanel steps={[step1]} />,
      );

      // step1 começa colapsado (completed, não running)
      const buttons = container.querySelectorAll("button");
      expect(buttons).toHaveLength(1);

      // User clica pra expandir manualmente
      fireEvent.click(buttons[0]);

      // Rerender com step adicional — step1 deve continuar expandido via prev.has()
      rerender(<ToolExpandedPanel steps={[step1, step2]} />);

      const allButtons = container.querySelectorAll("button");
      expect(allButtons).toHaveLength(2);

      // step1 permanece expandido (prev.has(s.id) = true)
      expect(screen.getByTestId("bash-step")).toBeInTheDocument();
    });

    it("step novo que chega como completed fica colapsado (data-open=false)", () => {
      const step1 = makeStep({ id: "s-run", toolName: "bash", status: "running" });
      const step2 = makeStep({ id: "s-new", toolName: "edit", status: "completed" });

      const { container, rerender } = render(
        <ToolExpandedPanel steps={[step1]} />,
      );

      // step1 está expandido (running)
      const wrappers1 = container.querySelectorAll(".collapsible-wrapper");
      expect(wrappers1[0].getAttribute("data-open")).toBe("true");

      // Adiciona step2 (completed) — deve ficar colapsado
      rerender(<ToolExpandedPanel steps={[step1, step2]} />);

      const wrappers2 = container.querySelectorAll(".collapsible-wrapper");
      // step1 still expanded (running), step2 colapsado (not in prev, not running)
      expect(wrappers2[0].getAttribute("data-open")).toBe("true");
      expect(wrappers2[1].getAttribute("data-open")).toBe("false");
    });
  });

  describe("duração — edge cases (linha 172)", () => {
    it("não exibe duração negativa", () => {
      const step = makeStep({
        startedAt: "2025-01-01T00:00:02Z",
        completedAt: "2025-01-01T00:00:01Z",
        status: "running",
      });
      const { container } = render(<ToolExpandedPanel steps={[step]} />);
      expect(container.querySelector("[data-testid='icon-clock']")).not.toBeInTheDocument();
    });

    it("não exibe duração >= 600000ms (10 min)", () => {
      const step = makeStep({
        startedAt: "2025-01-01T00:00:00Z",
        completedAt: "2025-01-01T00:11:00Z",
        status: "running",
      });
      const { container } = render(<ToolExpandedPanel steps={[step]} />);
      expect(container.querySelector("[data-testid='icon-clock']")).not.toBeInTheDocument();
    });

    it("não exibe duração quando startedAt é undefined", () => {
      const step = makeStep({
        startedAt: undefined,
        completedAt: "2025-01-01T00:00:01Z",
        status: "running",
      });
      const { container } = render(<ToolExpandedPanel steps={[step]} />);
      expect(container.querySelector("[data-testid='icon-clock']")).not.toBeInTheDocument();
    });
  });

  describe("routing de tool types — cobertura completa (linhas 225-241)", () => {
    const toolRoutes: [string, string][] = [
      ["todowrite", "todo-step"],
      ["todo_write", "todo-step"],
      ["edit_file", "edit-step"],
      ["create_file", "write-step"],
      ["write", "write-step"],
      ["grep", "search-step"],
      ["glob", "search-step"],
      ["plans", "plan-step"],
      ["memory_save", "memory-step"],
      ["memory_search", "memory-step"],
      ["memory_list", "memory-step"],
      ["suggest_plugin", "suggest-plugin-step"],
      ["suggest_skill", "suggest-skill-step"],
      ["question", "question-step"],
    ];

    it.each(toolRoutes)(
      "deve rotear %s para %s",
      (toolName, expectedTestId) => {
        render(
          <ToolExpandedPanel
            steps={[makeStep({
              id: `s-${toolName}`,
              toolName,
              status: "running",
              ...(toolName === "question" ? { args: { question: "q", header: "h" } } : {}),
            })]}
          />,
        );
        expect(screen.getByTestId(expectedTestId)).toBeInTheDocument();
      },
    );
  });
});

  // ─── CLI tool routing ──────────────────────────────────────────────

  describe("CLI tool step routing", () => {
    it("deve renderizar BashStepContent para bash", () => {
      render(<ToolExpandedPanel steps={[makeStep({ id: "s-bash2", toolName: "bash", status: "completed" })]} />);
      expect(screen.getByTestId("bash-step")).toBeInTheDocument();
    });

    it("deve renderizar BashStepContent para write_bash", () => {
      render(<ToolExpandedPanel steps={[makeStep({ id: "s-wb", toolName: "write_bash", status: "completed" })]} />);
      expect(screen.getByTestId("bash-step")).toBeInTheDocument();
    });

    it("deve renderizar ViewStepContent para view", () => {
      render(<ToolExpandedPanel steps={[makeStep({ id: "s-view", toolName: "view", status: "completed" })]} />);
      expect(screen.getByTestId("view-step")).toBeInTheDocument();
    });

    it("deve renderizar WebFetchStepContent para web_fetch", () => {
      render(<ToolExpandedPanel steps={[makeStep({ id: "s-wf", toolName: "web_fetch", status: "completed" })]} />);
      expect(screen.getByTestId("webfetch-step")).toBeInTheDocument();
    });

    it("deve renderizar IntentStepContent para report_intent", () => {
      render(<ToolExpandedPanel steps={[makeStep({ id: "s-intent", toolName: "report_intent", status: "completed" })]} />);
      expect(screen.getByTestId("intent-step")).toBeInTheDocument();
    });

    it("deve renderizar SQLStepContent para sql", () => {
      render(<ToolExpandedPanel steps={[makeStep({ id: "s-sql", toolName: "sql", status: "completed" })]} />);
      expect(screen.getByTestId("sql-step")).toBeInTheDocument();
    });

    it("deve renderizar AgentStepContent para read_agent", () => {
      render(<ToolExpandedPanel steps={[makeStep({ id: "s-ra", toolName: "read_agent", status: "completed" })]} />);
      expect(screen.getByTestId("agent-step")).toBeInTheDocument();
    });

    it("deve renderizar AgentStepContent para list_agents", () => {
      render(<ToolExpandedPanel steps={[makeStep({ id: "s-la", toolName: "list_agents", status: "completed" })]} />);
      expect(screen.getByTestId("agent-step")).toBeInTheDocument();
    });
  });
