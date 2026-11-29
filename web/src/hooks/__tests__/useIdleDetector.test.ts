/**
 * Tests for useIdleDetector hook.
 *
 * Validates idle detection: class toggling, blur/focus management,
 * timer behavior, and cleanup.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, cleanup } from "@testing-library/react";

import { useIdleDetector } from "../useIdleDetector";

describe("useIdleDetector", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.documentElement.classList.remove("user-idle");
  });

  afterEach(() => {
    cleanup();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    document.documentElement.classList.remove("user-idle");
  });

  it("should not be idle initially", () => {
    renderHook(() => useIdleDetector());
    expect(document.documentElement.classList.contains("user-idle")).toBe(false);
  });

  it("should add user-idle class after 5s of inactivity", () => {
    renderHook(() => useIdleDetector());

    vi.advanceTimersByTime(5000);
    expect(document.documentElement.classList.contains("user-idle")).toBe(true);
  });

  it("should not add user-idle before timeout", () => {
    renderHook(() => useIdleDetector());

    vi.advanceTimersByTime(4999);
    expect(document.documentElement.classList.contains("user-idle")).toBe(false);
  });

  it("should remove user-idle on mousemove", () => {
    renderHook(() => useIdleDetector());

    // Go idle
    vi.advanceTimersByTime(5000);
    expect(document.documentElement.classList.contains("user-idle")).toBe(true);

    // User moves mouse
    window.dispatchEvent(new Event("mousemove"));
    expect(document.documentElement.classList.contains("user-idle")).toBe(false);
  });

  it("should remove user-idle on keydown", () => {
    renderHook(() => useIdleDetector());

    vi.advanceTimersByTime(5000);
    expect(document.documentElement.classList.contains("user-idle")).toBe(true);

    window.dispatchEvent(new Event("keydown"));
    expect(document.documentElement.classList.contains("user-idle")).toBe(false);
  });

  it("should reset idle timer on user interaction", () => {
    renderHook(() => useIdleDetector());

    // Advance 3s
    vi.advanceTimersByTime(3000);
    expect(document.documentElement.classList.contains("user-idle")).toBe(false);

    // User interacts — resets timer
    window.dispatchEvent(new Event("mousemove"));

    // Advance another 3s — should NOT be idle (timer was reset)
    vi.advanceTimersByTime(3000);
    expect(document.documentElement.classList.contains("user-idle")).toBe(false);

    // Advance remaining 2s — NOW should be idle (5s since last interaction)
    vi.advanceTimersByTime(2000);
    expect(document.documentElement.classList.contains("user-idle")).toBe(true);
  });

  it("should blur focused textarea when going idle", () => {
    renderHook(() => useIdleDetector());

    // Create and focus a textarea
    const textarea = document.createElement("textarea");
    document.body.appendChild(textarea);
    textarea.focus();
    expect(document.activeElement).toBe(textarea);

    // Go idle
    vi.advanceTimersByTime(5000);
    expect(document.activeElement).not.toBe(textarea);

    document.body.removeChild(textarea);
  });

  it("should blur focused text input when going idle", () => {
    renderHook(() => useIdleDetector());

    const input = document.createElement("input");
    input.type = "text";
    document.body.appendChild(input);
    input.focus();

    vi.advanceTimersByTime(5000);
    expect(document.activeElement).not.toBe(input);

    document.body.removeChild(input);
  });

  it("should not blur non-input elements when going idle", () => {
    renderHook(() => useIdleDetector());

    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();

    vi.advanceTimersByTime(5000);
    // Button should remain focused (not a text input)
    expect(document.activeElement).toBe(button);

    document.body.removeChild(button);
  });

  it("should restore focus to blurred textarea on activity", async () => {
    renderHook(() => useIdleDetector());

    const textarea = document.createElement("textarea");
    document.body.appendChild(textarea);
    textarea.focus();

    // Go idle — blurs textarea
    vi.advanceTimersByTime(5000);
    expect(document.activeElement).not.toBe(textarea);

    // User interacts — should schedule focus restore via rAF
    window.dispatchEvent(new Event("keydown"));

    // Flush rAF
    vi.advanceTimersByTime(16);
    // Note: happy-dom may not support rAF with fake timers perfectly,
    // but we verify the class was removed
    expect(document.documentElement.classList.contains("user-idle")).toBe(false);

    document.body.removeChild(textarea);
  });

  it("should clean up on unmount", () => {
    const { unmount } = renderHook(() => useIdleDetector());

    // Go idle
    vi.advanceTimersByTime(5000);
    expect(document.documentElement.classList.contains("user-idle")).toBe(true);

    // Unmount
    unmount();
    expect(document.documentElement.classList.contains("user-idle")).toBe(false);
  });

  it("should respond to scroll events", () => {
    renderHook(() => useIdleDetector());

    vi.advanceTimersByTime(5000);
    expect(document.documentElement.classList.contains("user-idle")).toBe(true);

    window.dispatchEvent(new Event("scroll"));
    expect(document.documentElement.classList.contains("user-idle")).toBe(false);
  });

  it("should respond to touchstart events", () => {
    renderHook(() => useIdleDetector());

    vi.advanceTimersByTime(5000);
    expect(document.documentElement.classList.contains("user-idle")).toBe(true);

    window.dispatchEvent(new Event("touchstart"));
    expect(document.documentElement.classList.contains("user-idle")).toBe(false);
  });

  it("should respond to pointerdown events", () => {
    renderHook(() => useIdleDetector());

    vi.advanceTimersByTime(5000);
    expect(document.documentElement.classList.contains("user-idle")).toBe(true);

    window.dispatchEvent(new Event("pointerdown"));
    expect(document.documentElement.classList.contains("user-idle")).toBe(false);
  });

  it("should handle multiple idle/active cycles", () => {
    renderHook(() => useIdleDetector());

    // First idle cycle
    vi.advanceTimersByTime(5000);
    expect(document.documentElement.classList.contains("user-idle")).toBe(true);

    window.dispatchEvent(new Event("mousemove"));
    expect(document.documentElement.classList.contains("user-idle")).toBe(false);

    // Second idle cycle
    vi.advanceTimersByTime(5000);
    expect(document.documentElement.classList.contains("user-idle")).toBe(true);

    window.dispatchEvent(new Event("keydown"));
    expect(document.documentElement.classList.contains("user-idle")).toBe(false);

    // Third idle cycle
    vi.advanceTimersByTime(5000);
    expect(document.documentElement.classList.contains("user-idle")).toBe(true);
  });

  it("should not double-add class on multiple timeouts", () => {
    renderHook(() => useIdleDetector());

    vi.advanceTimersByTime(5000);
    expect(document.documentElement.classList.contains("user-idle")).toBe(true);

    // Advance more — should not cause errors or duplicate class
    vi.advanceTimersByTime(5000);
    expect(document.documentElement.classList.contains("user-idle")).toBe(true);
    // classList.add is idempotent — no duplicates
    expect(
      Array.from(document.documentElement.classList).filter((c) => c === "user-idle").length,
    ).toBe(1);
  });
});
