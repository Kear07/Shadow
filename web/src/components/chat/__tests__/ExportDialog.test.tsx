/**
 * Testes do ExportDialog.
 *
 * Cenários cobertos:
 * - Não renderiza quando open=false
 * - Renderiza título e contagem de mensagens visíveis
 * - 4 formatos disponíveis (Markdown, JSON, Texto, HTML) com extensões
 * - Selecionar formato altera seleção visual
 * - Checkboxes de opções (Timestamps, Ferramentas, Raciocínio) com toggle
 * - Botão exportar desabilitado quando sem mensagens visíveis
 * - Mensagens system filtradas do visível
 * - Exportar gera download com Blob, createObjectURL, revokeObjectURL
 * - Estado "Exportado!" com Check icon (temporário 2s)
 * - JSON format inclui/exclui campos baseado em opções
 * - Markdown format com headers, timestamps e tool steps
 * - Formato txt com separador
 * - Formato html com escape de HTML
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));

// ── Mock data ──
const baseMsgs = [
  {
    role: "user" as const,
    content: "Olá mundo",
    timestamp: "2026-01-15T10:00:00Z",
    toolSteps: undefined as any,
    thinkingContent: undefined as string | undefined,
  },
  {
    role: "assistant" as const,
    content: "Oi, tudo bem?",
    timestamp: "2026-01-15T10:00:05Z",
    toolSteps: [
      { toolName: "bash", status: "done", result: "output do comando executado com sucesso" },
    ],
    thinkingContent: "Preciso responder educadamente",
  },
  {
    role: "system" as const,
    content: "mensagem de sistema",
    timestamp: "2026-01-15T09:59:00Z",
    toolSteps: undefined as any,
    thinkingContent: undefined as string | undefined,
  },
];

const mockMessages = vi.fn(() => [...baseMsgs]);

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: any) => any) => selector({
    messages: mockMessages(),
    activeSessionId: null,
    workingDirectory: null,
  }),
}));

vi.mock("@/store/providerStore", () => ({
  ensureBridgeAI: () => ({ getSessionMessages: vi.fn().mockResolvedValue([]) }),
}));

// ── Mock design-system ──
vi.mock("@/design-system", () => ({
  Button: React.forwardRef<HTMLButtonElement, Record<string, any>>(
    ({ children, ref: _ref, ...props }, fwdRef) => (
      <button ref={fwdRef} {...props}>{children}</button>
    ),
  ),
  Dialog: ({ children, open, onClose, title }: any) => {
    if (!open) return null;
    return (
      <div data-testid="dialog" role="dialog">
        <h2>{title}</h2>
        <button data-testid="dialog-close" onClick={onClose}>X</button>
        {children}
      </div>
    );
  },
  SectionHeader: ({ children }: any) => <p>{children}</p>,
  Spinner: () => <span data-testid="spinner" />,
}));

import { ExportDialog } from "../ExportDialog";

beforeEach(() => {
  mockMessages.mockReturnValue([...baseMsgs]);

  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-url");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

  // Intercepta HTMLAnchorElement.click pra evitar navegação real
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Helper async pra ler conteúdo do blob */
async function readBlobContent(): Promise<string> {
  const calls = vi.mocked(URL.createObjectURL).mock.calls;
  expect(calls.length).toBeGreaterThan(0);
  const blob = calls[0][0] as Blob;
  return blob.text();
}

describe("ExportDialog", () => {
  describe("renderização básica", () => {
    it("não renderiza quando open=false", () => {
      render(<ExportDialog open={false} onClose={vi.fn()} />);
      expect(screen.queryByTestId("dialog")).toBeNull();
    });

    it("renderiza título 'Exportar Conversa' quando open=true", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      expect(screen.getByText("Exportar Conversa")).toBeInTheDocument();
    });

    it("exibe contagem de mensagens visíveis excluindo system", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      expect(screen.getByText("2 mensagens serão exportadas")).toBeInTheDocument();
    });
  });

  describe("seleção de formato", () => {
    it("renderiza os 4 formatos disponíveis com extensões", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);

      for (const [label, ext] of [["Markdown", ".md"], ["JSON", ".json"], ["Texto", ".txt"], ["HTML", ".html"]]) {
        expect(screen.getByText(label)).toBeInTheDocument();
        expect(screen.getByText(ext)).toBeInTheDocument();
      }
    });

    it("Markdown selecionado por default (tem classe bg-primary/10)", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      const mdBtn = screen.getByText("Markdown").closest("button");
      expect(mdBtn?.className).toContain("bg-primary/10");
    });

    it("clicar em JSON muda seleção", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("JSON"));

      const jsonBtn = screen.getByText("JSON").closest("button");
      const mdBtn = screen.getByText("Markdown").closest("button");
      expect(jsonBtn?.className).toContain("bg-primary/10");
      expect(mdBtn?.className).not.toContain("bg-primary/10");
    });

    it("clicar em Texto muda seleção", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("Texto"));

      const txtBtn = screen.getByText("Texto").closest("button");
      expect(txtBtn?.className).toContain("bg-primary/10");
    });

    it("clicar em HTML muda seleção", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("HTML"));

      const htmlBtn = screen.getByText("HTML").closest("button");
      expect(htmlBtn?.className).toContain("bg-primary/10");
    });
  });

  describe("opções (checkboxes)", () => {
    it("renderiza as 3 opções de inclusão", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      expect(screen.getByText("Timestamps")).toBeInTheDocument();
      expect(screen.getByText("Ferramentas executadas")).toBeInTheDocument();
      expect(screen.getByText("Raciocínio do modelo")).toBeInTheDocument();
    });

    it("toggle Timestamps desativa (era true por default)", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      const tsBtn = screen.getByText("Timestamps").closest("button")!;

      // Default: includeTimestamps=true, checkbox visível
      const checkBefore = tsBtn.querySelector(".bg-primary");
      expect(checkBefore).toBeInTheDocument();

      // Click pra desativar
      fireEvent.click(tsBtn);
      const checkAfter = tsBtn.querySelector(".bg-primary");
      expect(checkAfter).toBeNull();
    });

    it("toggle Ferramentas executadas ativa (era false por default)", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      const toolsBtn = screen.getByText("Ferramentas executadas").closest("button")!;

      // Default: off
      expect(toolsBtn.querySelector(".bg-primary")).toBeNull();

      // Click pra ativar
      fireEvent.click(toolsBtn);
      expect(toolsBtn.querySelector(".bg-primary")).toBeInTheDocument();
    });

    it("toggle Raciocínio do modelo ativa e desativa", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      const thinkBtn = screen.getByText("Raciocínio do modelo").closest("button")!;

      expect(thinkBtn.querySelector(".bg-primary")).toBeNull();

      fireEvent.click(thinkBtn);
      expect(thinkBtn.querySelector(".bg-primary")).toBeInTheDocument();

      fireEvent.click(thinkBtn);
      expect(thinkBtn.querySelector(".bg-primary")).toBeNull();
    });
  });

  describe("botão exportar", () => {
    it("botão 'Exportar' presente e habilitado com mensagens", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      const btn = screen.getByText("Exportar").closest("button")!;
      expect(btn).not.toBeDisabled();
    });

    it("botão exportar desabilitado quando só há mensagens system", () => {
      mockMessages.mockReturnValue([
        { role: "system", content: "sys", timestamp: "2026-01-01T09:59:00Z" } as any,
      ]);
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      expect(screen.getByText("0 mensagens serão exportadas")).toBeInTheDocument();
      const btn = screen.getByText("Exportar").closest("button")!;
      expect(btn).toBeDisabled();
    });
  });

  describe("exportação - download", () => {
    it("clicar em Exportar cria Blob e chama createObjectURL/revokeObjectURL", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("Exportar"));

      expect(URL.createObjectURL).toHaveBeenCalledOnce();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test-url");
    });

    it("download usa extensão .md para Markdown", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      const appendSpy = vi.spyOn(document.body, "appendChild");
      fireEvent.click(screen.getByText("Exportar"));

      const anchor = appendSpy.mock.calls.find(
        ([node]) => node instanceof HTMLAnchorElement
      )?.[0] as HTMLAnchorElement;
      expect(anchor?.download).toBe("shadow-chat.md");
    });

    it("download usa extensão .json para JSON", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("JSON"));
      const appendSpy = vi.spyOn(document.body, "appendChild");
      fireEvent.click(screen.getByText("Exportar"));

      const anchor = appendSpy.mock.calls.find(
        ([node]) => node instanceof HTMLAnchorElement
      )?.[0] as HTMLAnchorElement;
      expect(anchor?.download).toBe("shadow-chat.json");
    });

    it("download usa extensão .txt para Texto", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("Texto"));
      const appendSpy = vi.spyOn(document.body, "appendChild");
      fireEvent.click(screen.getByText("Exportar"));

      const anchor = appendSpy.mock.calls.find(
        ([node]) => node instanceof HTMLAnchorElement
      )?.[0] as HTMLAnchorElement;
      expect(anchor?.download).toBe("shadow-chat.txt");
    });

    it("download usa extensão .html para HTML", () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("HTML"));
      const appendSpy = vi.spyOn(document.body, "appendChild");
      fireEvent.click(screen.getByText("Exportar"));

      const anchor = appendSpy.mock.calls.find(
        ([node]) => node instanceof HTMLAnchorElement
      )?.[0] as HTMLAnchorElement;
      expect(anchor?.download).toBe("shadow-chat.html");
    });
  });

  describe("estado 'Exportado!'", () => {
    it("exibe 'Exportado!' após clicar em Exportar", () => {
      vi.useFakeTimers();
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("Exportar"));

      expect(screen.getByText("Exportado!")).toBeInTheDocument();
      vi.useRealTimers();
    });

    it("volta a 'Exportar' após 2 segundos", () => {
      vi.useFakeTimers();
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("Exportar"));

      expect(screen.getByText("Exportado!")).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(2100);
      });

      expect(screen.queryByText("Exportado!")).toBeNull();
      expect(screen.getByText("Exportar")).toBeInTheDocument();

      vi.useRealTimers();
    });

    it("exibe ícone Check no botão durante estado exportado", () => {
      vi.useFakeTimers();
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("Exportar"));

      // O botão de export contém "Exportado!" e um icon-check
      const exportBtn = screen.getByText("Exportado!").closest("button")!;
      expect(exportBtn.querySelector('[data-testid="icon-check"]')).toBeInTheDocument();

      vi.useRealTimers();
    });
  });

  describe("filtro de mensagens system", () => {
    it("apenas mensagens com role != system são contadas", () => {
      mockMessages.mockReturnValue([
        { role: "system", content: "s1", timestamp: "2026-01-01T09:00:00Z" } as any,
        { role: "system", content: "s2", timestamp: "2026-01-01T09:01:00Z" } as any,
        { role: "user", content: "u1", timestamp: "2026-01-01T10:00:00Z" } as any,
      ]);
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      expect(screen.getByText("1 mensagens serão exportadas")).toBeInTheDocument();
    });

    it("0 mensagens quando todas são system", () => {
      mockMessages.mockReturnValue([
        { role: "system", content: "s1", timestamp: "2026-01-01T09:00:00Z" } as any,
      ]);
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      expect(screen.getByText("0 mensagens serão exportadas")).toBeInTheDocument();
    });
  });

  describe("conteúdo gerado — JSON", () => {
    it("JSON com timestamps inclui campo timestamp", async () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("JSON"));
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();
      const parsed = JSON.parse(content);

      expect(parsed).toHaveLength(2); // sem system
      expect(parsed[0].timestamp).toBe("2026-01-15T10:00:00Z");
      expect(parsed[0].role).toBe("user");
      expect(parsed[0].content).toBe("Olá mundo");
    });

    it("JSON sem timestamps não inclui campo timestamp", async () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("JSON"));
      // Desativar timestamps
      fireEvent.click(screen.getByText("Timestamps"));
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();
      const parsed = JSON.parse(content);

      expect(parsed[0]).not.toHaveProperty("timestamp");
    });

    it("JSON com toolSteps inclui campo toolSteps", async () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("JSON"));
      // Ativar ferramentas
      fireEvent.click(screen.getByText("Ferramentas executadas"));
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();
      const parsed = JSON.parse(content);

      // assistant (index 1) tem toolSteps
      expect(parsed[1].toolSteps).toBeDefined();
      expect(parsed[1].toolSteps[0].toolName).toBe("bash");
    });

    it("JSON sem toolSteps não inclui campo toolSteps", async () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("JSON"));
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();
      const parsed = JSON.parse(content);

      expect(parsed[1]).not.toHaveProperty("toolSteps");
    });

    it("JSON com thinking inclui campo thinking", async () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("JSON"));
      fireEvent.click(screen.getByText("Raciocínio do modelo"));
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();
      const parsed = JSON.parse(content);

      expect(parsed[1].thinking).toBe("Preciso responder educadamente");
    });
  });

  describe("conteúdo gerado — Markdown", () => {
    it("Markdown inclui headers com roles em português", async () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();

      expect(content).toContain("### Usuário");
      expect(content).toContain("### Shadow");
      expect(content).toContain("Olá mundo");
      expect(content).toContain("Oi, tudo bem?");
    });

    it("Markdown com timestamps inclui data formatada", async () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();
      // Timestamps formatados em pt-BR
      expect(content).toMatch(/### Usuário _\(.*\)_/);
    });

    it("Markdown sem timestamps não inclui data", async () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("Timestamps"));
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();

      expect(content).toContain("### Usuário\n");
      expect(content).not.toContain("_(");
    });

    it("Markdown com tool steps inclui seção Ferramentas", async () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("Ferramentas executadas"));
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();

      expect(content).toContain("**Ferramentas:**");
      expect(content).toContain("**bash**: done");
    });

    it("Markdown com thinking inclui bloco details", async () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("Raciocínio do modelo"));
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();

      expect(content).toContain("<details>");
      expect(content).toContain("<summary>Raciocínio</summary>");
      expect(content).toContain("Preciso responder educadamente");
    });

    it("Markdown usa separador --- entre mensagens", async () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();
      expect(content).toContain("---");
    });
  });

  describe("conteúdo gerado — Texto", () => {
    it("Texto usa separador de iguais entre mensagens", async () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("Texto"));
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();

      expect(content).toContain("Usuário");
      expect(content).toContain("Shadow");
      expect(content).toContain("=".repeat(50));
    });

    it("Texto com timestamps inclui data entre colchetes", async () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("Texto"));
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();
      expect(content).toMatch(/Usuário \[.*\]:/);
    });
  });

  describe("conteúdo gerado — HTML", () => {
    it("HTML inclui doctype, charset e título", async () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("HTML"));
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();

      expect(content).toContain("<!DOCTYPE html>");
      expect(content).toContain('lang="pt-BR"');
      expect(content).toContain("Conversa Shadow");
      expect(content).toContain('<meta charset="UTF-8">');
    });

    it("HTML escapa caracteres < e >", async () => {
      mockMessages.mockReturnValue([
        { role: "user", content: "<script>alert('xss')</script>", timestamp: "2026-01-15T10:00:00Z" } as any,
      ]);

      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("HTML"));
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();
      expect(content).toContain("&lt;script&gt;");
      expect(content).not.toContain("<script>");
    });

    it("HTML diferencia cor de fundo por role", async () => {
      render(<ExportDialog open={true} onClose={vi.fn()} />);
      fireEvent.click(screen.getByText("HTML"));
      fireEvent.click(screen.getByText("Exportar"));

      const content = await readBlobContent();
      expect(content).toContain("#1e40af20"); // user bg
      expect(content).toContain("#09090b"); // assistant bg
    });
  });
});
