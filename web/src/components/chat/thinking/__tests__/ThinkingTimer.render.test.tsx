import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";
import { ThinkingTimer, formatDuration } from "../ThinkingTimer";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// ─── formatDuration (função pura) ───────────────────────────────────

describe("formatDuration", () => {
  it("deve formatar 0ms como '0.0s'", () => {
    expect(formatDuration(0)).toBe("0.0s");
  });

  it("deve formatar sub-segundo com 1 decimal", () => {
    expect(formatDuration(500)).toBe("0.5s");
    expect(formatDuration(750)).toBe("0.8s");
    expect(formatDuration(100)).toBe("0.1s");
  });

  it("deve formatar segundos inteiros", () => {
    expect(formatDuration(1000)).toBe("1.0s");
    expect(formatDuration(5000)).toBe("5.0s");
    expect(formatDuration(12300)).toBe("12.3s");
  });

  it("deve formatar >= 60s como 'Xm Ys'", () => {
    expect(formatDuration(60000)).toBe("1m 0s");
    expect(formatDuration(90000)).toBe("1m 30s");
    expect(formatDuration(125000)).toBe("2m 5s");
  });

  it("deve formatar minutos longos", () => {
    expect(formatDuration(600000)).toBe("10m 0s");
    expect(formatDuration(3661000)).toBe("61m 1s");
  });
});

// ─── ThinkingTimer — component rendering ────────────────────────────

describe("ThinkingTimer — renderização", () => {
  it("deve exibir '0.0s' quando inativo e sem finalDurationMs", () => {
    const { container } = render(
      <ThinkingTimer isActive={false} />,
    );
    const span = container.querySelector(".font-mono.tabular-nums");
    expect(span).toBeTruthy();
    expect(span!.textContent).toBe("0.0s");
  });

  it("deve exibir finalDurationMs formatado quando fornecido", () => {
    const { container } = render(
      <ThinkingTimer isActive={false} finalDurationMs={7500} />,
    );
    const span = container.querySelector(".font-mono.tabular-nums");
    expect(span!.textContent).toBe("7.5s");
  });

  it("deve exibir finalDurationMs em formato de minutos", () => {
    const { container } = render(
      <ThinkingTimer isActive={false} finalDurationMs={95000} />,
    );
    const span = container.querySelector(".font-mono.tabular-nums");
    expect(span!.textContent).toBe("1m 35s");
  });

  it("deve preferir finalDurationMs sobre timer live", () => {
    const { container } = render(
      <ThinkingTimer isActive={true} finalDurationMs={3000} />,
    );
    const span = container.querySelector(".font-mono.tabular-nums");
    expect(span!.textContent).toBe("3.0s");
  });
});

// ─── ThinkingTimer — live timer ─────────────────────────────────────

describe("ThinkingTimer — timer ativo", () => {
  let perfNowValue = 0;

  beforeEach(() => {
    vi.useFakeTimers();
    perfNowValue = 0;
    vi.spyOn(performance, "now").mockImplementation(() => perfNowValue);
  });

  it("deve atualizar o timer a cada 250ms quando ativo", () => {
    const { container } = render(<ThinkingTimer isActive={true} />);

    const span = () => container.querySelector(".font-mono.tabular-nums")!;

    // Initial: performance.now() returns 0 on both mount reads
    expect(span().textContent).toBe("0.0s");

    // Advance 2 seconds
    perfNowValue = 2000;
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(span().textContent).toBe("2.0s");

    // Advance to 5.5s
    perfNowValue = 5500;
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(span().textContent).toBe("5.5s");
  });

  it("deve parar de atualizar quando isActive muda para false", () => {
    const { container, rerender } = render(<ThinkingTimer isActive={true} />);

    const span = () => container.querySelector(".font-mono.tabular-nums")!;

    // Advance to 3s
    perfNowValue = 3000;
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(span().textContent).toBe("3.0s");

    // Stop
    rerender(<ThinkingTimer isActive={false} />);

    // Advance more — should not update
    perfNowValue = 10000;
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    // Should be frozen at 3.0s
    expect(span().textContent).toBe("3.0s");
  });

  it("deve resetar quando inicia nova sessão de thinking (false → true)", () => {
    const { container, rerender } = render(<ThinkingTimer isActive={true} />);

    const span = () => container.querySelector(".font-mono.tabular-nums")!;

    // Advance to 5s
    perfNowValue = 5000;
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(span().textContent).toBe("5.0s");

    // Stop
    rerender(<ThinkingTimer isActive={false} />);

    // Start new session (reset)
    perfNowValue = 10000;
    rerender(<ThinkingTimer isActive={true} />);

    // After reset + tick, should measure from new start
    perfNowValue = 10500;
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(span().textContent).toBe("0.5s");
  });
});
