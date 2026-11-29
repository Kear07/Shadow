/**
 * Testes para CommandPalette — Command Palette (Cmd+K) estilo Spotlight.
 *
 * Cobre: render condicional, busca/filtro, navegação por teclado,
 * backdrop close, comandos fixos, adaptação mod key (Mac/Win),
 * dividers de categoria, hasMessages, focusAndInsert para @ e /.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";

// ── Mocks de stores (hoisted) ──

const mockCreateNewSession = vi.fn();
const mockClearMessages = vi.fn();
const mockAbortCurrentSession = vi.fn();
const mockSetSessionInputMode = vi.fn();

const mockChatStoreState = vi.hoisted(() => ({
  createNewSession: vi.fn(),
  clearMessages: vi.fn(),
  abortCurrentSession: vi.fn(),
  sessionInputMode: "build" as "build" | "plan",
  setSessionInputMode: vi.fn(),
}));

vi.mock("@/store/chatStore", () => ({
  useChatStore: Object.assign(
    (selector: (s: typeof mockChatStoreState) => unknown) => selector(mockChatStoreState),
    {
      getState: () => mockChatStoreState,
    },
  ),
}));

let mockIsMac = true;

vi.mock("@/store/settingsStore", () => ({
  isMacOS: () => mockIsMac,
}));

// ── Mock lucide-react icons (evita rendering issues em happy-dom) ──
import { CommandPalette } from "../CommandPalette";

// ── Helper de render ──

interface PaletteOverrides {
  open?: boolean;
  onClose?: () => void;
  onOpenSettings?: () => void;
  onOpenExport?: () => void;
  inputActionsRef?: React.RefObject<{ focusAndInsert: (prefix?: string) => void } | null>;
  hasMessages?: boolean;
  sessionTitle?: string;
}

const renderPalette = (overrides: PaletteOverrides = {}) => {
  const defaultProps = {
    open: true,
    onClose: vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenExport: vi.fn(),
    hasMessages: true,
    sessionTitle: "Sessão atual",
    ...overrides,
  };
  const result = render(<CommandPalette {...defaultProps} />);
  return { ...result, props: defaultProps };
};

// ── Setup / Teardown ──

beforeEach(() => {
  vi.useFakeTimers();
  mockIsMac = true;
  mockChatStoreState.createNewSession = mockCreateNewSession;
  mockChatStoreState.clearMessages = mockClearMessages;
  mockChatStoreState.abortCurrentSession = mockAbortCurrentSession;
  mockChatStoreState.setSessionInputMode = mockSetSessionInputMode;
  mockChatStoreState.sessionInputMode = "build";
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// ═══════════════════════════════════════════════════════════════════
// Render condicional
// ═══════════════════════════════════════════════════════════════════

describe("CommandPalette — render condicional", () => {
  it("renderiza quando open=true", () => {
    renderPalette({ open: true });
    expect(screen.getByPlaceholderText("O que você procura?")).toBeInTheDocument();
  });

  it("não renderiza quando open=false", () => {
    renderPalette({ open: false });
    expect(screen.queryByPlaceholderText("O que você procura?")).not.toBeInTheDocument();
  });
});

// ═══════════════════════════════════════════════════════════════════
// Comandos fixos
// ═══════════════════════════════════════════════════════════════════

describe("CommandPalette — comandos fixos", () => {
  it("exibe todos os comandos fixos quando hasMessages=true", () => {
    renderPalette({ hasMessages: true });
    const buttons = screen.getAllByRole("button");
    const labels = buttons.map((b) => b.textContent);

    expect(labels.some((l) => l?.includes("Nova sessão"))).toBe(true);
    expect(labels.some((l) => l?.includes("Configurações"))).toBe(true);
    expect(labels.some((l) => l?.includes("Exportar conversa"))).toBe(true);
    expect(labels.some((l) => l?.includes("Limpar mensagens"))).toBe(true);
    expect(labels.some((l) => l?.includes("Selecionar agente"))).toBe(true);
    expect(labels.some((l) => l?.includes("Usar skill"))).toBe(true);
    expect(labels.some((l) => l?.includes("Alternar Plan/Build"))).toBe(true);
    expect(labels.some((l) => l?.includes("Parar geração"))).toBe(true);
  });

  it("oculta comandos de session-action quando hasMessages=false", () => {
    renderPalette({ hasMessages: false });
    const buttons = screen.getAllByRole("button");
    const labels = buttons.map((b) => b.textContent);

    expect(labels.some((l) => l?.includes("Exportar conversa"))).toBe(false);
    expect(labels.some((l) => l?.includes("Limpar mensagens"))).toBe(false);

    // Comandos não dependentes de mensagens continuam visíveis
    expect(labels.some((l) => l?.includes("Nova sessão"))).toBe(true);
    expect(labels.some((l) => l?.includes("Configurações"))).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════
// Busca e filtro
// ═══════════════════════════════════════════════════════════════════

describe("CommandPalette — busca e filtro", () => {
  it("filtra comandos pelo label", () => {
    renderPalette();
    const input = screen.getByPlaceholderText("O que você procura?");
    fireEvent.change(input, { target: { value: "Nova" } });

    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0].textContent).toContain("Nova sessão");
  });

  it("filtra comandos pela description", () => {
    renderPalette();
    const input = screen.getByPlaceholderText("O que você procura?");
    fireEvent.change(input, { target: { value: "Interromper" } });

    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0].textContent).toContain("Parar geração");
  });

  it("exibe mensagem quando nenhum resultado é encontrado", () => {
    renderPalette();
    const input = screen.getByPlaceholderText("O que você procura?");
    fireEvent.change(input, { target: { value: "xyzzy_impossivel_achar" } });

    expect(screen.getByText("Nenhum resultado encontrado")).toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("busca é accent-insensitive (sessao encontra sessão)", () => {
    renderPalette();
    const input = screen.getByPlaceholderText("O que você procura?");
    fireEvent.change(input, { target: { value: "sessao" } });

    const buttons = screen.getAllByRole("button");
    // "Nova sessão" tem "sessão" no label, deve bater com "sessao"
    expect(buttons.some((b) => b.textContent?.includes("Nova sessão"))).toBe(true);
  });

  it("reseta índice selecionado ao digitar", () => {
    renderPalette();
    const input = screen.getByPlaceholderText("O que você procura?");

    // Navega pra baixo pra mudar o índice
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });

    // Ao digitar, o índice deve voltar a 0 (primeiro item selecionado)
    fireEvent.change(input, { target: { value: "N" } });

    // O primeiro item filtrado deve ter a description visível (= selecionado)
    const buttons = screen.getAllByRole("button");
    // O primeiro button deve conter a description (só aparece quando selecionado)
    expect(buttons[0].textContent).toContain("Criar uma nova sessão de chat");
  });
});

// ═══════════════════════════════════════════════════════════════════
// Navegação por teclado
// ═══════════════════════════════════════════════════════════════════

describe("CommandPalette — navegação por teclado", () => {
  it("ArrowDown move a seleção para baixo", () => {
    // Ordem por categoria: session → action → settings → session-action
    // [0] Nova sessão (session)
    // [1] Selecionar agente (action)
    // [2] Usar skill (action)
    // ...
    renderPalette();
    const input = screen.getByPlaceholderText("O que você procura?");

    // Inicialmente, primeiro item selecionado → description visível
    const buttons = screen.getAllByRole("button");
    expect(buttons[0].textContent).toContain("Criar uma nova sessão de chat");

    fireEvent.keyDown(input, { key: "ArrowDown" });

    // Agora o segundo item (Selecionar agente) deve ter sua description
    const updatedButtons = screen.getAllByRole("button");
    expect(updatedButtons[0].textContent).not.toContain("Criar uma nova sessão de chat");
    expect(updatedButtons[1].textContent).toContain("Focar no chat e abrir lista de agentes");
  });

  it("ArrowUp move a seleção para cima", () => {
    renderPalette();
    const input = screen.getByPlaceholderText("O que você procura?");

    // Move pra baixo 2x (idx 2 = Usar skill), depois volta 1x (idx 1 = Selecionar agente)
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowUp" });

    const buttons = screen.getAllByRole("button");
    // Index 1 = Selecionar agente (action)
    expect(buttons[1].textContent).toContain("Focar no chat e abrir lista de agentes");
  });

  it("ArrowUp não vai abaixo de 0", () => {
    renderPalette();
    const input = screen.getByPlaceholderText("O que você procura?");

    // Tenta subir quando já está no topo
    fireEvent.keyDown(input, { key: "ArrowUp" });
    fireEvent.keyDown(input, { key: "ArrowUp" });

    const buttons = screen.getAllByRole("button");
    // Primeiro item continua selecionado
    expect(buttons[0].textContent).toContain("Criar uma nova sessão de chat");
  });

  it("Enter executa o comando selecionado", () => {
    const { props } = renderPalette();
    const input = screen.getByPlaceholderText("O que você procura?");

    // Primeiro item = "Nova sessão" → chama createNewSession + onClose
    fireEvent.keyDown(input, { key: "Enter" });

    expect(mockCreateNewSession).toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalled();
  });

  it("Escape fecha a palette", () => {
    const { props } = renderPalette();
    const input = screen.getByPlaceholderText("O que você procura?");

    fireEvent.keyDown(input, { key: "Escape" });

    expect(props.onClose).toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════
// Backdrop click
// ═══════════════════════════════════════════════════════════════════

describe("CommandPalette — backdrop", () => {
  it("clicar no backdrop fecha a palette", () => {
    const { props, container } = renderPalette();

    // O backdrop é o primeiro div (fixed inset-0)
    const backdrop = container.firstElementChild as HTMLElement;
    // Simula clique no próprio backdrop (target === currentTarget)
    fireEvent.click(backdrop);

    expect(props.onClose).toHaveBeenCalled();
  });

  it("clicar no conteúdo interno não fecha", () => {
    const { props } = renderPalette();
    const input = screen.getByPlaceholderText("O que você procura?");

    fireEvent.click(input);

    expect(props.onClose).not.toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════
// Mod key adapta ao OS
// ═══════════════════════════════════════════════════════════════════

describe("CommandPalette — mod key por OS", () => {
  it("exibe ⌘ no macOS", () => {
    mockIsMac = true;
    renderPalette();

    // O shortcut de "Nova sessão" é `${mod}N` → "⌘N"
    expect(screen.getByText("⌘N")).toBeInTheDocument();
  });

  it("exibe Ctrl+ no Windows/Linux", () => {
    mockIsMac = false;
    renderPalette();

    expect(screen.getByText("Ctrl+N")).toBeInTheDocument();
  });
});

// ═══════════════════════════════════════════════════════════════════
// Dividers de categoria
// ═══════════════════════════════════════════════════════════════════

describe("CommandPalette — dividers entre categorias", () => {
  it("exibe dividers de categoria entre grupos diferentes", () => {
    const { container } = renderPalette({ hasMessages: true });

    // Os dividers usam text-[0.625rem] uppercase tracking-wider
    const dividers = container.querySelectorAll(".uppercase.tracking-wider");
    expect(dividers.length).toBeGreaterThan(0);

    const dividerTexts = Array.from(dividers).map((d) => d.textContent);
    // Deve ter pelo menos categorias como "Ações", "Configurações" ou "Sessão atual"
    expect(dividerTexts.length).toBeGreaterThanOrEqual(2);
  });

  it("usa sessionTitle como label do divider de session-action", () => {
    const { container } = renderPalette({ hasMessages: true, sessionTitle: "Minha Conversa" });

    const dividers = container.querySelectorAll(".uppercase.tracking-wider");
    const dividerTexts = Array.from(dividers).map((d) => d.textContent);

    expect(dividerTexts).toContain("Minha Conversa");
  });

  it("usa 'Sessão atual' como fallback quando sessionTitle é undefined", () => {
    const { container } = renderPalette({ hasMessages: true, sessionTitle: undefined });

    const dividers = container.querySelectorAll(".uppercase.tracking-wider");
    const dividerTexts = Array.from(dividers).map((d) => d.textContent);

    expect(dividerTexts).toContain("Sessão atual");
  });
});

// ═══════════════════════════════════════════════════════════════════
// Ações: focusAndInsert para @ e /
// ═══════════════════════════════════════════════════════════════════

describe("CommandPalette — focusAndInsert para @ e /", () => {
  it("chama focusAndInsert('@') ao executar 'Selecionar agente'", () => {
    const focusAndInsert = vi.fn();
    const ref = { current: { focusAndInsert } };

    const { props } = renderPalette({ inputActionsRef: ref });
    const input = screen.getByPlaceholderText("O que você procura?");

    // Filtra para o comando "Selecionar agente"
    fireEvent.change(input, { target: { value: "Selecionar agente" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(props.onClose).toHaveBeenCalled();

    // focusAndInsert é chamado após setTimeout de 100ms
    vi.advanceTimersByTime(150);
    expect(focusAndInsert).toHaveBeenCalledWith("@");
  });

  it("chama focusAndInsert('/') ao executar 'Usar skill'", () => {
    const focusAndInsert = vi.fn();
    const ref = { current: { focusAndInsert } };

    const { props } = renderPalette({ inputActionsRef: ref });
    const input = screen.getByPlaceholderText("O que você procura?");

    // Filtra para o comando "Usar skill"
    fireEvent.change(input, { target: { value: "Usar skill" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(props.onClose).toHaveBeenCalled();

    vi.advanceTimersByTime(150);
    expect(focusAndInsert).toHaveBeenCalledWith("/");
  });
});

// ═══════════════════════════════════════════════════════════════════
// Execução de ações específicas
// ═══════════════════════════════════════════════════════════════════

describe("CommandPalette — execução de ações", () => {
  it("'Nova sessão' chama createNewSession e onClose", () => {
    const { props } = renderPalette();
    const input = screen.getByPlaceholderText("O que você procura?");

    fireEvent.change(input, { target: { value: "Nova sessão" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(mockCreateNewSession).toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalled();
  });

  it("'Configurações' chama onOpenSettings e onClose", () => {
    const { props } = renderPalette();
    const input = screen.getByPlaceholderText("O que você procura?");

    fireEvent.change(input, { target: { value: "Configurações" } });
    // Pode filtrar mais de 1, garantir que Configurações está selecionada
    fireEvent.keyDown(input, { key: "Enter" });

    expect(props.onOpenSettings).toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalled();
  });

  it("'Exportar conversa' chama onOpenExport e onClose", () => {
    const { props } = renderPalette({ hasMessages: true });
    const input = screen.getByPlaceholderText("O que você procura?");

    fireEvent.change(input, { target: { value: "Exportar" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(props.onOpenExport).toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalled();
  });

  it("'Limpar mensagens' chama clearMessages e onClose", () => {
    const { props } = renderPalette({ hasMessages: true });
    const input = screen.getByPlaceholderText("O que você procura?");

    fireEvent.change(input, { target: { value: "Limpar" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(mockClearMessages).toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalled();
  });

  it("'Alternar Plan/Build' chama setSessionInputMode e onClose", () => {
    const { props } = renderPalette();
    const input = screen.getByPlaceholderText("O que você procura?");

    fireEvent.change(input, { target: { value: "Alternar" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(mockSetSessionInputMode).toHaveBeenCalledWith("plan");
    expect(props.onClose).toHaveBeenCalled();
  });

  it("'Parar geração' chama abortCurrentSession e onClose", () => {
    const { props } = renderPalette();
    const input = screen.getByPlaceholderText("O que você procura?");

    fireEvent.change(input, { target: { value: "Parar" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(mockAbortCurrentSession).toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════
// Click direto nos itens
// ═══════════════════════════════════════════════════════════════════

describe("CommandPalette — click em itens", () => {
  it("clicar em um comando executa sua ação", () => {
    const { props } = renderPalette();

    const buttons = screen.getAllByRole("button");
    // Primeiro botão = "Nova sessão"
    fireEvent.click(buttons[0]);

    expect(mockCreateNewSession).toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalled();
  });

  it("mouseEnter atualiza a seleção (description aparece)", () => {
    renderPalette();

    const buttons = screen.getAllByRole("button");
    // Hover no segundo item (Selecionar agente, na ordem por categoria)
    fireEvent.mouseEnter(buttons[1]);

    // Segundo item agora deve mostrar sua description
    expect(buttons[1].textContent).toContain("Focar no chat e abrir lista de agentes");
  });
});
