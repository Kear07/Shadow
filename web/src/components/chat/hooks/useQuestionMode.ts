import { useState, useEffect, useRef, useCallback } from "react";
import type { QuestionWizardState } from "../QuestionWizard";
import type { QuestionRequest } from "@shadow/shared";
import type { TiptapChatEditorHandle } from "../chat-input/tiptap";

// ─── Key handlers extracted to reduce cognitive complexity ─────────

/** Handle arrow key navigation in question mode options. Returns true if handled. */
function handleQuestionArrowKey(
  e: KeyboardEvent,
  qs: QuestionWizardState,
): boolean {
  const optCount = qs.optionsCount;
  if (optCount === 0) return false;
  if (e.key === "ArrowUp") {
    e.preventDefault();
    qs.setFocusedIndex((i) => (i <= 0 ? optCount - 1 : i - 1));
    return true;
  }
  if (e.key === "ArrowDown") {
    e.preventDefault();
    qs.setFocusedIndex((i) => (i >= optCount - 1 ? 0 : i + 1));
    return true;
  }
  return false;
}

/** Handle space/tab/enter/escape in question mode. Returns true if handled. */
function handleQuestionActionKey(
  e: KeyboardEvent,
  qs: QuestionWizardState,
  pendingQuestion: QuestionRequest | null | undefined,
  onSubmit: () => void,
  onReject: ((requestId: string) => void) | undefined,
): boolean {
  if (e.key === " " && qs.focusedIndex >= 0) {
    e.preventDefault();
    const opts = pendingQuestion?.questions[qs.step]?.options;
    const focused = opts?.[qs.focusedIndex];
    if (focused) qs.toggleOption(focused.label);
    return true;
  }
  if (e.key === "Tab") { e.preventDefault(); return true; }
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    if (qs.hasAnswer) onSubmit();
    return true;
  }
  if (e.key === "Escape") {
    e.preventDefault();
    if (pendingQuestion && onReject) onReject(pendingQuestion.id);
    return true;
  }
  return false;
}

export interface UseQuestionModeOptions {
  pendingQuestion?: QuestionRequest | null;
  onAnswerQuestion?: (requestId: string, answers: string[][]) => void;
  onRejectQuestion?: (requestId: string) => void;
  inputRef: React.RefObject<TiptapChatEditorHandle | null>;
  setInput: (value: string) => void;
}

export interface UseQuestionModeReturn {
  questionState: QuestionWizardState | null;
  setQuestionState: React.Dispatch<React.SetStateAction<QuestionWizardState | null>>;
  isQuestionMode: boolean;
  dismissingQuestion: boolean;
  dismissRequestRef: React.RefObject<QuestionRequest | null>;
  handleQuestionSubmit: () => void;
  handleDismissEnd: () => void;
}

export function useQuestionMode({
  pendingQuestion,
  onAnswerQuestion,
  onRejectQuestion,
  inputRef,
  setInput,
}: UseQuestionModeOptions): UseQuestionModeReturn {
  const [questionState, setQuestionState] = useState<QuestionWizardState | null>(null);
  const isQuestionMode = !!pendingQuestion;
  const [dismissingQuestion, setDismissingQuestion] = useState(false);
  const dismissResultRef = useRef<{ requestId: string; result: string[][] } | null>(null);
  const dismissRequestRef = useRef<QuestionRequest | null>(null);

  // Ref estável para setInput
  const setInputRef = useRef(setInput);
  useEffect(() => { setInputRef.current = setInput; }, [setInput]);

  // Reset when question disappears / focus when it arrives
  useEffect(() => {
    if (!pendingQuestion) {
      setQuestionState(null);
      setDismissingQuestion(false);
      dismissResultRef.current = null;
      dismissRequestRef.current = null;
    } else {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [pendingQuestion, inputRef]);

  const handleQuestionSubmit = useCallback(() => {
    if (!questionState || !pendingQuestion || dismissingQuestion) return;
    const result = questionState.advance();
    if (result !== null) {
      dismissResultRef.current = { requestId: pendingQuestion.id, result };
      dismissRequestRef.current = pendingQuestion;
      setDismissingQuestion(true);
      setInputRef.current("");
    } else {
      setInputRef.current("");
    }
  }, [questionState, pendingQuestion, dismissingQuestion]);

  const handleDismissEnd = useCallback(() => {
    const pending = dismissResultRef.current;
    if (pending) {
      onAnswerQuestion?.(pending.requestId, pending.result);
      dismissResultRef.current = null;
    }
    setDismissingQuestion(false);
  }, [onAnswerQuestion]);

  // Global keyboard listener for question mode
  const questionStateRef = useRef(questionState);
  questionStateRef.current = questionState;
  const pendingQuestionRef = useRef(pendingQuestion);
  pendingQuestionRef.current = pendingQuestion;
  const handleQuestionSubmitRef = useRef(handleQuestionSubmit);
  handleQuestionSubmitRef.current = handleQuestionSubmit;
  const onRejectQuestionRef = useRef(onRejectQuestion);
  onRejectQuestionRef.current = onRejectQuestion;

  useEffect(() => {
    if (!isQuestionMode) return;

    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      if (dismissingQuestion) {
        e.preventDefault();
        return;
      }

      const qs = questionStateRef.current;
      if (!qs) return;

      if (handleQuestionArrowKey(e, qs)) return;
      handleQuestionActionKey(
        e, qs,
        pendingQuestionRef.current,
        () => handleQuestionSubmitRef.current(),
        onRejectQuestionRef.current,
      );
    };

    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [isQuestionMode, dismissingQuestion]);

  return {
    questionState,
    setQuestionState,
    isQuestionMode,
    dismissingQuestion,
    dismissRequestRef,
    handleQuestionSubmit,
    handleDismissEnd,
  };
}
