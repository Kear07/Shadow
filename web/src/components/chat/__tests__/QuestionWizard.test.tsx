/**
 * Testes de renderização do QuestionWizard — wizard de perguntas multi-etapas.
 *
 * Cenários cobertos:
 * - Renderiza pergunta e opções básicas
 * - Exibe "Pergunta pendente" no header
 * - NÃO exibe step counter quando 1 etapa
 * - Exibe step counter "1/2" quando 2 etapas
 * - Queue badge "+2 na fila" quando queueSize=3
 * - NÃO exibe queue badge quando queueSize=1
 * - Seleção única: clicar opção seleciona e desmarca anterior
 * - Seleção múltipla: clicar múltiplas opções acumula
 * - Botão Pular chama onReject
 * - Botão Pular NÃO aparece sem onReject
 * - onStateChange é chamado com estado atualizado
 * - Multi-step: ArrowRight avança etapa
 * - Multi-step: ArrowLeft volta etapa (não exibido na 1ª)
 * - Multi-step: advance na última etapa retorna todas as respostas
 * - Reset ao mudar request.id
 * - Timeout bar: após timeout elapsar, chama onReject
 * - Timeout bar cleanup: effect limpa interval ao desmontar
 * - Opções com scroll: > 5 opções → container tem maxHeight
 * - Step progress bar visível apenas em multi-step
 * - ArrowRight desabilitado quando não há seleção (hasAnswer=false)
 * - Scroll em perguntas longas: container tem max-height + overflow-y-auto
 * - Keyboard: focusedIndex exposto no onStateChange
 * - Keyboard: setFocusedIndex atualiza visual de foco (ring)
 * - Keyboard: toggleOption exposto funciona pra selecionar opções
 * - Keyboard: optionsCount reflete total de opções da etapa
 * - Keyboard: focusedIndex reseta ao mudar request.id
 * - Keyboard: focusedIndex reseta ao avançar step
 * - Keyboard: opções têm tabIndex={-1}
 * - Animação: root inicia na fase idle (height 0, sem transição)
 * - Animação: pointer-events-none quando dismissing
 * - Animação: onDismissEnd chamado no animationEnd na fase dismissing
 * - Animação: NÃO chama onDismissEnd quando não está dismissing
 * - Animação: NÃO chama onDismissEnd no animationEnd de outro elemento
 * - Animação: visual root tem grid animation wrapper com filho direto
 * - Foco: botões de opção previnem roubo de foco via onMouseDown preventDefault
 */
import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";

// ── Mocks (antes de importar o componente) ──────────────────────────────

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/components/MarkdownLazy", () => ({
  MarkdownLazyLight: ({ content }: { content: string }) => (
    <div data-testid="markdown-light">{content}</div>
  ),
}));

vi.mock("@/store/chat/question-actions", () => ({
  QUESTION_TIMEOUT_MS: 300000,
  QUESTION_TTL_MS: 330000,
  createAddPendingQuestion: vi.fn(() => vi.fn()),
  createRemovePendingQuestion: vi.fn(() => vi.fn()),
  createAnswerQuestion: vi.fn(() => vi.fn()),
  createRejectQuestion: vi.fn(() => vi.fn()),
  createCleanupStaleQuestions: vi.fn(() => vi.fn()),
}));

// ── Importações pós-mock ────────────────────────────────────────────────

import { QuestionWizard } from "../QuestionWizard";
import type { QuestionWizardState } from "../QuestionWizard";
import type { QuestionRequest } from "@shadow/shared";

// ── Helpers ─────────────────────────────────────────────────────────────

function makeRequest(overrides: Partial<QuestionRequest> = {}): QuestionRequest {
  return {
    id: "q-1",
    sessionID: "sess-1",
    receivedAt: Date.now(),
    questions: [
      {
        question: "Qual framework?",
        header: "Escolha",
        options: [
          { label: "React", description: "UI library" },
          { label: "Vue", description: "Progressive framework" },
        ],
        multiple: false,
        custom: true,
      },
    ],
    ...overrides,
  };
}

function makeMultiStepRequest(): QuestionRequest {
  return makeRequest({
    questions: [
      {
        question: "Qual framework?",
        header: "Passo 1",
        options: [
          { label: "React", description: "UI library" },
          { label: "Vue", description: "Progressive framework" },
        ],
        multiple: false,
        custom: true,
      },
      {
        question: "Qual banco?",
        header: "Passo 2",
        options: [
          { label: "Postgres", description: "Relacional" },
          { label: "Mongo", description: "NoSQL" },
        ],
        multiple: false,
        custom: true,
      },
    ],
  });
}

// ── Setup/Teardown ──────────────────────────────────────────────────────

describe("QuestionWizard — renderização", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  // ── Renderização básica ─────────────────────────────────────────────

  it("renderiza pergunta e opções básicas", () => {
    const req = makeRequest();
    render(<QuestionWizard request={req} />);

    expect(screen.getByTestId("markdown-light")).toHaveTextContent("Qual framework?");
    expect(screen.getByText("React")).toBeInTheDocument();
    expect(screen.getByText("Vue")).toBeInTheDocument();
    expect(screen.getByText("UI library")).toBeInTheDocument();
    expect(screen.getByText("Progressive framework")).toBeInTheDocument();
  });

  it('exibe "Pergunta pendente" no header', () => {
    const req = makeRequest();
    render(<QuestionWizard request={req} />);

    expect(screen.getByText("Pergunta pendente")).toBeInTheDocument();
  });

  // ── Step counter ────────────────────────────────────────────────────

  it("NÃO exibe step counter quando 1 etapa", () => {
    const req = makeRequest(); // 1 question
    render(<QuestionWizard request={req} />);

    expect(screen.queryByText("1/1")).not.toBeInTheDocument();
  });

  it('exibe step counter "1/2" quando 2 etapas', () => {
    const req = makeMultiStepRequest();
    render(<QuestionWizard request={req} />);

    expect(screen.getByText("1/2")).toBeInTheDocument();
  });

  // ── Queue badge ─────────────────────────────────────────────────────

  it('exibe queue badge "+2 na fila" quando queueSize=3', () => {
    const req = makeRequest();
    render(<QuestionWizard request={req} queueSize={3} />);

    expect(screen.getByText("+2 na fila")).toBeInTheDocument();
  });

  it("NÃO exibe queue badge quando queueSize=1", () => {
    const req = makeRequest();
    render(<QuestionWizard request={req} queueSize={1} />);

    expect(screen.queryByText(/na fila/)).not.toBeInTheDocument();
  });

  // ── Seleção única ───────────────────────────────────────────────────

  it("seleção única: clicar opção seleciona e desmarca anterior", async () => {
    const onStateChange = vi.fn();
    const req = makeRequest();
    render(<QuestionWizard request={req} onStateChange={onStateChange} />);

    // Seleciona "React"
    await act(async () => {
      fireEvent.click(screen.getByText("React"));
    });

    // Check icon aparece para React
    const checkIcons = screen.getAllByTestId("icon-check");
    expect(checkIcons).toHaveLength(1);

    // Seleciona "Vue" — deve desmarcar "React"
    await act(async () => {
      fireEvent.click(screen.getByText("Vue"));
    });

    const checkIconsAfter = screen.getAllByTestId("icon-check");
    expect(checkIconsAfter).toHaveLength(1);
  });

  // ── Seleção múltipla ────────────────────────────────────────────────

  it("seleção múltipla: clicar múltiplas opções acumula", async () => {
    const req = makeRequest({
      questions: [
        {
          question: "Quais linguagens?",
          header: "Multi",
          options: [
            { label: "TypeScript", description: "Typed JS" },
            { label: "Go", description: "Compiled" },
            { label: "Rust", description: "Memory safe" },
          ],
          multiple: true,
          custom: false,
        },
      ],
    });
    render(<QuestionWizard request={req} />);

    await act(async () => {
      fireEvent.click(screen.getByText("TypeScript"));
    });
    await act(async () => {
      fireEvent.click(screen.getByText("Go"));
    });

    const checkIcons = screen.getAllByTestId("icon-check");
    expect(checkIcons).toHaveLength(2);
  });

  // ── Pular / Rejeitar ────────────────────────────────────────────────

  it("botão Pular chama onReject", async () => {
    const onReject = vi.fn();
    const req = makeRequest();
    render(<QuestionWizard request={req} onReject={onReject} />);

    await act(async () => {
      fireEvent.click(screen.getByLabelText("Pular pergunta"));
    });

    expect(onReject).toHaveBeenCalledTimes(1);
  });

  it("botão Pular NÃO aparece sem onReject", () => {
    const req = makeRequest();
    render(<QuestionWizard request={req} />);

    expect(screen.queryByLabelText("Pular pergunta")).not.toBeInTheDocument();
  });

  // ── onStateChange ───────────────────────────────────────────────────

  it("onStateChange é chamado com estado atualizado ao selecionar opção", async () => {
    const onStateChange = vi.fn();
    const req = makeRequest();
    render(<QuestionWizard request={req} onStateChange={onStateChange} />);

    // O useEffect é chamado no mount
    expect(onStateChange).toHaveBeenCalled();

    const initialCall = onStateChange.mock.calls[0][0] as QuestionWizardState;
    expect(initialCall.step).toBe(0);
    expect(initialCall.totalSteps).toBe(1);
    expect(initialCall.isLast).toBe(true);
    expect(initialCall.hasAnswer).toBe(false);

    // Seleciona uma opção
    await act(async () => {
      fireEvent.click(screen.getByText("React"));
    });

    const lastCall = onStateChange.mock.calls[onStateChange.mock.calls.length - 1][0] as QuestionWizardState;
    expect(lastCall.hasAnswer).toBe(true);
    expect(lastCall.answers[0]).toContain("React");
    expect(typeof lastCall.advance).toBe("function");
  });

  // ── Multi-step navegação ────────────────────────────────────────────

  it("multi-step: ArrowRight avança etapa", async () => {
    const onStateChange = vi.fn();
    const req = makeMultiStepRequest();
    render(<QuestionWizard request={req} onStateChange={onStateChange} />);

    // Confirma step 1
    expect(screen.getByText("Qual framework?")).toBeInTheDocument();

    // Seleciona opção pra habilitar ArrowRight
    await act(async () => {
      fireEvent.click(screen.getByText("React"));
    });

    // Clica ArrowRight
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Próxima etapa"));
    });

    // Agora deve mostrar pergunta do step 2
    expect(screen.getByTestId("markdown-light")).toHaveTextContent("Qual banco?");
    expect(screen.getByText("2/2")).toBeInTheDocument();
  });

  it("multi-step: ArrowLeft volta etapa (não exibido na 1ª)", async () => {
    const req = makeMultiStepRequest();
    render(<QuestionWizard request={req} />);

    // Na primeira etapa, ArrowLeft não deve existir
    expect(screen.queryByLabelText("Voltar etapa")).not.toBeInTheDocument();

    // Avança pro step 2
    await act(async () => {
      fireEvent.click(screen.getByText("React"));
    });
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Próxima etapa"));
    });

    // Agora ArrowLeft deve existir
    expect(screen.getByLabelText("Voltar etapa")).toBeInTheDocument();

    // Volta pro step 1
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Voltar etapa"));
    });

    expect(screen.getByTestId("markdown-light")).toHaveTextContent("Qual framework?");
    expect(screen.getByText("1/2")).toBeInTheDocument();
  });

  it("multi-step: advance na última etapa retorna todas as respostas", async () => {
    const onStateChange = vi.fn();
    const req = makeMultiStepRequest();
    render(<QuestionWizard request={req} onStateChange={onStateChange} />);

    // Step 1: seleciona React e avança
    await act(async () => {
      fireEvent.click(screen.getByText("React"));
    });
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Próxima etapa"));
    });

    // Step 2: seleciona Postgres
    await act(async () => {
      fireEvent.click(screen.getByText("Postgres"));
    });

    // Pega o advance do último onStateChange
    const lastCall = onStateChange.mock.calls[onStateChange.mock.calls.length - 1][0] as QuestionWizardState;
    expect(lastCall.isLast).toBe(true);

    let result: string[][] | null = null;
    await act(async () => {
      result = lastCall.advance();
    });

    // Na última etapa, advance retorna as respostas finais
    expect(result).not.toBeNull();
    expect(result![0]).toContain("React");
    expect(result![1]).toContain("Postgres");
  });

  // ── Reset ao mudar request.id ───────────────────────────────────────

  it("reseta step e answers ao mudar request.id", async () => {
    const onStateChange = vi.fn();
    const req = makeMultiStepRequest();
    const { rerender } = render(
      <QuestionWizard request={req} onStateChange={onStateChange} />,
    );

    // Avança pro step 2
    await act(async () => {
      fireEvent.click(screen.getByText("React"));
    });
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Próxima etapa"));
    });

    expect(screen.getByText("2/2")).toBeInTheDocument();

    // Muda request.id — deve resetar
    const newReq = makeMultiStepRequest();
    newReq.id = "q-2";

    await act(async () => {
      rerender(<QuestionWizard request={newReq} onStateChange={onStateChange} />);
    });

    expect(screen.getByText("1/2")).toBeInTheDocument();
  });

  // ── Timeout bar ─────────────────────────────────────────────────────

  it("timeout bar: após timeout elapsar, chama onReject", () => {
    const onReject = vi.fn();
    const req = makeRequest({ receivedAt: Date.now() });
    render(<QuestionWizard request={req} onReject={onReject} />);

    // QUESTION_TIMEOUT_MS = 300000 (300s). Avança o tempo além do timeout.
    act(() => {
      vi.advanceTimersByTime(300_000 + 500);
    });

    expect(onReject).toHaveBeenCalledTimes(1);
  });

  it("timeout bar cleanup: effect limpa interval ao desmontar", () => {
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");
    const onReject = vi.fn();
    const req = makeRequest();
    const { unmount } = render(<QuestionWizard request={req} onReject={onReject} />);

    const callCountBefore = clearIntervalSpy.mock.calls.length;

    unmount();

    // clearInterval deve ter sido chamado no cleanup do effect
    expect(clearIntervalSpy.mock.calls.length).toBeGreaterThan(callCountBefore);

    clearIntervalSpy.mockRestore();
  });

  // ── Opções com scroll ───────────────────────────────────────────────

  it("opções com scroll: > 5 opções → max-h-[50vh] no wrapper interno", () => {
    const req = makeRequest({
      questions: [
        {
          question: "Muitas opções?",
          header: "Scroll",
          options: [
            { label: "A", description: "desc" },
            { label: "B", description: "desc" },
            { label: "C", description: "desc" },
            { label: "D", description: "desc" },
            { label: "E", description: "desc" },
            { label: "F", description: "desc" },
          ],
          multiple: false,
          custom: false,
        },
      ],
    });
    const { container } = render(<QuestionWizard request={req} />);

    // O wrapper interno (min-h-0 overflow-hidden) tem max-h-[50vh]
    const inner = container.querySelector(".overflow-hidden")!;
    expect(inner.className).toContain("max-h-[50vh]");
  });

  // ── Step progress bar ───────────────────────────────────────────────

  it("step progress bar visível apenas em multi-step", () => {
    const req = makeRequest(); // 1 etapa
    const { container, rerender } = render(<QuestionWizard request={req} />);

    // Single step: não deve ter o progress bar (h-[2px] bg-border/30)
    // O timeout bar tem bg-border/20, o step progress bar tem bg-border/30
    const stepProgressBars = container.querySelectorAll(".bg-border\\/30");
    expect(stepProgressBars).toHaveLength(0);

    // Multi-step: deve ter o progress bar
    const multiReq = makeMultiStepRequest();
    rerender(<QuestionWizard request={multiReq} />);

    const stepProgressBarsAfter = container.querySelectorAll(".bg-border\\/30");
    expect(stepProgressBarsAfter).toHaveLength(1);
  });

  // ── ArrowRight desabilitado ─────────────────────────────────────────

  it("ArrowRight desabilitado quando não há seleção (hasAnswer=false)", () => {
    const req = makeMultiStepRequest();
    render(<QuestionWizard request={req} />);

    const nextButton = screen.getByLabelText("Próxima etapa");
    expect(nextButton).toBeDisabled();
  });

  // ── Scroll em perguntas longas ──────────────────────────────────────

  it("área scrollável contém pergunta e opções com overflow-y-auto", () => {
    const longText = "Texto muito longo. ".repeat(200);
    const req = makeRequest({
      questions: [
        {
          question: longText,
          header: "Longa",
          options: [{ label: "Ok", description: "Confirmar" }],
          multiple: false,
          custom: false,
        },
      ],
    });
    const { container } = render(<QuestionWizard request={req} />);

    // A área scrollável (flex-1 min-h-0) contém pergunta e opções
    const scrollArea = container.querySelector(".overflow-y-auto.overscroll-contain")!;
    expect(scrollArea).toBeTruthy();
    expect(scrollArea.className).toContain("flex-1");
    expect(scrollArea.className).toContain("min-h-0");
  });

  // ── Keyboard navigation ─────────────────────────────────────────────

  it("onStateChange expõe focusedIndex, setFocusedIndex, toggleOption e optionsCount", () => {
    const onStateChange = vi.fn();
    const req = makeRequest();
    render(<QuestionWizard request={req} onStateChange={onStateChange} />);

    const state = onStateChange.mock.calls[0][0] as QuestionWizardState;
    expect(state.focusedIndex).toBe(-1);
    expect(typeof state.setFocusedIndex).toBe("function");
    expect(typeof state.toggleOption).toBe("function");
    expect(state.optionsCount).toBe(2);
  });

  it("setFocusedIndex atualiza visual de foco (ring) na opção", async () => {
    const onStateChange = vi.fn();
    const req = makeRequest();
    render(<QuestionWizard request={req} onStateChange={onStateChange} />);

    // Seta focusedIndex para 0 via callback
    await act(async () => {
      const state = onStateChange.mock.calls[onStateChange.mock.calls.length - 1][0] as QuestionWizardState;
      state.setFocusedIndex(0);
    });

    // O botão da primeira opção deve ter a classe de foco
    const reactButton = screen.getByText("React").closest("button")!;
    expect(reactButton.className).toContain("ring-2");
    expect(reactButton.className).toContain("ring-primary");

    // O segundo botão NÃO deve ter a classe de foco
    const vueButton = screen.getByText("Vue").closest("button")!;
    expect(vueButton.className).not.toContain("ring-2");
  });

  it("toggleOption exposto via onStateChange seleciona opções corretamente", async () => {
    const onStateChange = vi.fn();
    const req = makeRequest();
    render(<QuestionWizard request={req} onStateChange={onStateChange} />);

    // Chama toggleOption("React") via state exposto
    await act(async () => {
      const state = onStateChange.mock.calls[onStateChange.mock.calls.length - 1][0] as QuestionWizardState;
      state.toggleOption("React");
    });

    // Deve ter selecionado React
    const lastState = onStateChange.mock.calls[onStateChange.mock.calls.length - 1][0] as QuestionWizardState;
    expect(lastState.answers[0]).toContain("React");
    expect(lastState.hasAnswer).toBe(true);
  });

  it("focusedIndex reseta ao mudar request.id", async () => {
    const onStateChange = vi.fn();
    const req = makeRequest();
    const { rerender } = render(
      <QuestionWizard request={req} onStateChange={onStateChange} />,
    );

    // Seta focusedIndex para 1
    await act(async () => {
      const state = onStateChange.mock.calls[onStateChange.mock.calls.length - 1][0] as QuestionWizardState;
      state.setFocusedIndex(1);
    });

    // Confirma que está em 1
    let state = onStateChange.mock.calls[onStateChange.mock.calls.length - 1][0] as QuestionWizardState;
    expect(state.focusedIndex).toBe(1);

    // Muda request.id → deve resetar para -1
    const newReq = makeRequest();
    newReq.id = "q-new";
    await act(async () => {
      rerender(<QuestionWizard request={newReq} onStateChange={onStateChange} />);
    });

    state = onStateChange.mock.calls[onStateChange.mock.calls.length - 1][0] as QuestionWizardState;
    expect(state.focusedIndex).toBe(-1);
  });

  it("focusedIndex reseta ao avançar step", async () => {
    const onStateChange = vi.fn();
    const req = makeMultiStepRequest();
    render(<QuestionWizard request={req} onStateChange={onStateChange} />);

    // Seta focusedIndex para 1
    await act(async () => {
      const state = onStateChange.mock.calls[onStateChange.mock.calls.length - 1][0] as QuestionWizardState;
      state.setFocusedIndex(1);
    });

    // Seleciona opção e avança
    await act(async () => {
      fireEvent.click(screen.getByText("React"));
    });
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Próxima etapa"));
    });

    // No step 2 o focusedIndex deve ser -1
    const state = onStateChange.mock.calls[onStateChange.mock.calls.length - 1][0] as QuestionWizardState;
    expect(state.focusedIndex).toBe(-1);
  });

  it("botões de opção têm tabIndex={-1} para desabilitar navegação via Tab", () => {
    const req = makeRequest();
    render(<QuestionWizard request={req} />);

    const reactButton = screen.getByText("React").closest("button")!;
    const vueButton = screen.getByText("Vue").closest("button")!;

    expect(reactButton.tabIndex).toBe(-1);
    expect(vueButton.tabIndex).toBe(-1);
  });

  // ── Animação slide (CSS @keyframes: qw-enter / qw-exit) ──

  it("root usa classe qw-enter ao montar (animação via @keyframes)", () => {
    const req = makeRequest();
    const { container } = render(<QuestionWizard request={req} />);

    const root = container.firstElementChild! as HTMLElement;
    expect(root.className).toContain("grid");
    expect(root.className).toContain("qw-enter");
    expect(root.className).not.toContain("qw-exit");
  });

  it("root tem pointer-events-none quando dismissing=true", () => {
    const req = makeRequest();
    const { container } = render(<QuestionWizard request={req} dismissing />);

    const root = container.firstElementChild! as HTMLElement;
    expect(root.className).toContain("pointer-events-none");
  });

  it("chama onDismissEnd quando animação de saída (qw-exit) termina", () => {
    const onDismissEnd = vi.fn();
    const req = makeRequest();
    const { container } = render(
      <QuestionWizard request={req} dismissing onDismissEnd={onDismissEnd} />,
    );

    const root = container.firstElementChild!;
    expect(root.className).toContain("qw-exit");

    // Disparar animationend — simula fim da animação CSS de collapse
    const evt = new Event("animationend", { bubbles: true });
    act(() => { root.dispatchEvent(evt); });

    expect(onDismissEnd).toHaveBeenCalledTimes(1);
  });

  it("NÃO chama onDismissEnd no animationend quando não está dismissing", () => {
    const onDismissEnd = vi.fn();
    const req = makeRequest();
    const { container } = render(
      <QuestionWizard request={req} onDismissEnd={onDismissEnd} />,
    );

    const root = container.firstElementChild!;
    expect(root.className).toContain("qw-enter");

    // Disparar animationend — simula fim da animação CSS de expand
    const evt = new Event("animationend", { bubbles: true });
    act(() => { root.dispatchEvent(evt); });

    // Não está dismissing → onDismissEnd não deve ser chamado
    expect(onDismissEnd).not.toHaveBeenCalled();
  });

  it("root tem filho único (wrapper de conteúdo com ref)", () => {
    const req = makeRequest();
    const { container } = render(<QuestionWizard request={req} />);

    const root = container.firstElementChild!;
    expect(root.children).toHaveLength(1);
  });

  // ── Foco: botões não roubam foco do textarea ───────────────────────

  it("botões de opção previnem roubo de foco via onMouseDown preventDefault", () => {
    const req = makeRequest();
    render(<QuestionWizard request={req} />);

    const reactButton = screen.getByText("React").closest("button")!;
    const mouseDown = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    const prevented = !reactButton.dispatchEvent(mouseDown);
    expect(prevented).toBe(true);
  });
});
