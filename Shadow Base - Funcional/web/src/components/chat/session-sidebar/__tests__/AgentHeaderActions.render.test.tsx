/**
 * @vitest-environment happy-dom
 *
 * Testes de render para AgentHeaderActions — cobre os caminhos JSX e lógica
 * de interação que não podem ser testados com testes de função pura:
 *   - Renderização dos botões "+" e "⋮"
 *   - Abertura/fechamento do menu dropdown
 *   - Click outside fecha o menu
 *   - Fluxo de importação de agente (MD, JSON, erro)
 *   - Chamada de openSettings
 *   - Estado de loading durante importação
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import React from "react";

// ── Lucide-react stub — renderiza <svg data-testid="icon-{Name}"> ────────────
// ── Store mocks ──────────────────────────────────────────────────────────────

vi.mock("@/store/chatStore", () => {
  const fn = vi.fn();
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) =>
      sel({ setCreatingAgent: fn }),
    {
      getState: () => ({ setCreatingAgent: fn }),
      setState: vi.fn(),
      subscribe: vi.fn(),
      _mock: fn,
    },
  );
  return { useChatStore: store };
});

vi.mock("@/store/agentStore", () => {
  const fn = vi.fn().mockResolvedValue(undefined);
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) =>
      sel({ createAgent: fn }),
    {
      getState: () => ({ createAgent: fn }),
      setState: vi.fn(),
      subscribe: vi.fn(),
      _mock: fn,
    },
  );
  return { useAgentStore: store };
});

vi.mock("@/store/toastStore", () => {
  const fn = vi.fn();
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) =>
      sel({ addToast: fn }),
    {
      getState: () => ({ addToast: fn }),
      setState: vi.fn(),
      subscribe: vi.fn(),
      _mock: fn,
    },
  );
  return { useToastStore: store };
});

vi.mock("@/lib/settings-events", () => ({
  openSettings: vi.fn(),
}));

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("../import-agent-utils", () => ({
  isMarkdownImport: vi.fn(),
  parseMarkdownAgent: vi.fn(),
  parseJsonAgent: vi.fn(),
  classifyImportError: vi.fn(),
}));

// ── Importa componente e módulos mockados DEPOIS dos vi.mock ─────────────────
import { AgentHeaderActions } from "../AgentHeaderActions";
import { useChatStore } from "@/store/chatStore";
import { useAgentStore } from "@/store/agentStore";
import { useToastStore } from "@/store/toastStore";
import { openSettings } from "@/lib/settings-events";
import {
  isMarkdownImport,
  parseMarkdownAgent,
  parseJsonAgent,
  classifyImportError,
} from "../import-agent-utils";

// ── Refs tipadas pros mocks (extraídas do _mock dos stores) ──────────────────
const mockSetCreatingAgent = (useChatStore as unknown as { _mock: ReturnType<typeof vi.fn> })._mock;
const mockCreateAgent = (useAgentStore as unknown as { _mock: ReturnType<typeof vi.fn> })._mock;
const mockAddToast = (useToastStore as unknown as { _mock: ReturnType<typeof vi.fn> })._mock;
const mockOpenSettings = vi.mocked(openSettings);
const mockIsMarkdownImport = vi.mocked(isMarkdownImport);
const mockParseMarkdownAgent = vi.mocked(parseMarkdownAgent);
const mockParseJsonAgent = vi.mocked(parseJsonAgent);
const mockClassifyImportError = vi.mocked(classifyImportError);

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Cria um File fake com conteúdo */
function createFakeFile(name: string, content: string): File {
  return new File([content], name, { type: "text/plain" });
}

/** Abre o menu dropdown clicando no botão "⋮" */
function openMenu() {
  fireEvent.click(screen.getByTitle("Mais opções"));
}

// ══════════════════════════════════════════════════════════════════════════════

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
  mockIsMarkdownImport.mockReturnValue(false);
  mockParseJsonAgent.mockReturnValue({ ok: true, request: { name: "Test" } } as ReturnType<typeof parseJsonAgent>);
  mockClassifyImportError.mockReturnValue("Falha ao importar agente");
  mockCreateAgent.mockResolvedValue(undefined);
});

// ── Renderização básica ──────────────────────────────────────────────────────

describe("AgentHeaderActions — renderização básica", () => {
  it("renderiza o botão 'Criar Agente'", () => {
    render(<AgentHeaderActions />);
    const btn = screen.getByTestId("new-agent-btn");
    expect(btn).toBeInTheDocument();
    expect(btn.tagName).toBe("BUTTON");
  });

  it("renderiza o botão '⋮' com title 'Mais opções'", () => {
    render(<AgentHeaderActions />);
    const btn = screen.getByTitle("Mais opções");
    expect(btn).toBeInTheDocument();
    expect(btn.tagName).toBe("BUTTON");
  });

  it("renderiza os ícones Plus e MoreVertical", () => {
    render(<AgentHeaderActions />);
    expect(screen.getByTestId("icon-plus")).toBeInTheDocument();
    expect(screen.getByTestId("icon-more-vertical")).toBeInTheDocument();
  });

  it("renderiza o input de arquivo oculto com accept='.md,.json'", () => {
    const { container } = render(<AgentHeaderActions />);
    const input = container.querySelector("input[type='file']") as HTMLInputElement;
    expect(input).toBeInTheDocument();
    expect(input.accept).toBe(".md,.json");
    expect(input.className).toContain("hidden");
  });

  it("menu dropdown NÃO aparece por padrão", () => {
    render(<AgentHeaderActions />);
    expect(screen.queryByText("Importar agente")).not.toBeInTheDocument();
    expect(screen.queryByText("Configurações")).not.toBeInTheDocument();
  });
});

// ── Botão "+" — novo agente ──────────────────────────────────────────────────

describe("AgentHeaderActions — botão novo agente", () => {
  it("clicar no '+' chama setCreatingAgent(true)", () => {
    render(<AgentHeaderActions />);
    fireEvent.click(screen.getByTestId("new-agent-btn"));
    expect(mockSetCreatingAgent).toHaveBeenCalledWith(true);
  });
});

// ── Menu dropdown ────────────────────────────────────────────────────────────

describe("AgentHeaderActions — menu dropdown", () => {
  it("clicar no '⋮' abre o menu com as opções", () => {
    render(<AgentHeaderActions />);
    openMenu();
    expect(screen.getByText("Importar agente")).toBeInTheDocument();
    expect(screen.getByText("Configurações")).toBeInTheDocument();
  });

  it("menu exibe ícones Upload e Settings", () => {
    render(<AgentHeaderActions />);
    openMenu();
    expect(screen.getByTestId("icon-upload")).toBeInTheDocument();
    expect(screen.getByTestId("icon-settings")).toBeInTheDocument();
  });

  it("clicar no '⋮' novamente fecha o menu (toggle)", () => {
    render(<AgentHeaderActions />);
    openMenu();
    expect(screen.getByText("Importar agente")).toBeInTheDocument();

    // Clica de novo pra fechar
    fireEvent.click(screen.getByTitle("Mais opções"));
    expect(screen.queryByText("Importar agente")).not.toBeInTheDocument();
  });

  it("clicar em 'Configurações' chama openSettings('agents') e fecha o menu", () => {
    render(<AgentHeaderActions />);
    openMenu();
    fireEvent.click(screen.getByText("Configurações"));

    expect(mockOpenSettings).toHaveBeenCalledWith("agents");
    // Menu deve fechar
    expect(screen.queryByText("Configurações")).not.toBeInTheDocument();
  });

  it("clicar em 'Importar agente' aciona click no input de arquivo e fecha o menu", () => {
    const { container } = render(<AgentHeaderActions />);
    const input = container.querySelector("input[type='file']") as HTMLInputElement;
    const clickSpy = vi.spyOn(input, "click");

    openMenu();
    fireEvent.click(screen.getByText("Importar agente"));

    expect(clickSpy).toHaveBeenCalled();
    // Menu deve fechar
    expect(screen.queryByText("Importar agente")).not.toBeInTheDocument();
  });
});

// ── Click outside fecha o menu ───────────────────────────────────────────────

describe("AgentHeaderActions — click outside", () => {
  it("mousedown fora do menu fecha o dropdown", () => {
    render(<AgentHeaderActions />);
    openMenu();
    expect(screen.getByText("Importar agente")).toBeInTheDocument();

    // Dispara mousedown no document (fora do menu)
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText("Importar agente")).not.toBeInTheDocument();
  });

  it("mousedown DENTRO do menu NÃO fecha o dropdown", () => {
    render(<AgentHeaderActions />);
    openMenu();
    const menuItem = screen.getByText("Configurações");

    // Mousedown dentro do menu — não deve fechar
    fireEvent.mouseDown(menuItem);
    expect(screen.getByText("Importar agente")).toBeInTheDocument();
  });

  it("listener é removido quando o menu fecha", () => {
    const removeSpy = vi.spyOn(document, "removeEventListener");
    render(<AgentHeaderActions />);

    openMenu();
    // Fecha pelo toggle
    fireEvent.click(screen.getByTitle("Mais opções"));

    // O cleanup do useEffect deve remover o listener de mousedown
    expect(removeSpy).toHaveBeenCalledWith("mousedown", expect.any(Function));
    removeSpy.mockRestore();
  });
});

// ── Fluxo de importação — Markdown ───────────────────────────────────────────

describe("AgentHeaderActions — importação Markdown", () => {
  it("importa arquivo .md com sucesso: chama createAgent e toast de sucesso", async () => {
    mockIsMarkdownImport.mockReturnValue(true);
    mockParseMarkdownAgent.mockReturnValue({ name: "MeuAgente", role: "dev", behavior: "" } as ReturnType<typeof parseMarkdownAgent>);

    const { container } = render(<AgentHeaderActions />);
    const input = container.querySelector("input[type='file']") as HTMLInputElement;

    const file = createFakeFile("agent.md", "---\nname: MeuAgente\n---");

    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });

    await waitFor(() => {
      expect(mockIsMarkdownImport).toHaveBeenCalledWith("agent.md", expect.any(String));
      expect(mockParseMarkdownAgent).toHaveBeenCalled();
      expect(mockCreateAgent).toHaveBeenCalledWith({ name: "MeuAgente", role: "dev", behavior: "" });
      expect(mockAddToast).toHaveBeenCalledWith({
        type: "success",
        message: 'Agente "MeuAgente" importado com sucesso',
      });
    });
  });
});

// ── Fluxo de importação — JSON sucesso ───────────────────────────────────────

describe("AgentHeaderActions — importação JSON", () => {
  it("importa arquivo .json com sucesso: chama createAgent e toast de sucesso", async () => {
    mockIsMarkdownImport.mockReturnValue(false);
    mockParseJsonAgent.mockReturnValue({
      ok: true,
      request: { name: "JsonBot", role: "assistant" },
    } as ReturnType<typeof parseJsonAgent>);

    const { container } = render(<AgentHeaderActions />);
    const input = container.querySelector("input[type='file']") as HTMLInputElement;

    const file = createFakeFile("agent.json", '{"_type":"shadow-agent-export"}');

    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });

    await waitFor(() => {
      expect(mockIsMarkdownImport).toHaveBeenCalled();
      expect(mockParseJsonAgent).toHaveBeenCalled();
      expect(mockCreateAgent).toHaveBeenCalledWith({ name: "JsonBot", role: "assistant" });
      expect(mockAddToast).toHaveBeenCalledWith({
        type: "success",
        message: 'Agente "JsonBot" importado com sucesso',
      });
    });
  });
});

// ── Fluxo de importação — JSON com erro de validação ─────────────────────────

describe("AgentHeaderActions — importação JSON com erro", () => {
  it("mostra toast de erro quando parseJsonAgent retorna ok:false", async () => {
    mockIsMarkdownImport.mockReturnValue(false);
    mockParseJsonAgent.mockReturnValue({
      ok: false,
      error: "invalid-json-format",
      message: "Arquivo inválido — não é um export de agente Shadow",
    } as ReturnType<typeof parseJsonAgent>);

    const { container } = render(<AgentHeaderActions />);
    const input = container.querySelector("input[type='file']") as HTMLInputElement;

    const file = createFakeFile("bad.json", "{}");

    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });

    await waitFor(() => {
      expect(mockAddToast).toHaveBeenCalledWith({
        type: "error",
        message: "Arquivo inválido — não é um export de agente Shadow",
      });
      // NÃO deve chamar createAgent
      expect(mockCreateAgent).not.toHaveBeenCalled();
    });
  });
});

// ── Fluxo de importação — exceção ────────────────────────────────────────────

describe("AgentHeaderActions — exceção na importação", () => {
  it("mostra toast com mensagem classificada quando createAgent lança erro", async () => {
    mockIsMarkdownImport.mockReturnValue(true);
    mockParseMarkdownAgent.mockReturnValue({ name: "Agente", role: "dev", behavior: "" } as ReturnType<typeof parseMarkdownAgent>);
    const error = new Error("Network failed");
    mockCreateAgent.mockRejectedValue(error);
    mockClassifyImportError.mockReturnValue("Falha ao importar agente");

    // Silencia o console.error do componente
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { container } = render(<AgentHeaderActions />);
    const input = container.querySelector("input[type='file']") as HTMLInputElement;

    const file = createFakeFile("agent.md", "---\nname: Agente\n---");

    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });

    await waitFor(() => {
      expect(mockClassifyImportError).toHaveBeenCalledWith(error);
      expect(mockAddToast).toHaveBeenCalledWith({
        type: "error",
        message: "Falha ao importar agente",
      });
    });

    consoleSpy.mockRestore();
  });

  it("exceção no parseMarkdownAgent também é tratada", async () => {
    mockIsMarkdownImport.mockReturnValue(true);
    const parseError = new SyntaxError("bad frontmatter");
    mockParseMarkdownAgent.mockImplementation(() => { throw parseError; });
    mockClassifyImportError.mockReturnValue("Arquivo inválido — formato não reconhecido");

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { container } = render(<AgentHeaderActions />);
    const input = container.querySelector("input[type='file']") as HTMLInputElement;

    const file = createFakeFile("agent.md", "conteudo-invalido");

    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });

    await waitFor(() => {
      expect(mockClassifyImportError).toHaveBeenCalledWith(parseError);
      expect(mockAddToast).toHaveBeenCalledWith({
        type: "error",
        message: "Arquivo inválido — formato não reconhecido",
      });
    });

    consoleSpy.mockRestore();
  });
});

// ── Input de arquivo — reset e edge cases ────────────────────────────────────

describe("AgentHeaderActions — input de arquivo", () => {
  it("limpa o value do input após importação com sucesso", async () => {
    mockIsMarkdownImport.mockReturnValue(false);
    mockParseJsonAgent.mockReturnValue({
      ok: true,
      request: { name: "Bot", role: "assistant" },
    } as ReturnType<typeof parseJsonAgent>);

    const { container } = render(<AgentHeaderActions />);
    const input = container.querySelector("input[type='file']") as HTMLInputElement;

    const file = createFakeFile("agent.json", "{}");

    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });

    await waitFor(() => {
      expect(input.value).toBe("");
    });
  });

  it("limpa o value do input mesmo após erro", async () => {
    mockIsMarkdownImport.mockReturnValue(true);
    mockParseMarkdownAgent.mockReturnValue({ name: "X", role: "r", behavior: "" } as ReturnType<typeof parseMarkdownAgent>);
    mockCreateAgent.mockRejectedValue(new Error("fail"));

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { container } = render(<AgentHeaderActions />);
    const input = container.querySelector("input[type='file']") as HTMLInputElement;

    const file = createFakeFile("agent.md", "---\n---");

    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });

    await waitFor(() => {
      expect(input.value).toBe("");
    });

    consoleSpy.mockRestore();
  });

  it("não faz nada quando nenhum arquivo é selecionado", async () => {
    const { container } = render(<AgentHeaderActions />);
    const input = container.querySelector("input[type='file']") as HTMLInputElement;

    // Simula change sem arquivo (cancelamento do file dialog)
    await act(async () => {
      fireEvent.change(input, { target: { files: [] } });
    });

    expect(mockCreateAgent).not.toHaveBeenCalled();
    expect(mockAddToast).not.toHaveBeenCalled();
  });
});

// ── Estado de loading (isImporting) ──────────────────────────────────────────

describe("AgentHeaderActions — estado de loading", () => {
  it("mostra 'Importando...' e botão disabled enquanto importa", async () => {
    // Faz createAgent ficar pendente pra capturar o estado de loading
    let resolveCreate!: () => void;
    const pending = new Promise<void>((res) => { resolveCreate = res; });
    mockCreateAgent.mockReturnValue(pending);
    mockIsMarkdownImport.mockReturnValue(true);
    mockParseMarkdownAgent.mockReturnValue({ name: "Bot", role: "r", behavior: "" } as ReturnType<typeof parseMarkdownAgent>);

    const { container } = render(<AgentHeaderActions />);
    const input = container.querySelector("input[type='file']") as HTMLInputElement;

    const file = createFakeFile("agent.md", "---\n---");

    // Inicia importação (não resolve ainda)
    act(() => {
      fireEvent.change(input, { target: { files: [file] } });
    });

    // Abre o menu durante a importação pra ver o estado
    openMenu();

    await waitFor(() => {
      expect(screen.getByText("Importando...")).toBeInTheDocument();
    });

    // Verifica que o botão de importar está disabled
    const importBtn = screen.getByText("Importando...").closest("button");
    expect(importBtn).toBeDisabled();

    // Verifica ícone Loader2 no lugar do Upload
    expect(screen.getByTestId("icon-loader2")).toBeInTheDocument();

    // Resolve a importação pra limpar o estado
    await act(async () => {
      resolveCreate();
    });
  });
});
