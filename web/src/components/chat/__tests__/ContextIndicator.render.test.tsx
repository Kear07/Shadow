/** @vitest-environment happy-dom */
/**
 * Testes de renderização do ContextIndicator — pill de uso de contexto.
 *
 * Cenários cobertos:
 * - Retorna null quando contextUsage é null
 * - Exibe percentual corretamente
 * - Cor verde para uso baixo (< 50%)
 * - Cor warning para uso médio (50-89%)
 * - Cor destructive para uso alto (>= 90%)
 * - Tooltip com detalhes de tokens
 * - Abre popover ao clicar
 * - Popover mostra detalhes (tokens, limite, mensagens)
 * - Aviso de contexto grande (>= 75%)
 * - Aviso crítico (>= 90%)
 * - Botão de compactar no popover
 * - Formato de tokens em português (mil para >= 1000)
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

// ─── Mocks ──────────────────────────────────────────────────────────

let mockContextUsage: {
  usage: number;
  estimatedTokens: number;
  contextLimit: number;
  messageCount: number;
  breakdown?: { conversation: number; system: number; toolDefs: number };
  model?: string;
} | null = null;
const mockCompactSession = vi.fn().mockResolvedValue(true);
let mockActiveSessionId: string | null = "session-1";

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      contextUsage: mockContextUsage,
      compactSession: mockCompactSession,
      activeSessionId: mockActiveSessionId,
    }),
}));

// DS components are used as-is via importOriginal (Button forwards ref for popover portal)


import { ContextIndicator } from "../ContextIndicator";

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  mockContextUsage = null;
  mockActiveSessionId = "session-1";
});

// ─── Renderização básica ────────────────────────────────────────────

describe("ContextIndicator — renderização básica", () => {
  it("deve retornar null quando contextUsage é null", () => {
    mockContextUsage = null;
    const { container } = render(<ContextIndicator />);
    expect(container.innerHTML).toBe("");
  });

  it("deve exibir percentual de uso", () => {
    mockContextUsage = { usage: 0.42, estimatedTokens: 4200, contextLimit: 10000, messageCount: 15 };
    render(<ContextIndicator />);
    expect(screen.getByText("42% de contexto")).toBeInTheDocument();
  });

  it("deve exibir ícone Database", () => {
    mockContextUsage = { usage: 0.3, estimatedTokens: 3000, contextLimit: 10000, messageCount: 10 };
    render(<ContextIndicator />);
    expect(screen.getByTestId("icon-database")).toBeInTheDocument();
  });
});

// ─── Cores por threshold ────────────────────────────────────────────

describe("ContextIndicator — cores por threshold", () => {
  it("deve usar bg-success para uso < 50%", () => {
    mockContextUsage = { usage: 0.3, estimatedTokens: 3000, contextLimit: 10000, messageCount: 5 };
    const { container } = render(<ContextIndicator />);
    const bars = container.querySelectorAll("[class*='bg-success']");
    expect(bars.length).toBeGreaterThan(0);
  });

  it("deve usar bg-warning para uso entre 50% e 74%", () => {
    mockContextUsage = { usage: 0.6, estimatedTokens: 6000, contextLimit: 10000, messageCount: 20 };
    const { container } = render(<ContextIndicator />);
    const bars = container.querySelectorAll("[class*='bg-warning']");
    expect(bars.length).toBeGreaterThan(0);
  });

  it("deve usar bg-warning para uso entre 75% e 89%", () => {
    mockContextUsage = { usage: 0.8, estimatedTokens: 8000, contextLimit: 10000, messageCount: 25 };
    const { container } = render(<ContextIndicator />);
    const bars = container.querySelectorAll("[class*='bg-warning']");
    expect(bars.length).toBeGreaterThan(0);
  });

  it("deve usar bg-destructive para uso >= 90%", () => {
    mockContextUsage = { usage: 0.95, estimatedTokens: 9500, contextLimit: 10000, messageCount: 30 };
    const { container } = render(<ContextIndicator />);
    const bars = container.querySelectorAll("[class*='bg-destructive']");
    expect(bars.length).toBeGreaterThan(0);
  });

  it("deve aplicar text-warning no percentual quando >= 75%", () => {
    mockContextUsage = { usage: 0.78, estimatedTokens: 7800, contextLimit: 10000, messageCount: 22 };
    const { container } = render(<ContextIndicator />);
    const pctSpan = screen.getByText("78% de contexto");
    expect(pctSpan.className).toContain("text-warning");
  });

  it("deve aplicar text-destructive no percentual quando >= 90%", () => {
    mockContextUsage = { usage: 0.92, estimatedTokens: 9200, contextLimit: 10000, messageCount: 28 };
    const { container } = render(<ContextIndicator />);
    const pctSpan = screen.getByText("92% de contexto");
    expect(pctSpan.className).toContain("text-destructive");
  });

  it("NÃO deve aplicar text-warning/text-destructive quando < 75%", () => {
    mockContextUsage = { usage: 0.4, estimatedTokens: 4000, contextLimit: 10000, messageCount: 12 };
    render(<ContextIndicator />);
    const pctSpan = screen.getByText("40% de contexto");
    expect(pctSpan.className).not.toContain("text-warning");
    expect(pctSpan.className).not.toContain("text-destructive");
  });
});

// ─── Tooltip ────────────────────────────────────────────────────────

describe("ContextIndicator — tooltip", () => {
  it("deve ter title com detalhes de tokens", () => {
    mockContextUsage = { usage: 0.55, estimatedTokens: 5500, contextLimit: 10000, messageCount: 18 };
    render(<ContextIndicator />);
    const trigger = screen.getByTitle(/Contexto: 55% usado/);
    expect(trigger).toBeInTheDocument();
    expect(trigger.getAttribute("title")).toContain("5,5 mil");
    expect(trigger.getAttribute("title")).toContain("10 mil");
  });

  it("deve formatar tokens < 1000 sem 'k'", () => {
    mockContextUsage = { usage: 0.05, estimatedTokens: 500, contextLimit: 10000, messageCount: 3 };
    render(<ContextIndicator />);
    const trigger = screen.getByTitle(/500 \//);
    expect(trigger).toBeInTheDocument();
  });
});

// ─── Popover ────────────────────────────────────────────────────────

describe("ContextIndicator — popover", () => {
  it("deve abrir popover ao clicar no trigger", () => {
    mockContextUsage = { usage: 0.6, estimatedTokens: 6000, contextLimit: 10000, messageCount: 20 };
    render(<ContextIndicator />);

    // Antes de clicar: sem popover
    expect(screen.queryByText("Uso de Contexto")).not.toBeInTheDocument();

    // Clicar no trigger
    fireEvent.click(screen.getByTitle(/Contexto:/));

    // Popover deve aparecer
    expect(screen.getByText("Uso de Contexto")).toBeInTheDocument();
  });

  it("deve mostrar tokens estimados no popover", () => {
    mockContextUsage = { usage: 0.6, estimatedTokens: 6000, contextLimit: 10000, messageCount: 20 };
    render(<ContextIndicator />);
    fireEvent.click(screen.getByTitle(/Contexto:/));

    expect(screen.getByText("Tokens estimados")).toBeInTheDocument();
    expect(screen.getByText("6 mil")).toBeInTheDocument();
  });

  it("deve mostrar limite do modelo no popover", () => {
    mockContextUsage = { usage: 0.6, estimatedTokens: 6000, contextLimit: 10000, messageCount: 20 };
    render(<ContextIndicator />);
    fireEvent.click(screen.getByTitle(/Contexto:/));

    expect(screen.getByText("Limite do modelo")).toBeInTheDocument();
    expect(screen.getByText("10 mil")).toBeInTheDocument();
  });

  it("deve mostrar contagem de mensagens no popover", () => {
    mockContextUsage = { usage: 0.6, estimatedTokens: 6000, contextLimit: 10000, messageCount: 20 };
    render(<ContextIndicator />);
    fireEvent.click(screen.getByTitle(/Contexto:/));

    expect(screen.getByText("Mensagens")).toBeInTheDocument();
    expect(screen.getByText("20")).toBeInTheDocument();
  });

  it("deve mostrar aviso de contexto grande quando >= 75%", () => {
    mockContextUsage = { usage: 0.8, estimatedTokens: 8000, contextLimit: 10000, messageCount: 25 };
    render(<ContextIndicator />);
    fireEvent.click(screen.getByTitle(/Contexto:/));

    expect(screen.getByText("Contexto ficando grande. Considere compactar.")).toBeInTheDocument();
  });

  it("deve mostrar aviso crítico quando >= 90%", () => {
    mockContextUsage = { usage: 0.95, estimatedTokens: 9500, contextLimit: 10000, messageCount: 30 };
    render(<ContextIndicator />);
    fireEvent.click(screen.getByTitle(/Contexto:/));

    expect(screen.getByText("Contexto quase cheio. Compacte para evitar erros de truncação.")).toBeInTheDocument();
  });

  it("NÃO deve mostrar aviso quando < 75%", () => {
    mockContextUsage = { usage: 0.5, estimatedTokens: 5000, contextLimit: 10000, messageCount: 15 };
    render(<ContextIndicator />);
    fireEvent.click(screen.getByTitle(/Contexto:/));

    expect(screen.queryByText(/Contexto ficando grande/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Contexto quase cheio/)).not.toBeInTheDocument();
  });

  it("deve mostrar botão de compactar sessão", () => {
    mockContextUsage = { usage: 0.6, estimatedTokens: 6000, contextLimit: 10000, messageCount: 20 };
    render(<ContextIndicator />);
    fireEvent.click(screen.getByTitle(/Contexto:/));

    expect(screen.getByText("Compactar sessão")).toBeInTheDocument();
    expect(screen.getByTestId("icon-minimize2")).toBeInTheDocument();
  });

  it("deve fechar popover ao clicar novamente no trigger", () => {
    mockContextUsage = { usage: 0.6, estimatedTokens: 6000, contextLimit: 10000, messageCount: 20 };
    render(<ContextIndicator />);

    const trigger = screen.getByTitle(/Contexto:/);
    fireEvent.click(trigger);
    expect(screen.getByText("Uso de Contexto")).toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.queryByText("Uso de Contexto")).not.toBeInTheDocument();
  });
});

// ─── Arredondamento ─────────────────────────────────────────────────

describe("ContextIndicator — arredondamento", () => {
  it("deve arredondar percentual para inteiro", () => {
    mockContextUsage = { usage: 0.333, estimatedTokens: 3333, contextLimit: 10000, messageCount: 10 };
    render(<ContextIndicator />);
    expect(screen.getByText("33% de contexto")).toBeInTheDocument();
  });

  it("deve limitar barra visual a 100%", () => {
    mockContextUsage = { usage: 1.15, estimatedTokens: 11500, contextLimit: 10000, messageCount: 40 };
    const { container } = render(<ContextIndicator />);
    // A mini bar dentro do trigger deve ter width 100% (Math.min(pct, 100))
    const bars = container.querySelectorAll("[style*='width']");
    for (const bar of bars) {
      const width = (bar as HTMLElement).style.width;
      expect(width).toBe("100%");
    }
  });
});

// ─── Breakdown de tokens (SDK) ──────────────────────────────────────

describe("ContextIndicator — breakdown de tokens do SDK", () => {
  it("deve mostrar breakdown ao invés de 'Tokens estimados' quando disponível", () => {
    mockContextUsage = {
      usage: 0.5,
      estimatedTokens: 10000,
      contextLimit: 20000,
      messageCount: 15,
      breakdown: { conversation: 6000, system: 2000, toolDefs: 2000 },
    };
    render(<ContextIndicator />);
    fireEvent.click(screen.getByTitle(/Contexto:/));

    expect(screen.getByText("Conversa")).toBeInTheDocument();
    expect(screen.getByText("System prompt")).toBeInTheDocument();
    expect(screen.getByText(/Defini.+es de tools/)).toBeInTheDocument();
    expect(screen.getByText("Total")).toBeInTheDocument();
    // Não deve exibir "Tokens estimados" quando breakdown está disponível
    expect(screen.queryByText("Tokens estimados")).not.toBeInTheDocument();
  });

  it("deve mostrar 'Tokens estimados' quando breakdown não está disponível", () => {
    mockContextUsage = {
      usage: 0.5,
      estimatedTokens: 10000,
      contextLimit: 20000,
      messageCount: 15,
    };
    render(<ContextIndicator />);
    fireEvent.click(screen.getByTitle(/Contexto:/));

    expect(screen.getByText("Tokens estimados")).toBeInTheDocument();
    expect(screen.queryByText("Conversa")).not.toBeInTheDocument();
  });
});

// ─── Model display (SDK) ────────────────────────────────────────────

describe("ContextIndicator — modelo do SDK", () => {
  it("deve mostrar nome do modelo no popover quando disponível", () => {
    mockContextUsage = {
      usage: 0.5,
      estimatedTokens: 10000,
      contextLimit: 20000,
      messageCount: 15,
      model: "claude-sonnet-4-20250514",
    };
    render(<ContextIndicator />);
    fireEvent.click(screen.getByTitle(/Contexto:/));

    expect(screen.getByText("Modelo")).toBeInTheDocument();
    expect(screen.getByText("claude-sonnet-4-20250514")).toBeInTheDocument();
  });

  it("não deve mostrar linha de modelo quando model é undefined", () => {
    mockContextUsage = {
      usage: 0.5,
      estimatedTokens: 10000,
      contextLimit: 20000,
      messageCount: 15,
    };
    render(<ContextIndicator />);
    fireEvent.click(screen.getByTitle(/Contexto:/));

    expect(screen.queryByText("Modelo")).not.toBeInTheDocument();
  });
});
