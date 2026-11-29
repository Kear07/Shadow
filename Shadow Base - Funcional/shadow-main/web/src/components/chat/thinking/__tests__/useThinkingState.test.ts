/**
 * Testes do useThinkingState — hook compartilhado entre ThinkingVisible e ThinkingHidden.
 *
 * Cenários:
 * - Captura duração quando isThinking transiciona de true → false
 * - Não captura duração se nunca esteve em thinking
 * - handleCopy copia conteúdo para clipboard
 * - copied reseta após 2s
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useThinkingState } from "../useThinkingState";

let perfNowValue = 0;

beforeEach(() => {
  vi.useFakeTimers();
  perfNowValue = 0;
  vi.spyOn(performance, "now").mockImplementation(() => perfNowValue);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useThinkingState — duração", () => {
  it("deve retornar finalDuration undefined enquanto isThinking=true", () => {
    const { result } = renderHook(() => useThinkingState("conteúdo", true));
    expect(result.current.finalDuration).toBeUndefined();
  });

  it("deve capturar duração quando isThinking transiciona true → false", () => {
    perfNowValue = 1000;
    const { result, rerender } = renderHook(
      ({ content, isThinking }) => useThinkingState(content, isThinking),
      { initialProps: { content: "pensando...", isThinking: true } },
    );

    expect(result.current.finalDuration).toBeUndefined();

    // Simula 3s de thinking
    perfNowValue = 4000;
    rerender({ content: "pensou sobre tudo", isThinking: false });

    expect(result.current.finalDuration).toBeDefined();
    expect(result.current.finalDuration).toBeGreaterThan(0);
  });

  it("deve retornar finalDuration undefined se nunca esteve thinking", () => {
    const { result } = renderHook(() => useThinkingState("conteúdo", false));
    expect(result.current.finalDuration).toBeUndefined();
  });
});

describe("useThinkingState — copy", () => {
  const mockWriteText = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: mockWriteText },
      writable: true,
      configurable: true,
    });
    mockWriteText.mockClear();
  });

  it("deve copiar conteúdo para clipboard via handleCopy", async () => {
    const { result } = renderHook(() => useThinkingState("conteúdo para copiar", false));

    expect(result.current.copied).toBe(false);

    await act(async () => {
      await result.current.handleCopy({ stopPropagation: vi.fn() } as unknown as React.MouseEvent);
    });

    expect(mockWriteText).toHaveBeenCalledWith("conteúdo para copiar");
    expect(result.current.copied).toBe(true);
  });

  it("deve resetar copied para false após 2s", async () => {
    const { result } = renderHook(() => useThinkingState("conteúdo", false));

    await act(async () => {
      await result.current.handleCopy({ stopPropagation: vi.fn() } as unknown as React.MouseEvent);
    });

    expect(result.current.copied).toBe(true);

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    expect(result.current.copied).toBe(false);
  });

  it("deve lidar com erro silenciosamente se clipboard falhar", async () => {
    mockWriteText.mockRejectedValueOnce(new Error("fail"));

    const { result } = renderHook(() => useThinkingState("conteúdo", false));

    await act(async () => {
      await result.current.handleCopy({ stopPropagation: vi.fn() } as unknown as React.MouseEvent);
    });

    // Não deve ter thrown — silent catch
    expect(result.current.copied).toBe(false);
  });
});
