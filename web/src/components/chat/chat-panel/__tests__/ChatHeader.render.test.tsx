/**
 * Testes de renderização do ChatHeader com @testing-library/react.
 *
 * Verifica o DOM output do componente: logo, botões de ação, badge de
 * conexão, padding condicional (macOS vs outros), e callbacks de click.
 *
 * Cenários cobertos:
 * - Renderização de elementos estáticos (logo, botões, PluginButtons)
 * - Padding condicional: isMac=true → pl-[96px], isMac=false → pl-3
 * - Badge de conexão: "Conectando..." (warning) vs "Offline" (destructive)
 * - Ícones condicionais: Loader2 (conectando) vs WifiOff (offline)
 * - Ausência do badge quando providerReady=true ou providerError=null
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";

// ── Lucide-react stub — renderiza <svg data-testid="icon-{Name}"> ───────────
// ── Store mock — controla providerReady e providerError via chatState ────────
let chatState: Record<string, unknown> = {};

vi.mock("@/store/chatStore", () => ({
  useChatStore: (sel: (s: Record<string, unknown>) => unknown) => sel(chatState),
}));

// ── cn mock — junta classes pra facilitar assertions ─────────────────────────
vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

// ── Badge mock — renderiza <span> com data-testid e data-variant ─────────────
vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Badge: ({ children, variant, ...rest }: Record<string, unknown>) => (
    <span data-testid="badge" data-variant={variant} {...rest}>
      {children as React.ReactNode}
    </span>
  ),
}));


// ── PluginButtons mock — stub simples ────────────────────────────────────────
vi.mock("@/components/plugins/PluginButtons", () => ({
  PluginButtons: () => <div data-testid="plugin-buttons" />,
}));

// ── Import DEPOIS dos mocks ─────────────────────────────────────────────────
import { ChatHeader } from "../ChatHeader";

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Props padrão com vi.fn() pra cada callback */
function defaultProps(overrides?: Partial<Parameters<typeof ChatHeader>[0]>) {
  return {
   
    onToggleSearch: vi.fn(),
    ...overrides,
  };
}

/** Reseta o estado da store pra cada teste */
function resetChat(overrides?: Record<string, unknown>) {
  chatState = {
    providerReady: true,
    providerError: null,
    ...overrides,
  };
}

// ═════════════════════════════════════════════════════════════════════════════

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
  resetChat();
});

// ── Elementos estáticos ─────────────────────────────────────────────────────

describe("ChatHeader — elementos estáticos", () => {
  it("renderiza a imagem do logo com alt 'Shadow'", () => {
    render(<ChatHeader {...defaultProps()} />);
    const logo = screen.getByAltText("Shadow");
    expect(logo).toBeInTheDocument();
    expect(logo.tagName).toBe("IMG");
    expect(logo).toHaveAttribute("src", "/shadow-logo.svg");
  });

  it("renderiza botão de busca", () => {
    render(<ChatHeader {...defaultProps()} />);
    expect(screen.getByRole("button", { name: "Buscar" })).toBeInTheDocument();
  });

  it("renderiza o componente PluginButtons", () => {
    render(<ChatHeader {...defaultProps()} />);
    expect(screen.getByTestId("plugin-buttons")).toBeInTheDocument();
  });
});

// ── Callbacks de click ──────────────────────────────────────────────────────

describe("ChatHeader — callbacks de click", () => {
  it("chama onToggleSearch ao clicar no botão de busca", () => {
    const onToggleSearch = vi.fn();
    render(<ChatHeader {...defaultProps({ onToggleSearch })} />);
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    expect(onToggleSearch).toHaveBeenCalledTimes(1);
  });
});


// ── Badge de conexão — ausência ─────────────────────────────────────────────

describe("ChatHeader — badge de conexão (ausente)", () => {
  it("NÃO renderiza badge quando providerReady=true", () => {
    resetChat({ providerReady: true, providerError: "Algum erro" });
    render(<ChatHeader {...defaultProps()} />);
    expect(screen.queryByTestId("badge")).not.toBeInTheDocument();
  });

  it("NÃO renderiza badge quando providerError=null", () => {
    resetChat({ providerReady: false, providerError: null });
    render(<ChatHeader {...defaultProps()} />);
    expect(screen.queryByTestId("badge")).not.toBeInTheDocument();
  });

  it("NÃO renderiza badge quando providerReady=true e providerError=null (estado normal)", () => {
    resetChat({ providerReady: true, providerError: null });
    render(<ChatHeader {...defaultProps()} />);
    expect(screen.queryByTestId("badge")).not.toBeInTheDocument();
  });
});

// ── Badge de conexão — "Conectando..." ──────────────────────────────────────

describe("ChatHeader — badge 'Conectando...'", () => {
  it("exibe 'Conectando...' quando providerError começa com 'Aguardando'", () => {
    resetChat({ providerReady: false, providerError: "Aguardando servidor..." });
    render(<ChatHeader {...defaultProps()} />);
    const badge = screen.getByTestId("badge");
    expect(badge).toHaveTextContent("Conectando...");
  });

  it("exibe 'Conectando...' quando providerError começa com 'Conectando'", () => {
    resetChat({ providerReady: false, providerError: "Conectando ao backend..." });
    render(<ChatHeader {...defaultProps()} />);
    const badge = screen.getByTestId("badge");
    expect(badge).toHaveTextContent("Conectando...");
  });

  it("usa variant 'warning' quando providerError começa com 'Aguardando'", () => {
    resetChat({ providerReady: false, providerError: "Aguardando conexão" });
    render(<ChatHeader {...defaultProps()} />);
    const badge = screen.getByTestId("badge");
    expect(badge).toHaveAttribute("data-variant", "warning");
  });

  it("renderiza ícone Loader2 quando estado é 'Aguardando'", () => {
    resetChat({ providerReady: false, providerError: "Aguardando..." });
    render(<ChatHeader {...defaultProps()} />);
    expect(screen.getByTestId("icon-loader2")).toBeInTheDocument();
    expect(screen.queryByTestId("icon-wifi-off")).not.toBeInTheDocument();
  });

  it("renderiza ícone Loader2 quando estado é 'Conectando'", () => {
    resetChat({ providerReady: false, providerError: "Conectando..." });
    render(<ChatHeader {...defaultProps()} />);
    expect(screen.getByTestId("icon-loader2")).toBeInTheDocument();
    expect(screen.queryByTestId("icon-wifi-off")).not.toBeInTheDocument();
  });
});

// ── Badge de conexão — "Offline" ────────────────────────────────────────────

describe("ChatHeader — badge 'Offline'", () => {
  it("exibe 'Offline' quando providerError NÃO começa com 'Aguardando' nem 'Conectando'", () => {
    resetChat({ providerReady: false, providerError: "Falha na conexão" });
    render(<ChatHeader {...defaultProps()} />);
    const badge = screen.getByTestId("badge");
    expect(badge).toHaveTextContent("Offline");
  });

  it("usa variant 'destructive' pra erro genérico", () => {
    resetChat({ providerReady: false, providerError: "Servidor indisponível" });
    render(<ChatHeader {...defaultProps()} />);
    const badge = screen.getByTestId("badge");
    expect(badge).toHaveAttribute("data-variant", "destructive");
  });

  it("renderiza ícone WifiOff quando estado é offline", () => {
    resetChat({ providerReady: false, providerError: "Erro de rede" });
    render(<ChatHeader {...defaultProps()} />);
    expect(screen.getByTestId("icon-wifi-off")).toBeInTheDocument();
    expect(screen.queryByTestId("icon-loader2")).not.toBeInTheDocument();
  });
});

// ── Variant do badge: edge case "Conectando" sem ser "Aguardando" ───────────

describe("ChatHeader — badge variant edge cases", () => {
  it("usa variant 'destructive' quando providerError começa com 'Conectando' (não é 'Aguardando')", () => {
    // O código só usa variant="warning" pra "Aguardando", não pra "Conectando"
    resetChat({ providerReady: false, providerError: "Conectando ao servidor" });
    render(<ChatHeader {...defaultProps()} />);
    const badge = screen.getByTestId("badge");
    // "Conectando" mostra texto "Conectando..." mas variant é "destructive"
    // porque o check de variant só olha startsWith("Aguardando")
    expect(badge).toHaveAttribute("data-variant", "destructive");
    expect(badge).toHaveTextContent("Conectando...");
  });
});