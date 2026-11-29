/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";

import { CopyButton } from "../CopyButton";

const mockWriteText = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  mockWriteText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: mockWriteText },
    writable: true,
    configurable: true,
  });
});

describe("CopyButton", () => {
  it("renderiza ícone Copy por padrão", () => {
    render(<CopyButton value="texto" />);
    expect(screen.getByTestId("icon-copy")).toBeInTheDocument();
  });

  it("renderiza como button com type='button'", () => {
    render(<CopyButton value="texto" />);
    const btn = screen.getByRole("button");
    expect(btn).toHaveAttribute("type", "button");
  });

  it("exibe aria-label 'Copiar' por padrão", () => {
    render(<CopyButton value="texto" />);
    expect(screen.getByLabelText("Copiar")).toBeInTheDocument();
  });

  it("copia valor para clipboard ao clicar", async () => {
    render(<CopyButton value="meu texto" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button"));
    });
    expect(mockWriteText).toHaveBeenCalledWith("meu texto");
  });

  it("mostra ícone Check após copiar", async () => {
    render(<CopyButton value="txt" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button"));
    });

    expect(screen.getByTestId("icon-check")).toBeInTheDocument();
    expect(screen.queryByTestId("icon-copy")).not.toBeInTheDocument();
  });

  it("muda aria-label para 'Copiado' após copiar", async () => {
    render(<CopyButton value="txt" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button"));
    });

    expect(screen.getByLabelText("Copiado")).toBeInTheDocument();
  });

  it("volta para Copy após feedbackMs", async () => {
    vi.useFakeTimers();

    render(<CopyButton value="txt" feedbackMs={1000} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button"));
    });

    expect(screen.getByTestId("icon-check")).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByTestId("icon-copy")).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("aplica classes de tamanho sm por padrão", () => {
    render(<CopyButton value="txt" />);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("h-6");
    expect(btn.className).toContain("w-6");
  });

  it("aplica classes de tamanho xs", () => {
    render(<CopyButton value="txt" size="xs" />);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("h-5");
    expect(btn.className).toContain("w-5");
  });

  it("aplica classes de tamanho md", () => {
    render(<CopyButton value="txt" size="md" />);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("h-7");
    expect(btn.className).toContain("w-7");
  });

  it("aplica classe text-success após copiar", async () => {
    render(<CopyButton value="txt" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button"));
    });

    expect(screen.getByRole("button").className).toContain("text-success");
  });

  it("aceita className customizado", () => {
    render(<CopyButton value="txt" className="extra" />);
    expect(screen.getByRole("button").className).toContain("extra");
  });
});
