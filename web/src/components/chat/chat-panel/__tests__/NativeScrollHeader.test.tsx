/**
 * Testes do NativeScrollHeader.
 *
 * Valida renderização condicional de:
 * - Spinner de loading (isLoadingOlder)
 * - Spacer div (hasMoreMessages)
 * - Texto "Início da conversa" (hasMessages, sem loading)
 * - Estado vazio (nenhuma condição ativa)
 * - Transição de loading → done
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import React from "react";

// ── requestAnimationFrame synchronous mock ──────────────────────────────────
vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
  cb(0);
  return 0;
});
vi.stubGlobal("cancelAnimationFrame", vi.fn());

// ── Store mock ──────────────────────────────────────────────────────────────

const mockState: Record<string, any> = {
  isLoadingOlder: false,
  hasMoreMessages: false,
  messages: [],
};

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: any) => selector(mockState),
}));

// ── Stub lucide-react Loader2 ───────────────────────────────────────────────

// ── Import after mocks ─────────────────────────────────────────────────────

import { NativeScrollHeader } from "../NativeScrollHeader";

// ── Helpers ─────────────────────────────────────────────────────────────────

function resetState(overrides: Record<string, any> = {}) {
  Object.assign(mockState, {
    isLoadingOlder: false,
    hasMoreMessages: false,
    messages: [],
    ...overrides,
  });
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("NativeScrollHeader", () => {
  beforeEach(() => {
    resetState();
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  // 1
  it("estado loading — renderiza spinner + texto 'Carregando mensagens anteriores…'", () => {
    resetState({ isLoadingOlder: true });

    render(<NativeScrollHeader />);

    expect(screen.getByTestId("icon-loader2")).toBeInTheDocument();
    expect(screen.getByText("Carregando mensagens anteriores…")).toBeInTheDocument();
  });

  // 2
  it("tem mais mensagens — renderiza spacer div", () => {
    resetState({ isLoadingOlder: false, hasMoreMessages: true });

    const { container } = render(<NativeScrollHeader />);

    // Spacer is a div with h-1 class
    const spacer = container.querySelector(".h-1");
    expect(spacer).toBeInTheDocument();

    // Should NOT show loading or start text
    expect(screen.queryByTestId("loader-icon")).toBeNull();
    expect(screen.queryByText("Início da conversa")).toBeNull();
  });

  // 3
  it("início da conversa — ambos false, hasMessages=true → texto 'Início da conversa'", () => {
    resetState({
      isLoadingOlder: false,
      hasMoreMessages: false,
      messages: [{ id: "m1", role: "user", content: "hi" }],
    });

    render(<NativeScrollHeader />);

    expect(screen.getByText("Início da conversa")).toBeInTheDocument();
    expect(screen.queryByTestId("loader-icon")).toBeNull();
  });

  // 4
  it("chat vazio — todos false → renderiza wrapper sem conteúdo visível", () => {
    resetState({
      isLoadingOlder: false,
      hasMoreMessages: false,
      messages: [],
    });

    const { container } = render(<NativeScrollHeader />);

    // Wrapper div exists
    expect(container.firstElementChild).toBeInTheDocument();

    // No loading, no spacer, no start text
    expect(screen.queryByTestId("loader-icon")).toBeNull();
    expect(screen.queryByText("Carregando mensagens anteriores…")).toBeNull();
    expect(screen.queryByText("Início da conversa")).toBeNull();
    expect(container.querySelector(".h-1")).toBeNull();
  });

  // 5
  it("transição loading→done — re-render remove spinner", () => {
    resetState({ isLoadingOlder: true });

    const { rerender } = render(<NativeScrollHeader />);

    // Loading state
    expect(screen.getByTestId("icon-loader2")).toBeInTheDocument();
    expect(screen.getByText("Carregando mensagens anteriores…")).toBeInTheDocument();

    // Transition: loading done, has messages, no more to load
    resetState({
      isLoadingOlder: false,
      hasMoreMessages: false,
      messages: [{ id: "m1", role: "user", content: "hi" }],
    });

    rerender(<NativeScrollHeader />);

    // Spinner gone
    expect(screen.queryByTestId("loader-icon")).toBeNull();
    expect(screen.queryByText("Carregando mensagens anteriores…")).toBeNull();

    // Now shows "Início da conversa"
    expect(screen.getByText("Início da conversa")).toBeInTheDocument();
  });
});
