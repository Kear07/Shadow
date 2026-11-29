/**
 * Testes de renderização do PostBubbleWidgets.
 *
 * Cenários cobertos:
 * - Renderiza InlineTodoSummary quando hasTools + toolSteps
 * - Renderiza AgentsPanel quando hasSubAgents + toolSteps
 * - Renderiza InlinePlanSummary quando hasPlanStep retorna true
 * - Renderiza PluginSuggestionCard para cada plugin suggestion
 * - Renderiza SkillSuggestionCard para cada skill suggestion
 * - Renderiza QuestionChoice para perguntas respondidas
 * - Não renderiza nada quando tudo vazio
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));

// Mock todos os child components
const mockHasPlanStep = vi.fn(() => false);

vi.mock("../ToolDetails", () => ({
  InlineTodoSummary: ({ toolSteps, isLastTodoMessage }: any) => (
    <div data-testid="inline-todo-summary" data-last={isLastTodoMessage} data-steps={toolSteps.length} />
  ),
  InlinePlanSummary: ({ toolSteps }: any) => (
    <div data-testid="inline-plan-summary" data-steps={toolSteps.length} />
  ),
  hasPlanStep: (..._args: unknown[]) => mockHasPlanStep(),
}));

vi.mock("../SubAgentCard", () => ({
  AgentsPanel: ({ toolSteps, childSessions, onNavigateToChild }: any) => (
    <div data-testid="agents-panel" data-steps={toolSteps.length} />
  ),
}));

vi.mock("../PluginSuggestionCard", () => ({
  PluginSuggestionCard: ({ data }: any) => (
    <div data-testid={`plugin-suggestion-${data.pluginId}`}>{data.name}</div>
  ),
}));

vi.mock("../SkillSuggestionCard", () => ({
  SkillSuggestionCard: ({ data }: any) => (
    <div data-testid={`skill-suggestion-${data.skillId}`}>{data.name}</div>
  ),
}));

vi.mock("../QuestionChoice", () => ({
  QuestionChoice: ({ question, answered }: any) => (
    <div data-testid="question-choice" data-answered={answered}>{question}</div>
  ),
}));

vi.mock("@/lib/question-utils", () => ({
  deriveAnsweredQuestions: vi.fn(),
}));

import { PostBubbleWidgets } from "../PostBubbleWidgets";
import type { ToolStep } from "@shadow/shared";
import type { PluginSuggestionData, SkillSuggestionData } from "../useSuggestions";

function makeToolStep(overrides?: Partial<ToolStep>): ToolStep {
  return {
    id: "ts-1",
    toolName: "bash",
    status: "completed",
    startedAt: "2026-01-01T00:00:00Z",
    completedAt: "2026-01-01T00:00:01Z",
    toolCallId: "tc-1",
    ...overrides,
  };
}

const baseProps = {
  isLastTodoMessage: false,
  hasSubAgents: false,
  pluginSuggestions: [] as PluginSuggestionData[],
  skillSuggestions: [] as SkillSuggestionData[],
  answeredQuestions: [] as ReturnType<typeof import("@/lib/question-utils").deriveAnsweredQuestions>,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PostBubbleWidgets", () => {
  it("não renderiza nada quando tudo vazio", () => {
    const { container } = render(<PostBubbleWidgets {...baseProps} />);
    expect(container.innerHTML).toBe("");
  });

  it("renderiza InlineTodoSummary quando toolSteps presente", () => {
    render(
      <PostBubbleWidgets
        {...baseProps}
        toolSteps={[makeToolStep()]}
        isLastTodoMessage={true}
      />,
    );
    const todo = screen.getByTestId("inline-todo-summary");
    expect(todo).toBeTruthy();
    expect(todo.getAttribute("data-last")).toBe("true");
  });

  it("renderiza AgentsPanel quando hasSubAgents + toolSteps", () => {
    render(
      <PostBubbleWidgets
        {...baseProps}
        toolSteps={[makeToolStep()]}
        hasSubAgents={true}
      />,
    );
    expect(screen.getByTestId("agents-panel")).toBeTruthy();
  });

  it("NÃO renderiza AgentsPanel quando hasSubAgents false", () => {
    render(
      <PostBubbleWidgets
        {...baseProps}
        toolSteps={[makeToolStep()]}
        hasSubAgents={false}
      />,
    );
    expect(screen.queryByTestId("agents-panel")).toBeNull();
  });

  it("renderiza InlinePlanSummary quando hasPlanStep retorna true", () => {
    mockHasPlanStep.mockReturnValue(true);
    render(
      <PostBubbleWidgets
        {...baseProps}
        toolSteps={[makeToolStep({ toolName: "plans" })]}
      />,
    );
    expect(screen.getByTestId("inline-plan-summary")).toBeTruthy();
  });

  it("NÃO renderiza InlinePlanSummary quando hasPlanStep retorna false", () => {
    mockHasPlanStep.mockReturnValue(false);
    render(
      <PostBubbleWidgets
        {...baseProps}
        toolSteps={[makeToolStep()]}
      />,
    );
    expect(screen.queryByTestId("inline-plan-summary")).toBeNull();
  });

  it("renderiza PluginSuggestionCards", () => {
    const plugins: PluginSuggestionData[] = [
      { pluginId: "p1", name: "Plugin A", description: "desc", version: "1.0.0", downloadUrl: "https://a", reason: "r" },
      { pluginId: "p2", name: "Plugin B", description: "desc", version: "2.0.0", downloadUrl: "https://b", reason: "r" },
    ];
    render(<PostBubbleWidgets {...baseProps} pluginSuggestions={plugins} />);
    expect(screen.getByTestId("plugin-suggestion-p1")).toBeTruthy();
    expect(screen.getByTestId("plugin-suggestion-p2")).toBeTruthy();
    expect(screen.getByText("Plugin A")).toBeTruthy();
    expect(screen.getByText("Plugin B")).toBeTruthy();
  });

  it("renderiza SkillSuggestionCards", () => {
    const skills: SkillSuggestionData[] = [
      { skillId: "s1", name: "Skill X", description: "d", version: "1.0.0", downloadUrl: "https://x", reason: "r" },
    ];
    render(<PostBubbleWidgets {...baseProps} skillSuggestions={skills} />);
    expect(screen.getByTestId("skill-suggestion-s1")).toBeTruthy();
    expect(screen.getByText("Skill X")).toBeTruthy();
  });

  it("renderiza perguntas respondidas", () => {
    const answered = [
      {
        stepId: "step-1",
        questionsWithAnswers: [
          { question: "Qual linguagem?", header: "", selectedAnswers: ["TypeScript"] },
        ],
      },
    ];
    render(<PostBubbleWidgets {...baseProps} answeredQuestions={answered} />);
    expect(screen.getByTestId("question-choice")).toBeTruthy();
    expect(screen.getByText("Qual linguagem?")).toBeTruthy();
  });

  it("renderiza múltiplas perguntas respondidas com múltiplos QAs", () => {
    const answered = [
      {
        stepId: "step-1",
        questionsWithAnswers: [
          { question: "Pergunta 1?", header: "", selectedAnswers: ["A"] },
          { question: "Pergunta 2?", header: "", selectedAnswers: ["B", "C"] },
        ],
      },
    ];
    render(<PostBubbleWidgets {...baseProps} answeredQuestions={answered} />);
    const choices = screen.getAllByTestId("question-choice");
    expect(choices).toHaveLength(2);
  });
});
