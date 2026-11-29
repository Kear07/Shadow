/**
 * @vitest-environment happy-dom
 *
 * Testes de renderização do ActionPopover — popover de ações (renomear, compactar, deletar)
 * que aparece via portal ao fazer hover numa sessão da sidebar.
 *
 * Cenários cobertos:
 * - Renderização via portal (document.body)
 * - mouseEnter limpa timers (popoverCloseTimer + popoverTimer)
 * - mouseLeave chama onCancelPopover
 * - Botão Renomear: chama onStartRename + onCancelPopoverNow
 * - Botão Compactar: sucesso → toast success
 * - Botão Compactar: erro → toast error
 * - Compactar desabilitado quando compactingSessionId === popoverSessionId (animate-pulse)
 * - Botão Deletar: modo normal (ícone Trash2) vs modo confirmação
 * - stopPropagation em todos os cliques
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import React from "react";
import type { SessionListItem } from "@shadow/shared";

// ── Mocks ──────────────────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

const mockAddToast = vi.fn();
vi.mock("@/store/toastStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel({}),
    {
      getState: () => ({ addToast: mockAddToast }),
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useToastStore: store };
});

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

// createPortal → renderiza inline no container em vez de document.body
vi.mock("react-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-dom")>();
  return {
    ...actual,
    createPortal: (children: React.ReactNode) => children,
  };
});

// ── Import AFTER mocks ────────────────────────────────────────────────

import { ActionPopover } from "../ActionPopover";
import type { ActionPopoverProps } from "../types";

// ── Factories ─────────────────────────────────────────────────────────

function makeSession(id: string, o?: Partial<SessionListItem>): SessionListItem {
  return {
    id,
    title: `Session ${id}`,
    createdAt: 1000,
    updatedAt: 2000,
    messageCount: 5,
    ...o,
  } as SessionListItem;
}

function makeProps(overrides?: Partial<ActionPopoverProps>): ActionPopoverProps {
  return {
    popoverSessionId: "s1",
    popoverPos: { top: 100, left: 200 },
    popoverRef: { current: null },
    popoverCloseTimer: { current: null },
    popoverTimer: { current: null },
    confirmDeleteId: null,
    compactingSessionId: null,
    sessions: [makeSession("s1", { title: "Minha sessão" })],
    onCancelPopover: vi.fn(),
    onCancelPopoverNow: vi.fn(),
    onStartRename: vi.fn(),
    onCompactSession: vi.fn().mockResolvedValue(true),
    onSetCompactingSessionId: vi.fn(),
    onRequestDelete: vi.fn(),
    onConfirmDelete: vi.fn(),
    ...overrides,
  };
}

// ═══════════════════════════════════════════════════════════════════════

describe("ActionPopover", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => cleanup());

  // ── Renderização ──────────────────────────────────────────────────

  it("deve renderizar o toolbar via portal (inline por conta do mock)", () => {
    render(<ActionPopover {...makeProps()} />);
    const toolbar = screen.getByRole("toolbar");
    expect(toolbar).toBeInTheDocument();
  });

  it("deve posicionar com top/left via style", () => {
    render(<ActionPopover {...makeProps({ popoverPos: { top: 42, left: 99 } })} />);
    const toolbar = screen.getByRole("toolbar");
    expect(toolbar.style.top).toBe("42px");
    expect(toolbar.style.left).toBe("99px");
  });

  // ── mouseEnter / mouseLeave ───────────────────────────────────────

  it("deve limpar popoverCloseTimer e popoverTimer ao mouseEnter", () => {
    const closeTimerId = setTimeout(() => {}, 10000);
    const timerRef = setTimeout(() => {}, 10000);
    const popoverCloseTimer = { current: closeTimerId };
    const popoverTimer = { current: timerRef };

    render(
      <ActionPopover
        {...makeProps({ popoverCloseTimer, popoverTimer })}
      />,
    );

    fireEvent.mouseEnter(screen.getByRole("toolbar"));

    expect(popoverCloseTimer.current).toBeNull();
    expect(popoverTimer.current).toBeNull();

    clearTimeout(closeTimerId);
    clearTimeout(timerRef);
  });

  it("deve chamar onCancelPopover ao mouseLeave", () => {
    const onCancelPopover = vi.fn();
    render(<ActionPopover {...makeProps({ onCancelPopover })} />);

    fireEvent.mouseLeave(screen.getByRole("toolbar"));

    expect(onCancelPopover).toHaveBeenCalledOnce();
  });

  // ── Botão Renomear ────────────────────────────────────────────────

  it("deve chamar onStartRename com id e title ao clicar Renomear", () => {
    const onStartRename = vi.fn();
    const onCancelPopoverNow = vi.fn();
    render(
      <ActionPopover
        {...makeProps({ onStartRename, onCancelPopoverNow })}
      />,
    );

    const btn = screen.getByLabelText("Renomear sessão");
    fireEvent.click(btn);

    expect(onStartRename).toHaveBeenCalledWith("s1", "Minha sessão");
    expect(onCancelPopoverNow).toHaveBeenCalledOnce();
  });

  it("não deve chamar onStartRename se sessão não é encontrada", () => {
    const onStartRename = vi.fn();
    render(
      <ActionPopover
        {...makeProps({
          onStartRename,
          popoverSessionId: "nonexistent",
          sessions: [makeSession("s1")],
        })}
      />,
    );

    const btn = screen.getByLabelText("Renomear sessão");
    fireEvent.click(btn);

    expect(onStartRename).not.toHaveBeenCalled();
  });

  // ── Botão Compactar: sucesso ──────────────────────────────────────

  it("deve chamar onCompactSession e exibir toast de sucesso", async () => {
    const onCompactSession = vi.fn().mockResolvedValue(true);
    const onSetCompactingSessionId = vi.fn();

    render(
      <ActionPopover
        {...makeProps({ onCompactSession, onSetCompactingSessionId })}
      />,
    );

    const btn = screen.getByTitle("Compactar sessão");
    await act(async () => {
      fireEvent.click(btn);
    });

    expect(onSetCompactingSessionId).toHaveBeenCalledWith("s1");
    expect(onCompactSession).toHaveBeenCalledWith("s1");

    await waitFor(() => {
      expect(mockAddToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "Sessão compactada!", type: "success" }),
      );
    });

    expect(onSetCompactingSessionId).toHaveBeenCalledWith(null);
  });

  it("deve exibir toast de falha quando onCompactSession retorna false", async () => {
    const onCompactSession = vi.fn().mockResolvedValue(false);

    render(<ActionPopover {...makeProps({ onCompactSession })} />);

    await act(async () => {
      fireEvent.click(screen.getByTitle("Compactar sessão"));
    });

    await waitFor(() => {
      expect(mockAddToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "Falha ao compactar sessão", type: "error" }),
      );
    });
  });

  // ── Botão Compactar: erro (exceção) ───────────────────────────────

  it("deve exibir toast de erro quando onCompactSession lança exceção", async () => {
    const onCompactSession = vi.fn().mockRejectedValue(new Error("network fail"));
    const onSetCompactingSessionId = vi.fn();

    render(
      <ActionPopover
        {...makeProps({ onCompactSession, onSetCompactingSessionId })}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByTitle("Compactar sessão"));
    });

    await waitFor(() => {
      expect(mockAddToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: "Erro ao compactar sessão", type: "error" }),
      );
    });

    // finally sempre limpa
    expect(onSetCompactingSessionId).toHaveBeenCalledWith(null);
  });

  // ── Compactar disabled + animate-pulse ────────────────────────────

  it("deve desabilitar botão Compactar quando compactingSessionId === popoverSessionId", () => {
    render(
      <ActionPopover
        {...makeProps({ compactingSessionId: "s1" })}
      />,
    );

    const btn = screen.getByTitle("Compactar sessão");
    expect(btn).toBeDisabled();
  });

  it("deve aplicar animate-pulse no ícone quando compactando", () => {
    const { container } = render(
      <ActionPopover {...makeProps({ compactingSessionId: "s1" })} />,
    );

    // O Minimize2 (svg do lucide) dentro do botão deve conter animate-pulse na className
    const svgs = container.querySelectorAll("svg");
    const minimize2Svg = Array.from(svgs).find((svg) =>
      svg.getAttribute("class")?.includes("animate-pulse"),
    );
    expect(minimize2Svg).toBeTruthy();
  });

  it("não deve aplicar animate-pulse quando não está compactando", () => {
    const { container } = render(
      <ActionPopover {...makeProps({ compactingSessionId: null })} />,
    );

    const svgs = container.querySelectorAll("svg");
    const hasPulse = Array.from(svgs).some((svg) =>
      svg.getAttribute("class")?.includes("animate-pulse"),
    );
    expect(hasPulse).toBe(false);
  });

  // ── Botão Deletar: modo normal ────────────────────────────────────

  it("deve exibir botão de deletar com ícone Trash quando confirmDeleteId !== popoverSessionId", () => {
    render(<ActionPopover {...makeProps({ confirmDeleteId: null })} />);

    const btn = screen.getByTitle("Deletar sessão");
    expect(btn).toBeInTheDocument();
    // Não deve mostrar "Confirmar?"
    expect(screen.queryByText("Confirmar?")).not.toBeInTheDocument();
  });

  it("deve chamar onRequestDelete ao clicar no botão de deletar normal", () => {
    const onRequestDelete = vi.fn();
    render(<ActionPopover {...makeProps({ onRequestDelete })} />);

    fireEvent.click(screen.getByTitle("Deletar sessão"));

    expect(onRequestDelete).toHaveBeenCalledWith("s1");
  });

  // ── Botão Deletar: modo confirmação ───────────────────────────────

  it("deve exibir 'Confirmar?' quando confirmDeleteId === popoverSessionId", () => {
    render(<ActionPopover {...makeProps({ confirmDeleteId: "s1" })} />);

    expect(screen.getByText("Confirmar?")).toBeInTheDocument();
    expect(screen.queryByTitle("Deletar sessão")).not.toBeInTheDocument();
  });

  it("deve chamar onConfirmDelete + onCancelPopoverNow ao clicar em Confirmar", () => {
    const onConfirmDelete = vi.fn();
    const onCancelPopoverNow = vi.fn();

    render(
      <ActionPopover
        {...makeProps({ confirmDeleteId: "s1", onConfirmDelete, onCancelPopoverNow })}
      />,
    );

    fireEvent.click(screen.getByText("Confirmar?"));

    expect(onConfirmDelete).toHaveBeenCalledWith("s1");
    expect(onCancelPopoverNow).toHaveBeenCalledOnce();
  });

  // ── stopPropagation ───────────────────────────────────────────────

  it("deve chamar stopPropagation no onClick do container", () => {
    render(<ActionPopover {...makeProps()} />);

    const toolbar = screen.getByRole("toolbar");
    const event = new MouseEvent("click", { bubbles: true });
    const spy = vi.spyOn(event, "stopPropagation");

    toolbar.dispatchEvent(event);

    expect(spy).toHaveBeenCalled();
  });

  it("deve chamar stopPropagation no click do botão Renomear", () => {
    render(<ActionPopover {...makeProps()} />);
    const btn = screen.getByLabelText("Renomear sessão");

    const event = new MouseEvent("click", { bubbles: true });
    const spy = vi.spyOn(event, "stopPropagation");
    btn.dispatchEvent(event);

    expect(spy).toHaveBeenCalled();
  });

  it("deve chamar stopPropagation no click do botão Deletar", () => {
    render(<ActionPopover {...makeProps()} />);
    const btn = screen.getByTitle("Deletar sessão");

    const event = new MouseEvent("click", { bubbles: true });
    const spy = vi.spyOn(event, "stopPropagation");
    btn.dispatchEvent(event);

    expect(spy).toHaveBeenCalled();
  });

  it("deve chamar stopPropagation no click do botão Confirmar delete", () => {
    render(<ActionPopover {...makeProps({ confirmDeleteId: "s1" })} />);
    const btn = screen.getByText("Confirmar?");

    const event = new MouseEvent("click", { bubbles: true });
    const spy = vi.spyOn(event, "stopPropagation");
    btn.dispatchEvent(event);

    expect(spy).toHaveBeenCalled();
  });
});
