import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useQuestionMode } from "../useQuestionMode";
import type { UseQuestionModeOptions } from "../useQuestionMode";
import type { QuestionRequest } from "@shadow/shared";
import type { QuestionWizardState } from "../../QuestionWizard";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeOptions(overrides: Partial<UseQuestionModeOptions> = {}): UseQuestionModeOptions {
  return {
    pendingQuestion: null,
    onAnswerQuestion: vi.fn(),
    onRejectQuestion: vi.fn(),
    inputRef: { current: null },
    setInput: vi.fn(),
    ...overrides,
  };
}

function makeQuestion(overrides: Partial<QuestionRequest> = {}): QuestionRequest {
  return {
    id: "q-1",
    questions: [
      {
        text: "Escolha uma opção",
        options: [
          { label: "Opção A" },
          { label: "Opção B" },
        ],
      },
    ],
    ...overrides,
  } as QuestionRequest;
}

function makeQuestionState(overrides: Partial<QuestionWizardState> = {}): QuestionWizardState {
  return {
    step: 0,
    totalSteps: 1,
    isLast: true,
    answers: [[]],
    hasAnswer: false,
    allowsCustom: false,
    advance: vi.fn().mockReturnValue(null),
    selectionCount: 0,
    focusedIndex: -1,
    setFocusedIndex: vi.fn(),
    toggleOption: vi.fn(),
    optionsCount: 2,
    ...overrides,
  };
}

// ─── Testes ───────────────────────────────────────────────────────────────────

describe("useQuestionMode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ── Estado inicial ──

  it("deve retornar estado inicial com questionState null e isQuestionMode false", () => {
    const { result } = renderHook(() => useQuestionMode(makeOptions()));

    expect(result.current.questionState).toBeNull();
    expect(result.current.isQuestionMode).toBe(false);
    expect(result.current.dismissingQuestion).toBe(false);
    expect(result.current.dismissRequestRef.current).toBeNull();
  });

  it("isQuestionMode deve ser true quando pendingQuestion existe", () => {
    const { result } = renderHook(() =>
      useQuestionMode(makeOptions({ pendingQuestion: makeQuestion() })),
    );

    expect(result.current.isQuestionMode).toBe(true);
  });

  // ── handleQuestionSubmit ──

  it("handleQuestionSubmit deve ser noop quando questionState é null", () => {
    const setInput = vi.fn();
    const { result } = renderHook(() =>
      useQuestionMode(
        makeOptions({ pendingQuestion: makeQuestion(), setInput }),
      ),
    );

    // questionState still null (not set externally)
    act(() => {
      result.current.handleQuestionSubmit();
    });

    expect(setInput).not.toHaveBeenCalled();
  });

  it("handleQuestionSubmit deve chamar advance e limpar input quando advance retorna null", () => {
    const setInput = vi.fn();
    const advance = vi.fn().mockReturnValue(null);
    const qs = makeQuestionState({ advance, hasAnswer: true });

    const { result } = renderHook(() =>
      useQuestionMode(
        makeOptions({ pendingQuestion: makeQuestion(), setInput }),
      ),
    );

    // Set questionState
    act(() => {
      result.current.setQuestionState(qs);
    });

    act(() => {
      result.current.handleQuestionSubmit();
    });

    expect(advance).toHaveBeenCalled();
    expect(setInput).toHaveBeenCalledWith("");
  });

  it("handleQuestionSubmit deve entrar em dismissing quando advance retorna resultado", () => {
    const setInput = vi.fn();
    const mockResult = [["Opção A"]];
    const advance = vi.fn().mockReturnValue(mockResult);
    const qs = makeQuestionState({ advance, hasAnswer: true });

    const { result } = renderHook(() =>
      useQuestionMode(
        makeOptions({ pendingQuestion: makeQuestion(), setInput }),
      ),
    );

    act(() => {
      result.current.setQuestionState(qs);
    });

    act(() => {
      result.current.handleQuestionSubmit();
    });

    expect(advance).toHaveBeenCalled();
    expect(result.current.dismissingQuestion).toBe(true);
    expect(result.current.dismissRequestRef.current).toEqual(makeQuestion());
    expect(setInput).toHaveBeenCalledWith("");
  });

  // ── handleDismissEnd ──

  it("handleDismissEnd deve chamar onAnswerQuestion e resetar dismissing", () => {
    const onAnswerQuestion = vi.fn();
    const setInput = vi.fn();
    const mockResult = [["Opção A"]];
    const advance = vi.fn().mockReturnValue(mockResult);
    const qs = makeQuestionState({ advance, hasAnswer: true });

    const { result } = renderHook(() =>
      useQuestionMode(
        makeOptions({
          pendingQuestion: makeQuestion(),
          onAnswerQuestion,
          setInput,
        }),
      ),
    );

    act(() => {
      result.current.setQuestionState(qs);
    });

    act(() => {
      result.current.handleQuestionSubmit();
    });

    expect(result.current.dismissingQuestion).toBe(true);

    act(() => {
      result.current.handleDismissEnd();
    });

    expect(onAnswerQuestion).toHaveBeenCalledWith("q-1", mockResult);
    expect(result.current.dismissingQuestion).toBe(false);
  });

  // ── Reset quando question desaparece ──

  it("deve resetar estado quando pendingQuestion fica null", () => {
    const options = makeOptions({ pendingQuestion: makeQuestion() });
    const { result, rerender } = renderHook(
      ({ opts }) => useQuestionMode(opts),
      { initialProps: { opts: options } },
    );

    // Set some state
    act(() => {
      result.current.setQuestionState(makeQuestionState());
    });

    expect(result.current.questionState).not.toBeNull();

    // Remove pendingQuestion
    rerender({
      opts: makeOptions({ pendingQuestion: null }),
    });

    expect(result.current.questionState).toBeNull();
    expect(result.current.dismissingQuestion).toBe(false);
  });

  // ── Keyboard listener: Escape ──

  it("Escape deve chamar onRejectQuestion quando em question mode", () => {
    const onRejectQuestion = vi.fn();
    const question = makeQuestion();

    const { result } = renderHook(() =>
      useQuestionMode(
        makeOptions({ pendingQuestion: question, onRejectQuestion }),
      ),
    );

    // Set questionState para o handler processar
    act(() => {
      result.current.setQuestionState(makeQuestionState());
    });

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });

    expect(onRejectQuestion).toHaveBeenCalledWith("q-1");
  });

  it("Tab deve ser prevenido quando em question mode com questionState", () => {
    const question = makeQuestion();

    const { result } = renderHook(() =>
      useQuestionMode(makeOptions({ pendingQuestion: question })),
    );

    act(() => {
      result.current.setQuestionState(makeQuestionState());
    });

    const event = new KeyboardEvent("keydown", {
      key: "Tab",
      bubbles: true,
      cancelable: true,
    });
    const preventSpy = vi.spyOn(event, "preventDefault");

    act(() => {
      document.dispatchEvent(event);
    });

    expect(preventSpy).toHaveBeenCalled();
  });

  it("keyboard listener não deve ser registrado quando isQuestionMode é false", () => {
    const onRejectQuestion = vi.fn();

    renderHook(() =>
      useQuestionMode(
        makeOptions({ pendingQuestion: null, onRejectQuestion }),
      ),
    );

    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );

    expect(onRejectQuestion).not.toHaveBeenCalled();
  });

  // ── ArrowUp/ArrowDown ──

  it("ArrowUp deve chamar setFocusedIndex com função decremental", () => {
    const setFocusedIndex = vi.fn();
    const qs = makeQuestionState({ setFocusedIndex, optionsCount: 3 });

    const { result } = renderHook(() =>
      useQuestionMode(makeOptions({ pendingQuestion: makeQuestion() })),
    );

    act(() => {
      result.current.setQuestionState(qs);
    });

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowUp",
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    expect(setFocusedIndex).toHaveBeenCalled();
  });

  it("ArrowDown deve chamar setFocusedIndex com função incremental", () => {
    const setFocusedIndex = vi.fn();
    const qs = makeQuestionState({ setFocusedIndex, optionsCount: 3 });

    const { result } = renderHook(() =>
      useQuestionMode(makeOptions({ pendingQuestion: makeQuestion() })),
    );

    act(() => {
      result.current.setQuestionState(qs);
    });

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    expect(setFocusedIndex).toHaveBeenCalled();
  });

  // ── Space toggle ──

  it("Space deve chamar toggleOption com a opção focada", () => {
    const toggleOption = vi.fn();
    const question = makeQuestion();
    const qs = makeQuestionState({
      toggleOption,
      focusedIndex: 0,
      optionsCount: 2,
    });

    const { result } = renderHook(() =>
      useQuestionMode(makeOptions({ pendingQuestion: question })),
    );

    act(() => {
      result.current.setQuestionState(qs);
    });

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: " ",
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    expect(toggleOption).toHaveBeenCalledWith("Opção A");
  });

  // ── Enter ──

  it("Enter deve chamar handleQuestionSubmit quando hasAnswer é true", () => {
    const setInput = vi.fn();
    const advance = vi.fn().mockReturnValue(null);
    const qs = makeQuestionState({ advance, hasAnswer: true });

    const { result } = renderHook(() =>
      useQuestionMode(
        makeOptions({ pendingQuestion: makeQuestion(), setInput }),
      ),
    );

    act(() => {
      result.current.setQuestionState(qs);
    });

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    expect(advance).toHaveBeenCalled();
  });

  it("Enter não deve chamar advance quando hasAnswer é false", () => {
    const advance = vi.fn();
    const qs = makeQuestionState({ advance, hasAnswer: false });

    const { result } = renderHook(() =>
      useQuestionMode(makeOptions({ pendingQuestion: makeQuestion() })),
    );

    act(() => {
      result.current.setQuestionState(qs);
    });

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    expect(advance).not.toHaveBeenCalled();
  });

  // ── Dismissing blocks keys ──

  it("teclado deve ser bloqueado durante dismissingQuestion", () => {
    const setInput = vi.fn();
    const onRejectQuestion = vi.fn();
    const mockResult = [["Opção A"]];
    const advance = vi.fn().mockReturnValue(mockResult);
    const qs = makeQuestionState({ advance, hasAnswer: true });

    const { result } = renderHook(() =>
      useQuestionMode(
        makeOptions({
          pendingQuestion: makeQuestion(),
          setInput,
          onRejectQuestion,
        }),
      ),
    );

    act(() => {
      result.current.setQuestionState(qs);
    });

    // Trigger dismissing
    act(() => {
      result.current.handleQuestionSubmit();
    });

    expect(result.current.dismissingQuestion).toBe(true);

    // Escape should be blocked
    const event = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    const preventSpy = vi.spyOn(event, "preventDefault");

    act(() => {
      document.dispatchEvent(event);
    });

    expect(preventSpy).toHaveBeenCalled();
    expect(onRejectQuestion).not.toHaveBeenCalled();
  });
});
