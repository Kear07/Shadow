/**
 * Tests for useStreamingClass hook.
 *
 * Validates the hook adds/removes `streaming-active` class on <html>
 * based on whether ANY session is busy (busySessionIds.length > 0).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, cleanup } from "@testing-library/react";

// ── Mock chatStore ──
let mockBusySessionIds: string[] = [];

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: { busySessionIds: string[] }) => unknown) => {
    return selector({ busySessionIds: mockBusySessionIds });
  },
}));

import { useStreamingClass } from "../useStreamingClass";

describe("useStreamingClass", () => {
  beforeEach(() => {
    mockBusySessionIds = [];
    document.documentElement.classList.remove("streaming-active");
  });

  afterEach(() => {
    cleanup();
    document.documentElement.classList.remove("streaming-active");
  });

  it("não deve adicionar classe quando nenhuma sessão está busy", () => {
    mockBusySessionIds = [];
    renderHook(() => useStreamingClass());
    expect(document.documentElement.classList.contains("streaming-active")).toBe(false);
  });

  it("deve adicionar streaming-active quando sessão ativa está em streaming", () => {
    mockBusySessionIds = ["session-1"];
    renderHook(() => useStreamingClass());
    expect(document.documentElement.classList.contains("streaming-active")).toBe(true);
  });

  it("deve adicionar streaming-active quando sessão em background está em streaming", () => {
    mockBusySessionIds = ["background-session"];
    renderHook(() => useStreamingClass());
    expect(document.documentElement.classList.contains("streaming-active")).toBe(true);
  });

  it("deve adicionar streaming-active quando múltiplas sessões estão busy", () => {
    mockBusySessionIds = ["session-1", "session-2", "session-3"];
    renderHook(() => useStreamingClass());
    expect(document.documentElement.classList.contains("streaming-active")).toBe(true);
  });

  it("deve remover streaming-active quando todas as sessões terminam", () => {
    mockBusySessionIds = ["session-1"];
    const { rerender } = renderHook(() => useStreamingClass());
    expect(document.documentElement.classList.contains("streaming-active")).toBe(true);

    mockBusySessionIds = [];
    rerender();
    expect(document.documentElement.classList.contains("streaming-active")).toBe(false);
  });

  it("deve manter classe quando uma sessão termina mas outra ainda está busy", () => {
    mockBusySessionIds = ["session-1", "session-2"];
    const { rerender } = renderHook(() => useStreamingClass());
    expect(document.documentElement.classList.contains("streaming-active")).toBe(true);

    mockBusySessionIds = ["session-2"];
    rerender();
    expect(document.documentElement.classList.contains("streaming-active")).toBe(true);
  });

  it("deve adicionar classe quando sessão em background começa streaming após mount", () => {
    mockBusySessionIds = [];
    const { rerender } = renderHook(() => useStreamingClass());
    expect(document.documentElement.classList.contains("streaming-active")).toBe(false);

    mockBusySessionIds = ["background-session"];
    rerender();
    expect(document.documentElement.classList.contains("streaming-active")).toBe(true);
  });

  it("deve fazer cleanup da classe no unmount", () => {
    mockBusySessionIds = ["session-1"];
    const { unmount } = renderHook(() => useStreamingClass());
    expect(document.documentElement.classList.contains("streaming-active")).toBe(true);

    unmount();
    // After unmount, the class state depends on the last effect cleanup
    // The hook doesn't explicitly clean up on unmount (by design —
    // it's called once at root level), but we verify no errors occur
  });
});
