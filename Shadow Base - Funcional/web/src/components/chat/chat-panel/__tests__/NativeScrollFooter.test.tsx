/**
 * Testes do NativeScrollFooter.
 *
 * Valida renderização condicional de:
 * - Mensagens enfileiradas (QueuedMessageBubble)
 * - Indicador de processamento (TypingIndicator)
 * - Padding condicional (streaming vs idle)
 *
 * NOTE: QuestionWizard was moved to ChatInput (composer area).
 * NativeScrollFooter only handles queued messages + typing indicator.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import React from "react";

// ── requestAnimationFrame synchronous mock ──────────────────────────────────
vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
  cb(0);
  return 0;
});
vi.stubGlobal("cancelAnimationFrame", vi.fn());

// ── Store mock ──────────────────────────────────────────────────────────────

const mockState: Record<string, any> = {
  pendingCount: 0,
  isStreaming: false,
  activeSessionId: "session-1",
  removeFromQueue: vi.fn(),
  messageQueues: {},
};

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: any) => selector(mockState),
  EMPTY_QUEUE: [],
  PENDING_QUEUE_KEY: "__pending__",
}));

// ── Stub child components ───────────────────────────────────────────────────

vi.mock("../../QueuedMessageBubble", () => ({
  QueuedMessageBubble: ({ message, position, onRemove }: any) => (
    <div data-testid={`queued-${message.id}`} data-position={position}>
      <button onClick={() => onRemove(message.id)}>remove</button>
    </div>
  ),
}));

vi.mock("../../TypingIndicator", () => ({
  TypingIndicator: ({ pendingCount }: any) => (
    <div data-testid="typing-indicator">{pendingCount}</div>
  ),
}));

// ── Import after mocks ─────────────────────────────────────────────────────

import { NativeScrollFooter } from "../NativeScrollFooter";

// ── Helpers ─────────────────────────────────────────────────────────────────

function resetState(overrides: Record<string, any> = {}) {
  Object.assign(mockState, {
    pendingCount: 0,
    isStreaming: false,
    activeSessionId: "session-1",
    removeFromQueue: vi.fn(),
    messageQueues: {},
    ...overrides,
  });
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("NativeScrollFooter", () => {
  beforeEach(() => {
    resetState();
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("estado vazio — sem fila, não processando → não renderiza children", () => {
    const { container } = render(<NativeScrollFooter />);

    expect(screen.queryByTestId("typing-indicator")).toBeNull();
    expect(container.querySelector("[data-testid^='queued-']")).toBeNull();
  });

  it("mensagens enfileiradas — renderiza QueuedMessageBubble com position correto", () => {
    resetState({
      messageQueues: {
        "session-1": [
          { id: "msg-1", content: "Hello" },
          { id: "msg-2", content: "World" },
        ],
      },
    });

    render(<NativeScrollFooter />);

    const q1 = screen.getByTestId("queued-msg-1");
    const q2 = screen.getByTestId("queued-msg-2");

    expect(q1).toBeInTheDocument();
    expect(q2).toBeInTheDocument();
    expect(q1.getAttribute("data-position")).toBe("1");
    expect(q2.getAttribute("data-position")).toBe("2");
  });

  it("callback removeFromQueue — chama com sessionId e messageId corretos", () => {
    const removeFn = vi.fn();
    resetState({
      messageQueues: {
        "session-1": [{ id: "msg-1", content: "Hello" }],
      },
      removeFromQueue: removeFn,
    });

    render(<NativeScrollFooter />);

    const bubble = screen.getByTestId("queued-msg-1");
    fireEvent.click(within(bubble).getByText("remove"));

    expect(removeFn).toHaveBeenCalledWith("session-1", "msg-1");
  });

  it("fallback PENDING_QUEUE_KEY — quando activeSessionId é null", () => {
    const removeFn = vi.fn();
    resetState({
      activeSessionId: null,
      messageQueues: {
        __pending__: [{ id: "pending-1", content: "Pending" }],
      },
      removeFromQueue: removeFn,
    });

    render(<NativeScrollFooter />);

    expect(screen.getByTestId("queued-pending-1")).toBeInTheDocument();

    const bubble = screen.getByTestId("queued-pending-1");
    fireEvent.click(within(bubble).getByText("remove"));

    expect(removeFn).toHaveBeenCalledWith("__pending__", "pending-1");
  });

  it("TypingIndicator — pendingCount > 0 && !isStreaming", () => {
    resetState({ pendingCount: 3, isStreaming: false });

    render(<NativeScrollFooter />);

    const indicator = screen.getByTestId("typing-indicator");
    expect(indicator).toBeInTheDocument();
    expect(indicator.textContent).toBe("3");
  });

  it("sem TypingIndicator durante streaming — pendingCount > 0 && isStreaming", () => {
    resetState({ pendingCount: 3, isStreaming: true });

    render(<NativeScrollFooter />);

    expect(screen.queryByTestId("typing-indicator")).toBeNull();
  });

  it("padding do footer — pb-6 quando tem conteúdo, sem padding quando vazio", () => {
    // Sem conteúdo → sem pb-6
    resetState({ isStreaming: false, pendingCount: 0 });
    const { container } = render(<NativeScrollFooter />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).not.toContain("pb-6");
    expect(wrapper.className).toContain("pb-5");
    expect(wrapper.className).toContain("px-4");
    cleanup();

    // Com pendingCount > 0 e não streaming → pb-6 (TypingIndicator visível)
    resetState({ isStreaming: false, pendingCount: 1 });
    const { container: c2 } = render(<NativeScrollFooter />);
    const wrapper2 = c2.firstElementChild as HTMLElement;
    expect(wrapper2.className).toContain("pb-6");
  });
});
