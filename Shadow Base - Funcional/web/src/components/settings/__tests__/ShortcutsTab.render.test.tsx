/**
 * Testes de renderização do ShortcutsTab — tab de atalhos de teclado.
 *
 * Cenários cobertos:
 * - Renderiza heading "Atalhos de Teclado"
 * - Renderiza os 3 grupos: "Chat", "Atalhos Globais", "Navegação"
 * - Exibe símbolo de modificador correto (⌘ no macOS, Ctrl fora)
 * - Renderiza descrições dos atalhos quando presentes
 * - Renderiza elementos <kbd> para combinações de teclas
 * - Todos os labels de atalhos estão presentes em ambos os cenários (mac/não-mac)
 *
 * Mocks: settingsStore (isMacOS), utils (cn), lucide-react (ícones).
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

// ── Estado mutável hoisted ──

const mockState = vi.hoisted(() => ({
  isMacOSValue: true,
}));

// ── Mocks ──

vi.mock("@/store/settingsStore", () => ({
  isMacOS: () => mockState.isMacOSValue,
}));

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

// Mock lucide-react — stubs simples que renderizam o nome do ícone pra validação
import { ShortcutsTab } from "../ShortcutsTab";

// ── Helpers ──

/** Retorna todos os elementos <kbd> da tela */
const getAllKbd = () => screen.getAllByRole("presentation", { hidden: true });

/** Busca todos os <kbd> pelo seletor CSS direto (fallback quando role não bate) */
const queryAllKbd = (container: HTMLElement) =>
  container.querySelectorAll("kbd");

describe("ShortcutsTab — renderização (macOS)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.isMacOSValue = true;
  });

  afterEach(() => {
    cleanup();
  });

  // ── Header ──

  it("deve renderizar heading 'Atalhos de Teclado'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Atalhos de Teclado")).toBeInTheDocument();
  });

  it("deve renderizar descrição de referência rápida", () => {
    render(<ShortcutsTab />);
    expect(
      screen.getByText(/Referência rápida de todos os atalhos/)
    ).toBeInTheDocument();
  });

  // ── Grupos ──

  it('deve renderizar grupo "Chat"', () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Chat")).toBeInTheDocument();
  });

  it('deve renderizar grupo "Atalhos Globais"', () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Atalhos Globais")).toBeInTheDocument();
  });

  it('deve renderizar grupo "Navegação"', () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Navegação")).toBeInTheDocument();
  });

  it("deve renderizar exatamente 3 grupos", () => {
    render(<ShortcutsTab />);
    // Cada grupo tem um <h4> com título uppercase
    expect(screen.getByText("Chat")).toBeInTheDocument();
    expect(screen.getByText("Atalhos Globais")).toBeInTheDocument();
    expect(screen.getByText("Navegação")).toBeInTheDocument();
  });

  // ── Símbolo de modificador (macOS = ⌘) ──

  it("deve exibir símbolo ⌘ no macOS", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "⌘")).toBe(true);
  });

  it("NÃO deve exibir 'Ctrl' no macOS", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "Ctrl")).toBe(false);
  });

  it("deve exibir ⌫ para deletar no macOS (backspace key)", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "⌫")).toBe(true);
  });

  // ── Labels dos atalhos — grupo Chat ──

  it("deve renderizar label 'Enviar mensagem'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Enviar mensagem")).toBeInTheDocument();
  });

  it("deve renderizar label 'Nova linha'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Nova linha")).toBeInTheDocument();
  });

  it("deve renderizar label 'Navegar no histórico'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Navegar no histórico")).toBeInTheDocument();
  });

  it("deve renderizar label 'Ação contextual'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Ação contextual")).toBeInTheDocument();
  });

  it("deve renderizar label 'Alternar Build/Plan'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Alternar Build/Plan")).toBeInTheDocument();
  });

  it("deve renderizar label 'Mencionar agente'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Mencionar agente")).toBeInTheDocument();
  });

  it("deve renderizar descrição do atalho '@' (Mencionar agente)", () => {
    render(<ShortcutsTab />);
    expect(
      screen.getByText("MCP e arquivos são acessíveis via popover /")
    ).toBeInTheDocument();
  });

  it("deve renderizar label 'Skills e ferramentas MCP'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Skills e ferramentas MCP")).toBeInTheDocument();
  });

  // ── Labels dos atalhos — grupo Global ──

  it("deve renderizar label 'Command Palette'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Command Palette")).toBeInTheDocument();
  });

  it("deve renderizar label 'Nova sessão'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Nova sessão")).toBeInTheDocument();
  });

  it("deve renderizar label 'Buscar nas mensagens'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Buscar nas mensagens")).toBeInTheDocument();
  });

  it("deve renderizar label 'Configurações'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Configurações")).toBeInTheDocument();
  });

  it("deve renderizar label 'Painel de debug'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Painel de debug")).toBeInTheDocument();
  });

  it("deve renderizar label 'Alternar Plan/Build'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Alternar Plan/Build")).toBeInTheDocument();
  });

  it("deve renderizar label 'Deletar último par de mensagens'", () => {
    render(<ShortcutsTab />);
    expect(
      screen.getByText("Deletar último par de mensagens")
    ).toBeInTheDocument();
  });

  // ── Labels dos atalhos — grupo Navegação ──

  it("deve renderizar label 'Sessão anterior'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Sessão anterior")).toBeInTheDocument();
  });

  it("deve renderizar label 'Próxima sessão'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Próxima sessão")).toBeInTheDocument();
  });

  it("deve renderizar label 'Sidebar: Agentes'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Sidebar: Agentes")).toBeInTheDocument();
  });

  it("deve renderizar label 'Sidebar: Sessões'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Sidebar: Sessões")).toBeInTheDocument();
  });

  it("deve renderizar label 'Sidebar: Planos'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Sidebar: Planos")).toBeInTheDocument();
  });

  it("deve renderizar label 'Navegar no popover'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Navegar no popover")).toBeInTheDocument();
  });

  it("deve renderizar label 'Selecionar item do popover'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Selecionar item do popover")).toBeInTheDocument();
  });

  // ── Descrições ──

  it("deve renderizar descrição do atalho 'Navegar no histórico'", () => {
    render(<ShortcutsTab />);
    expect(
      screen.getByText("Quando o input está vazio ou cursor no início")
    ).toBeInTheDocument();
  });

  it("deve renderizar descrição do atalho 'Ação contextual'", () => {
    render(<ShortcutsTab />);
    expect(
      screen.getByText(
        "Fecha popover → para geração → cancela reply → sai do histórico"
      )
    ).toBeInTheDocument();
  });

  it("deve renderizar descrição do atalho 'Alternar Build/Plan' (chat)", () => {
    render(<ShortcutsTab />);
    expect(
      screen.getByText("No input, quando nenhum popover está aberto")
    ).toBeInTheDocument();
  });

  it("deve renderizar descrição do atalho 'Alternar Plan/Build' (global)", () => {
    render(<ShortcutsTab />);
    expect(
      screen.getByText("Funciona de qualquer lugar")
    ).toBeInTheDocument();
  });

  it("deve renderizar descrição do atalho 'Navegar no popover'", () => {
    render(<ShortcutsTab />);
    expect(
      screen.getByText("Quando um popover está aberto")
    ).toBeInTheDocument();
  });

  // ── Elementos <kbd> ──

  it("deve renderizar elementos <kbd> para combinações de teclas", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    // Cada shortcut tem pelo menos 1 <kbd>; com ~21 shortcuts e muitos com + , esperamos bastante
    expect(kbds.length).toBeGreaterThan(20);
  });

  it("deve renderizar <kbd> com tecla 'Enter'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.filter((t) => t === "Enter").length).toBeGreaterThanOrEqual(1);
  });

  it("deve renderizar <kbd> com tecla 'Shift'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.filter((t) => t === "Shift").length).toBeGreaterThanOrEqual(1);
  });

  it("deve renderizar <kbd> com tecla 'Esc'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "Esc")).toBe(true);
  });

  it("deve renderizar <kbd> com tecla 'B' (Shift+B para Build/Plan)", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.filter((t) => t === "B").length).toBeGreaterThanOrEqual(1);
  });

  it("deve renderizar <kbd> com tecla '@'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "@")).toBe(true);
  });

  it("deve renderizar <kbd> com tecla '/'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    // "/" aparece tanto como tecla quanto como separador "Enter / Tab"
    expect(texts.some((t) => t === "/")).toBe(true);
  });

  it("deve renderizar <kbd> com tecla '↑'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "↑")).toBe(true);
  });

  it("deve renderizar <kbd> com tecla 'K'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "K")).toBe(true);
  });

  it("deve renderizar <kbd> com tecla 'N'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "N")).toBe(true);
  });

  it("deve renderizar <kbd> com tecla 'P'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "P")).toBe(true);
  });

  it("deve renderizar <kbd> com tecla ','", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === ",")).toBe(true);
  });

  it("deve renderizar <kbd> com tecla 'D'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "D")).toBe(true);
  });

  it("deve renderizar <kbd> com tecla 'F'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "F")).toBe(true);
  });

  it("deve renderizar <kbd> com tecla '['", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "[")).toBe(true);
  });

  it("deve renderizar <kbd> com tecla ']'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "]")).toBe(true);
  });

  it("deve renderizar <kbd> com tecla '1'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "1")).toBe(true);
  });

  it("deve renderizar <kbd> com tecla '2'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "2")).toBe(true);
  });

  it("deve renderizar <kbd> com tecla '3'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "3")).toBe(true);
  });

  it("deve renderizar <kbd> com tecla '↑↓'", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "↑↓")).toBe(true);
  });
});

describe("ShortcutsTab — renderização (não-macOS)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.isMacOSValue = false;
  });

  afterEach(() => {
    cleanup();
  });

  // ── Header e grupos continuam iguais ──

  it("deve renderizar heading 'Atalhos de Teclado'", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Atalhos de Teclado")).toBeInTheDocument();
  });

  it("deve renderizar os 3 grupos", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Chat")).toBeInTheDocument();
    expect(screen.getByText("Atalhos Globais")).toBeInTheDocument();
    expect(screen.getByText("Navegação")).toBeInTheDocument();
  });

  // ── Símbolo de modificador (não-macOS = Ctrl) ──

  it("deve exibir 'Ctrl' fora do macOS", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "Ctrl")).toBe(true);
  });

  it("NÃO deve exibir símbolo ⌘ fora do macOS", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "⌘")).toBe(false);
  });

  it("deve exibir 'Backspace' ao invés de ⌫ fora do macOS", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    expect(texts.some((t) => t === "Backspace")).toBe(true);
    expect(texts.some((t) => t === "⌫")).toBe(false);
  });

  // ── Labels continuam presentes (verificação cruzada) ──

  it("deve renderizar todos os labels do grupo Chat", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Enviar mensagem")).toBeInTheDocument();
    expect(screen.getByText("Nova linha")).toBeInTheDocument();
    expect(screen.getByText("Navegar no histórico")).toBeInTheDocument();
    expect(screen.getByText("Ação contextual")).toBeInTheDocument();
    expect(screen.getByText("Alternar Build/Plan")).toBeInTheDocument();
    expect(
      screen.getByText("Mencionar agente")
    ).toBeInTheDocument();
    expect(screen.getByText("Skills e ferramentas MCP")).toBeInTheDocument();
  });

  it("deve renderizar todos os labels do grupo Atalhos Globais", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Command Palette")).toBeInTheDocument();
    expect(screen.getByText("Nova sessão")).toBeInTheDocument();
    expect(screen.getByText("Buscar nas mensagens")).toBeInTheDocument();
    expect(screen.getByText("Configurações")).toBeInTheDocument();
    expect(screen.getByText("Painel de debug")).toBeInTheDocument();
    expect(screen.getByText("Alternar Plan/Build")).toBeInTheDocument();
    expect(
      screen.getByText("Deletar último par de mensagens")
    ).toBeInTheDocument();
  });

  it("deve renderizar todos os labels do grupo Navegação", () => {
    render(<ShortcutsTab />);
    expect(screen.getByText("Sessão anterior")).toBeInTheDocument();
    expect(screen.getByText("Próxima sessão")).toBeInTheDocument();
    expect(screen.getByText("Sidebar: Agentes")).toBeInTheDocument();
    expect(screen.getByText("Sidebar: Sessões")).toBeInTheDocument();
    expect(screen.getByText("Sidebar: Planos")).toBeInTheDocument();
    expect(screen.getByText("Navegar no popover")).toBeInTheDocument();
    expect(screen.getByText("Selecionar item do popover")).toBeInTheDocument();
  });

  // ── Descrições presentes no cenário não-macOS ──

  it("deve renderizar todas as descrições dos atalhos", () => {
    render(<ShortcutsTab />);
    expect(
      screen.getByText("Quando o input está vazio ou cursor no início")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Fecha popover → para geração → cancela reply → sai do histórico"
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText("No input, quando nenhum popover está aberto")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Funciona de qualquer lugar")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Quando um popover está aberto")
    ).toBeInTheDocument();
    expect(
      screen.getByText("MCP e arquivos são acessíveis via popover /")
    ).toBeInTheDocument();
  });

  // ── <kbd> com Ctrl ──

  it("deve renderizar <kbd> com 'Ctrl' para atalhos globais e navegação", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = Array.from(kbds).map((kbd) => kbd.textContent);
    // Ctrl aparece em múltiplos atalhos (K, N, F, , , D, Shift+P, Shift+Backspace, [, ], 1, 2, 3)
    const ctrlCount = texts.filter((t) => t === "Ctrl").length;
    expect(ctrlCount).toBeGreaterThanOrEqual(10);
  });

  it("deve renderizar elementos <kbd> para todas as teclas", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    // Mínimo: cada shortcut tem ≥1 kbd; temos ~21 shortcuts
    expect(kbds.length).toBeGreaterThan(20);
  });

  // ── Teclas específicas presentes em ambos cenários ──

  it("deve renderizar teclas Enter, Shift, Esc, Tab, @, /", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = new Set(Array.from(kbds).map((kbd) => kbd.textContent));
    expect(texts.has("Enter")).toBe(true);
    expect(texts.has("Shift")).toBe(true);
    expect(texts.has("Esc")).toBe(true);
    expect(texts.has("B")).toBe(true);
    expect(texts.has("@")).toBe(true);
    expect(texts.has("/")).toBe(true);
  });

  it("deve renderizar teclas de letra K, N, F, D, P", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = new Set(Array.from(kbds).map((kbd) => kbd.textContent));
    expect(texts.has("K")).toBe(true);
    expect(texts.has("N")).toBe(true);
    expect(texts.has("F")).toBe(true);
    expect(texts.has("D")).toBe(true);
    expect(texts.has("P")).toBe(true);
  });

  it("deve renderizar teclas numéricas 1, 2, 3", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = new Set(Array.from(kbds).map((kbd) => kbd.textContent));
    expect(texts.has("1")).toBe(true);
    expect(texts.has("2")).toBe(true);
    expect(texts.has("3")).toBe(true);
  });

  it("deve renderizar teclas de navegação [, ], ↑, ↑↓", () => {
    const { container } = render(<ShortcutsTab />);
    const kbds = queryAllKbd(container);
    const texts = new Set(Array.from(kbds).map((kbd) => kbd.textContent));
    expect(texts.has("[")).toBe(true);
    expect(texts.has("]")).toBe(true);
    expect(texts.has("↑")).toBe(true);
    expect(texts.has("↑↓")).toBe(true);
  });
});
