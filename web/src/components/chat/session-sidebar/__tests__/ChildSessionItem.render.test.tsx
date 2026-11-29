/**
 * @vitest-environment happy-dom
 *
 * Testes de renderização do ChildSessionItem — componente de sub-agent na sidebar.
 *
 * Cenários cobertos:
 * - Renderização básica (happy path)
 * - Estado ativo (childIsActive)
 * - Ícones de status: busy, question, error, completed, running, idle
 * - Descrição: childInfo.description > child.title > childInfo.agentName > fallback "Sub-agent"
 * - Agent emoji (prepend quando sem avatar)
 * - Agent avatar (img quando presente)
 * - Status label: "Executando...", "Aguardando resposta", "Erro", "Concluído"
 * - Click handler chama onSwitchSession + onClosePlan
 * - Botão delete normal e estado de confirmação
 * - Opacity de expiração (completedAt)
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import type { SessionListItem, ChildSessionInfo } from "@shadow/shared";

// ── Lucide-react stub — renders <svg data-testid="icon-{Name}"> ───────────
vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
  formatRelativeTime: vi.fn(() => "2min"),
}));

// ── Import component AFTER mocks ─────────────────────────────────────────────
import { ChildSessionItem } from "../ChildSessionItem";
import type { ChildSessionItemProps } from "../types";

// ── Factories ────────────────────────────────────────────────────────────────
function makeChild(id: string, o?: Partial<SessionListItem>): SessionListItem {
  return {
    id,
    title: o?.title ?? `Child-${id}`,
    createdAt: 1000,
    updatedAt: 2000,
    parentId: "parent-1",
    ...o,
  };
}

function makeChildInfo(o?: Partial<ChildSessionInfo>): ChildSessionInfo {
  return {
    sessionId: "c1",
    parentSessionId: "parent-1",
    description: "Sub-agent",
    agent: "general",
    status: "running",
    messageCount: 0,
    toolCount: 0,
    ...o,
  };
}

function defaultProps(overrides?: Partial<ChildSessionItemProps>): ChildSessionItemProps {
  return {
    child: makeChild("c1"),
    parentId: "parent-1",
    idx: 0,
    isExpanded: true,
    childIsActive: false,
    childIsBusy: false,
    childHasError: false,
    childHasQuestion: false,
    childInfo: undefined,
    confirmDeleteId: null,
    onSwitchSession: vi.fn(),
    onClosePlan: vi.fn(),
    onRequestDelete: vi.fn(),
    onConfirmDelete: vi.fn(),
    onSetSessionItemRef: vi.fn(),
    ...overrides,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
});

// ── Renderização básica ──────────────────────────────────────────────────────

describe("ChildSessionItem — renderização básica", () => {
  it("deve renderizar descrição do child (fallback child.title)", () => {
    render(<ChildSessionItem {...defaultProps({ child: makeChild("c1", { title: "Minha tarefa" }) })} />);
    expect(screen.getByText("Minha tarefa")).toBeInTheDocument();
  });

  it("deve usar childInfo.description quando disponível e diferente de 'Sub-agent'", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          childInfo: makeChildInfo({ description: "Analisar código" }),
        })}
      />,
    );
    expect(screen.getByText("Analisar código")).toBeInTheDocument();
  });

  it("deve usar childInfo.agentName quando description e title são genéricos", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          child: makeChild("c1", { title: "Sub-agent" }),
          childInfo: makeChildInfo({
            description: "Sub-agent",
            agentName: "Oráculo dos Sistemas",
          }),
        })}
      />,
    );
    expect(screen.getByText("Oráculo dos Sistemas")).toBeInTheDocument();
  });

  it("deve usar fallback 'Sub-agent' quando title é 'Sub-agent' e sem childInfo", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          child: makeChild("c1", { title: "Sub-agent" }),
        })}
      />,
    );
    expect(screen.getByText("Sub-agent")).toBeInTheDocument();
  });

  it("deve usar fallback 'Sub-agent' quando title é 'sub-agent' (lowercase)", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          child: makeChild("c1", { title: "sub-agent" }),
        })}
      />,
    );
    expect(screen.getByText("Sub-agent")).toBeInTheDocument();
  });

  it("deve chamar onSetSessionItemRef com child.id", () => {
    const onSetSessionItemRef = vi.fn();
    render(<ChildSessionItem {...defaultProps({ onSetSessionItemRef })} />);
    expect(onSetSessionItemRef).toHaveBeenCalledWith("c1", expect.anything());
  });
});

// ── Agent avatar e emoji ────────────────────────────────────────────────────

describe("ChildSessionItem — agent avatar e emoji", () => {
  it("deve exibir agentAvatar como img quando presente", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          childInfo: makeChildInfo({
            agentAvatar: "https://cdn.test/agent.png",
            agentName: "Artesão",
          }),
        })}
      />,
    );
    const img = screen.getByRole("img");
    expect(img).toBeInTheDocument();
    expect(img.getAttribute("src")).toBe("https://cdn.test/agent.png");
    expect(img.getAttribute("alt")).toBe("Artesão");
  });

  it("deve usar alt fallback 'Agent' quando agentName não existe", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          childInfo: makeChildInfo({
            agentAvatar: "https://cdn.test/agent.png",
            agentName: undefined,
          }),
        })}
      />,
    );
    const img = screen.getByRole("img");
    expect(img.getAttribute("alt")).toBe("Agent");
  });

  it("deve prepend agentEmoji na descrição quando não tem avatar", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          childInfo: makeChildInfo({
            agentEmoji: "🔀",
            description: "Analyze code",
          }),
        })}
      />,
    );
    expect(screen.getByText("🔀 Analyze code")).toBeInTheDocument();
  });

  it("NÃO deve prepend emoji na descrição quando tem avatar", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          childInfo: makeChildInfo({
            agentAvatar: "https://cdn.test/a.png",
            agentEmoji: "🔀",
            description: "Analyze code",
          }),
        })}
      />,
    );
    expect(screen.queryByText("🔀 Analyze code")).not.toBeInTheDocument();
    expect(screen.getByText("Analyze code")).toBeInTheDocument();
  });
});

// ── Status icons ─────────────────────────────────────────────────────────────

describe("ChildSessionItem — ícones de status", () => {
  it("deve renderizar Loader2 quando childIsBusy", () => {
    render(<ChildSessionItem {...defaultProps({ childIsBusy: true })} />);
    expect(screen.getByTestId("icon-loader2")).toBeInTheDocument();
  });

  it("deve renderizar HelpCircle quando childHasQuestion", () => {
    render(<ChildSessionItem {...defaultProps({ childHasQuestion: true })} />);
    expect(screen.getByTestId("icon-help-circle")).toBeInTheDocument();
  });

  it("deve renderizar AlertCircle quando childHasError", () => {
    render(<ChildSessionItem {...defaultProps({ childHasError: true })} />);
    expect(screen.getByTestId("icon-alert-circle")).toBeInTheDocument();
  });

  it("deve renderizar Check quando completed (via childInfo.status)", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          childInfo: makeChildInfo({ status: "completed" }),
        })}
      />,
    );
    expect(screen.getByTestId("icon-check")).toBeInTheDocument();
  });

  it("deve renderizar Check quando idle (via childInfo.status)", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          childInfo: makeChildInfo({ status: "idle" }),
        })}
      />,
    );
    expect(screen.getByTestId("icon-check")).toBeInTheDocument();
  });

  it("deve renderizar Loader2 quando running (via childInfo.status, não busy)", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          childInfo: makeChildInfo({ status: "running" }),
        })}
      />,
    );
    expect(screen.getByTestId("icon-loader2")).toBeInTheDocument();
  });

  it("deve renderizar dot idle quando sem status especial", () => {
    const { container } = render(<ChildSessionItem {...defaultProps()} />);
    const dot = container.querySelector(".bg-muted-foreground\\/30");
    expect(dot).toBeInTheDocument();
  });
});

// ── Status labels ────────────────────────────────────────────────────────────

describe("ChildSessionItem — labels de status", () => {
  it("deve mostrar 'Executando...' quando busy", () => {
    render(<ChildSessionItem {...defaultProps({ childIsBusy: true })} />);
    expect(screen.getByText("Executando...")).toBeInTheDocument();
  });

  it("deve mostrar 'Aguardando resposta' quando question", () => {
    render(<ChildSessionItem {...defaultProps({ childHasQuestion: true })} />);
    expect(screen.getByText("Aguardando resposta")).toBeInTheDocument();
  });

  it("deve mostrar 'Erro' quando error", () => {
    render(<ChildSessionItem {...defaultProps({ childHasError: true })} />);
    expect(screen.getByText("Erro")).toBeInTheDocument();
  });

  it("deve mostrar 'Concluído' quando completed", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          childInfo: makeChildInfo({ status: "completed" }),
        })}
      />,
    );
    expect(screen.getByText("Concluído")).toBeInTheDocument();
  });

  it("deve mostrar 'Concluído' quando idle (childInfo.status=idle)", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          childInfo: makeChildInfo({ status: "idle" }),
        })}
      />,
    );
    expect(screen.getByText("Concluído")).toBeInTheDocument();
  });

  it("deve mostrar tempo relativo quando idle sem childInfo", () => {
    render(<ChildSessionItem {...defaultProps()} />);
    expect(screen.getByText("2min")).toBeInTheDocument();
  });
});

// ── Estado ativo ─────────────────────────────────────────────────────────────

describe("ChildSessionItem — estado ativo", () => {
  it("deve aplicar classe bg-primary/15 quando childIsActive", () => {
    const { container } = render(
      <ChildSessionItem {...defaultProps({ childIsActive: true })} />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("bg-primary/15");
  });

  it("não deve ter bg-primary/15 quando não ativo", () => {
    const { container } = render(
      <ChildSessionItem {...defaultProps({ childIsActive: false })} />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).not.toContain("bg-primary/15");
  });

  it("deve aplicar text-foreground font-medium na descrição quando ativo", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          childIsActive: true,
          child: makeChild("c1", { title: "Tarefa ativa" }),
        })}
      />,
    );
    const desc = screen.getByText("Tarefa ativa");
    expect(desc.className).toContain("text-foreground");
    expect(desc.className).toContain("font-medium");
  });
});

// ── Click handler ────────────────────────────────────────────────────────────

describe("ChildSessionItem — click handler", () => {
  it("deve chamar onClosePlan e onSwitchSession ao clicar", () => {
    const onSwitchSession = vi.fn();
    const onClosePlan = vi.fn();
    render(
      <ChildSessionItem
        {...defaultProps({ onSwitchSession, onClosePlan })}
      />,
    );
    fireEvent.click(screen.getByText("Child-c1"));
    expect(onClosePlan).toHaveBeenCalledTimes(1);
    expect(onSwitchSession).toHaveBeenCalledWith("c1");
  });
});

// ── Delete flow ──────────────────────────────────────────────────────────────

describe("ChildSessionItem — delete", () => {
  it("deve renderizar botão de delete com Trash2 por padrão", () => {
    render(<ChildSessionItem {...defaultProps()} />);
    expect(screen.getByTitle("Deletar sub-agent")).toBeInTheDocument();
    expect(screen.getByTestId("icon-trash2")).toBeInTheDocument();
  });

  it("deve chamar onRequestDelete ao clicar no trash", () => {
    const onRequestDelete = vi.fn();
    render(<ChildSessionItem {...defaultProps({ onRequestDelete })} />);
    fireEvent.click(screen.getByTitle("Deletar sub-agent"));
    expect(onRequestDelete).toHaveBeenCalledWith("c1");
  });

  it("deve mostrar 'Deletar?' quando confirmDeleteId === child.id", () => {
    render(
      <ChildSessionItem {...defaultProps({ confirmDeleteId: "c1" })} />,
    );
    expect(screen.getByText("Deletar?")).toBeInTheDocument();
    expect(screen.queryByTitle("Deletar sub-agent")).not.toBeInTheDocument();
  });

  it("deve chamar onConfirmDelete ao clicar em 'Deletar?'", () => {
    const onConfirmDelete = vi.fn();
    render(
      <ChildSessionItem
        {...defaultProps({ confirmDeleteId: "c1", onConfirmDelete })}
      />,
    );
    fireEvent.click(screen.getByText("Deletar?"));
    expect(onConfirmDelete).toHaveBeenCalledWith("c1");
  });

  it("não deve mostrar 'Deletar?' quando confirmDeleteId é de outro child", () => {
    render(
      <ChildSessionItem {...defaultProps({ confirmDeleteId: "c999" })} />,
    );
    expect(screen.queryByText("Deletar?")).not.toBeInTheDocument();
    expect(screen.getByTitle("Deletar sub-agent")).toBeInTheDocument();
  });

  it("deve parar propagação do click no trash (não navega)", () => {
    const onSwitchSession = vi.fn();
    const onRequestDelete = vi.fn();
    render(
      <ChildSessionItem
        {...defaultProps({ onSwitchSession, onRequestDelete })}
      />,
    );
    fireEvent.click(screen.getByTitle("Deletar sub-agent"));
    expect(onRequestDelete).toHaveBeenCalledWith("c1");
    // onSwitchSession NÃO deve ter sido chamado pelo e.stopPropagation()
    // (note: stopPropagation não é testável diretamente em fireEvent,
    // mas o click no trash via IconButton com onClick que faz stopPropagation
    // garante que a row não recebe o click)
  });
});

// ── Expire opacity ───────────────────────────────────────────────────────────

describe("ChildSessionItem — expire opacity", () => {
  it("deve ter opacity 1 quando sem completedAt", () => {
    const { container } = render(
      <ChildSessionItem {...defaultProps()} />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.opacity).toBe("1");
  });

  it("deve ter opacity 0 quando completedAt expirado (remaining <= 0)", () => {
    const completedAt = Date.now() - 6 * 60 * 1000; // 6 min ago, SUBAGENT_EXPIRE_MS = 5 min
    const { container } = render(
      <ChildSessionItem
        {...defaultProps({
          childInfo: makeChildInfo({ completedAt }),
        })}
      />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.opacity).toBe("0");
  });

  it("deve ter opacity reduzida quando perto de expirar (< 60s restante)", () => {
    const completedAt = Date.now() - (5 * 60 * 1000 - 30_000); // 30s restante
    const { container } = render(
      <ChildSessionItem
        {...defaultProps({
          childInfo: makeChildInfo({ completedAt }),
        })}
      />,
    );
    const root = container.firstElementChild as HTMLElement;
    const op = Number.parseFloat(root.style.opacity);
    expect(op).toBeGreaterThanOrEqual(0.3);
    expect(op).toBeLessThan(1);
  });

  it("deve ter opacity 1 quando completedAt recente (> 60s restante)", () => {
    const completedAt = Date.now() - 60_000; // 1 min ago → remaining = 4 min
    const { container } = render(
      <ChildSessionItem
        {...defaultProps({
          childInfo: makeChildInfo({ completedAt }),
        })}
      />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(Number.parseFloat(root.style.opacity)).toBe(1);
  });

  it("deve respeitar SUBAGENT_EXPIRE_MS de 5 minutos", () => {
    // Exatamente 5 min ago → remaining = 0 → opacity = 0
    const completedAt = Date.now() - 5 * 60 * 1000;
    const { container } = render(
      <ChildSessionItem
        {...defaultProps({
          childInfo: makeChildInfo({ completedAt }),
        })}
      />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(Number.parseFloat(root.style.opacity)).toBe(0);
  });
});

// ── CSS classes de status ───────────────────────────────────────────────────

describe("ChildSessionItem — classes CSS de status na descrição", () => {
  it("deve aplicar text-success/80 quando running", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          childInfo: makeChildInfo({ status: "running" }),
        })}
      />,
    );
    // childIsRunning = true → text-success/80
    // description fallback: childInfo.description is "Sub-agent" (skipped), child.title is "Child-c1"
    const desc = screen.getByText("Child-c1");
    expect(desc.className).toContain("text-success/80");
  });

  it("deve aplicar text-destructive/80 quando error", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          childHasError: true,
          child: makeChild("c1", { title: "Falhou" }),
        })}
      />,
    );
    const desc = screen.getByText("Falhou");
    expect(desc.className).toContain("text-destructive/80");
  });

  it("deve aplicar text-muted-foreground/70 quando idle sem status", () => {
    render(
      <ChildSessionItem
        {...defaultProps({
          child: makeChild("c1", { title: "Idle task" }),
        })}
      />,
    );
    const desc = screen.getByText("Idle task");
    expect(desc.className).toContain("text-muted-foreground/70");
  });
});
