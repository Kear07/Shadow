/**
 * @vitest-environment happy-dom
 *
 * SearchBar — testes da barra de busca de mensagens no chat.
 *
 * Cenários cobertos:
 * - open=false retorna null
 * - open=true renderiza input
 * - Busca encontra matches case-insensitive
 * - Exibe contagem "N/M" e "0/0"
 * - Enter navega para próximo match
 * - Shift+Enter navega para match anterior
 * - Escape chama onClose
 * - Botões ArrowUp/ArrowDown navegam entre matches
 * - Mensagens de sistema são ignoradas na busca
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

// ── Mock state ──

const mockChatState = vi.hoisted(() => ({
  messages: [] as Array<{
    id: string;
    role: string;
    content: string;
  }>,
}));

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: typeof mockChatState) => unknown) => selector(mockChatState),
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { SearchBar } from "../SearchBar";

// ── Helpers ──

function setMessages(msgs: Array<{ id: string; role: string; content: string }>) {
  mockChatState.messages = msgs;
}

const sampleMessages = [
  { id: "msg-1", role: "user", content: "Olá, tudo bem?" },
  { id: "msg-2", role: "assistant", content: "Olá! Como posso ajudar?" },
  { id: "msg-3", role: "user", content: "Preciso de ajuda com React" },
  { id: "msg-4", role: "system", content: "Sistema inicializado com sucesso" },
  { id: "msg-5", role: "assistant", content: "React é uma biblioteca JavaScript para construir interfaces" },
];

function getInput(): HTMLInputElement {
  return screen.getByPlaceholderText("Buscar nas mensagens...");
}

// ── Testes ──

describe("SearchBar", () => {
  const onClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    setMessages(sampleMessages);
    // Mock scrollIntoView que não existe no happy-dom
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
  });

  it("deve retornar null quando open=false", () => {
    const { container } = render(<SearchBar open={false} onClose={onClose} />);
    expect(container.innerHTML).toBe("");
  });

  it("deve renderizar input quando open=true", () => {
    render(<SearchBar open onClose={onClose} />);
    expect(getInput()).toBeInTheDocument();
  });

  it("deve encontrar matches case-insensitive", () => {
    render(<SearchBar open onClose={onClose} />);

    fireEvent.change(getInput(), { target: { value: "olá" } });

    // "olá" aparece em msg-1 e msg-2 (case-insensitive)
    expect(screen.getByText("1/2")).toBeInTheDocument();
  });

  it('deve exibir "0/0" quando query não encontra nada', () => {
    render(<SearchBar open onClose={onClose} />);

    fireEvent.change(getInput(), { target: { value: "xyznonexistent" } });

    expect(screen.getByText("0/0")).toBeInTheDocument();
  });

  it("não deve exibir contagem quando query está vazia", () => {
    render(<SearchBar open onClose={onClose} />);

    // Sem digitar nada, não deve ter nenhum indicador de contagem
    expect(screen.queryByText("0/0")).not.toBeInTheDocument();
  });

  it("deve exibir contagem correta N/M", () => {
    render(<SearchBar open onClose={onClose} />);

    fireEvent.change(getInput(), { target: { value: "react" } });

    // "React" aparece em msg-3 e msg-5 (case-insensitive)
    expect(screen.getByText("1/2")).toBeInTheDocument();
  });

  it("deve navegar para próximo match com Enter", () => {
    render(<SearchBar open onClose={onClose} />);

    fireEvent.change(getInput(), { target: { value: "olá" } });
    expect(screen.getByText("1/2")).toBeInTheDocument();

    // Enter → próximo match
    fireEvent.keyDown(getInput(), { key: "Enter" });
    expect(screen.getByText("2/2")).toBeInTheDocument();
  });

  it("deve navegar para match anterior com Shift+Enter", () => {
    render(<SearchBar open onClose={onClose} />);

    fireEvent.change(getInput(), { target: { value: "olá" } });

    // Ir pro segundo match
    fireEvent.keyDown(getInput(), { key: "Enter" });
    expect(screen.getByText("2/2")).toBeInTheDocument();

    // Shift+Enter → match anterior
    fireEvent.keyDown(getInput(), { key: "Enter", shiftKey: true });
    expect(screen.getByText("1/2")).toBeInTheDocument();
  });

  it("deve chamar onClose quando Escape é pressionado", () => {
    render(<SearchBar open onClose={onClose} />);

    fireEvent.keyDown(getInput(), { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("deve navegar com botão ArrowUp (match anterior)", () => {
    render(<SearchBar open onClose={onClose} />);

    fireEvent.change(getInput(), { target: { value: "olá" } });

    // Avança pro segundo
    fireEvent.keyDown(getInput(), { key: "Enter" });
    expect(screen.getByText("2/2")).toBeInTheDocument();

    // Botões na ordem: ArrowUp (0), ArrowDown (1), Close (2)
    const buttons = screen.getAllByRole("button");
    // ArrowUp é o primeiro botão (index 0)
    fireEvent.click(buttons[0]);

    expect(screen.getByText("1/2")).toBeInTheDocument();
  });

  it("deve navegar com botão ArrowDown (próximo match)", () => {
    render(<SearchBar open onClose={onClose} />);

    fireEvent.change(getInput(), { target: { value: "olá" } });
    expect(screen.getByText("1/2")).toBeInTheDocument();

    // Botões na ordem: ArrowUp (0), ArrowDown (1), Close (2)
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[1]);

    expect(screen.getByText("2/2")).toBeInTheDocument();
  });

  it("deve ignorar mensagens de sistema na busca", () => {
    setMessages([
      { id: "msg-1", role: "user", content: "sistema ok" },
      { id: "msg-2", role: "system", content: "sistema inicializado" },
      { id: "msg-3", role: "assistant", content: "o sistema está funcionando" },
    ]);

    render(<SearchBar open onClose={onClose} />);

    fireEvent.change(getInput(), { target: { value: "sistema" } });

    // "sistema" aparece em msg-1 e msg-3 (msg-2 é system, ignorada)
    expect(screen.getByText("1/2")).toBeInTheDocument();
  });

  it("deve fazer wrap-around ao navegar além do último match", () => {
    render(<SearchBar open onClose={onClose} />);

    fireEvent.change(getInput(), { target: { value: "olá" } });
    expect(screen.getByText("1/2")).toBeInTheDocument();

    // Avança: 1→2→1 (wrap)
    fireEvent.keyDown(getInput(), { key: "Enter" });
    expect(screen.getByText("2/2")).toBeInTheDocument();

    fireEvent.keyDown(getInput(), { key: "Enter" });
    expect(screen.getByText("1/2")).toBeInTheDocument();
  });

  it("deve desabilitar botões de navegação quando não há matches", () => {
    render(<SearchBar open onClose={onClose} />);

    fireEvent.change(getInput(), { target: { value: "xyznonexistent" } });

    // Botões na ordem: ArrowUp (0), ArrowDown (1), Close (2)
    const buttons = screen.getAllByRole("button");
    expect(buttons[0]).toBeDisabled();
    expect(buttons[1]).toBeDisabled();
  });

  it("deve resetar currentMatch ao mudar a query", () => {
    render(<SearchBar open onClose={onClose} />);

    fireEvent.change(getInput(), { target: { value: "olá" } });
    fireEvent.keyDown(getInput(), { key: "Enter" }); // vai pro 2/2
    expect(screen.getByText("2/2")).toBeInTheDocument();

    // Muda a query — deve resetar pra 1/N
    fireEvent.change(getInput(), { target: { value: "react" } });
    expect(screen.getByText("1/2")).toBeInTheDocument();
  });

  it("deve encontrar múltiplas ocorrências na mesma mensagem", () => {
    setMessages([
      { id: "msg-1", role: "user", content: "ola ola ola" },
    ]);

    render(<SearchBar open onClose={onClose} />);

    fireEvent.change(getInput(), { target: { value: "ola" } });

    // 3 ocorrências na mesma mensagem
    expect(screen.getByText("1/3")).toBeInTheDocument();
  });
});
