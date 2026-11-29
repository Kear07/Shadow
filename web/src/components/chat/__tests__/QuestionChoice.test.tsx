/**
 * Testes de renderização do QuestionChoice — componente de pergunta interativa.
 *
 * Cenários cobertos:
 *
 * === Modo Respondido (answered=true) ===
 * - Badge compacto com selectedAnswers
 * - Texto da pergunta visível
 * - Ícone Check presente
 * - Ícone ChevronDown presente
 * - Click no header expande dropdown com detalhes completos
 * - Segundo click colapsa dropdown
 * - MarkdownLazyLight renderiza a pergunta no dropdown expandido
 * - Expandido mostra todas selectedAnswers com check
 * - MAX_INLINE_BADGES = 3: exibe "+N mais" para excedentes
 * - Até 3 respostas não exibe "+N mais"
 * - aria-expanded e aria-controls para a11y
 *
 * === Modo Seleção (answered=false, padrão) ===
 * - Renderiza a pergunta com ícone HelpCircle
 * - Renderiza todas as opções como botões
 * - Seleção única: click seleciona e limpa anterior
 * - Seleção múltipla: click faz toggle
 * - Botão Confirmar desabilitado sem seleção
 * - Botão Confirmar habilitado com seleção
 * - handleSubmit chama onSubmit com labels selecionadas
 * - Input customizado aparece quando allowCustom=true
 * - Texto customizado incluído no submit
 * - Enter no input customizado dispara submit
 * - Enter no input sem seleção e sem texto NÃO dispara submit
 * - Botão Pular aparece quando onReject passado
 * - Clicar Pular chama onReject
 * - Click em opção quando answered=true não muda seleção (guard)
 * - Opção sem description não renderiza parágrafo
 * - Opção com description renderiza parágrafo
 * - Confirmar sem seleção não chama onSubmit
 * - Input customizado sozinho (sem opção selecionada) habilita submit
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

// ── Mocks ──────────────────────────────────────────────────────────────────────
vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/components/MarkdownLazy", () => ({
  MarkdownLazyLight: ({ content }: { content: string }) => (
    <div data-testid="markdown-light">{content}</div>
  ),
}));

// ── Import APÓS mocks ─────────────────────────────────────────────────────────
import { QuestionChoice } from "../QuestionChoice";

// ── Helpers ────────────────────────────────────────────────────────────────────
function makeOptions(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    label: `Opção ${i + 1}`,
    description: `Descrição ${i + 1}`,
  }));
}

const baseProps = {
  question: "Qual a sua linguagem favorita?",
  options: makeOptions(3),
  onSubmit: vi.fn(),
};

// ── Setup / Teardown ───────────────────────────────────────────────────────────
beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

// ═══════════════════════════════════════════════════════════════════════════════
// Modo Respondido (answered=true)
// ═══════════════════════════════════════════════════════════════════════════════
describe("QuestionChoice — modo respondido (answered=true)", () => {
  const answeredProps = {
    ...baseProps,
    answered: true,
    selectedAnswers: ["Opção 1", "Opção 2"],
  };

  it("renderiza badge compacto com as respostas selecionadas", () => {
    render(<QuestionChoice {...answeredProps} />);
    expect(screen.getByText("Opção 1")).toBeTruthy();
    expect(screen.getByText("Opção 2")).toBeTruthy();
  });

  it("exibe o texto da pergunta no header", () => {
    render(<QuestionChoice {...answeredProps} />);
    expect(screen.getByText(answeredProps.question)).toBeTruthy();
  });

  it("exibe ícone Check no header", () => {
    render(<QuestionChoice {...answeredProps} />);
    expect(screen.getByTestId("icon-check")).toBeTruthy();
  });

  it("exibe ícone ChevronDown no header", () => {
    render(<QuestionChoice {...answeredProps} />);
    expect(screen.getByTestId("icon-chevron-down")).toBeTruthy();
  });

  it("header possui aria-expanded=false inicialmente", () => {
    render(<QuestionChoice {...answeredProps} />);
    const button = screen.getByRole("button");
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("header possui atributo aria-controls", () => {
    render(<QuestionChoice {...answeredProps} />);
    const button = screen.getByRole("button");
    expect(button.getAttribute("aria-controls")).toBeTruthy();
  });

  it("click no header expande dropdown e muda aria-expanded pra true", () => {
    render(<QuestionChoice {...answeredProps} />);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
  });

  it("dropdown expandido mostra MarkdownLazyLight com a pergunta", () => {
    render(<QuestionChoice {...answeredProps} />);
    fireEvent.click(screen.getByRole("button"));
    const md = screen.getByTestId("markdown-light");
    expect(md.textContent).toBe(answeredProps.question);
  });

  it("dropdown expandido mostra todas as respostas com ícone check", () => {
    render(<QuestionChoice {...answeredProps} />);
    fireEvent.click(screen.getByRole("button"));
    // Após expandir: 1 check no header + 2 checks nas respostas = 3
    const checks = screen.getAllByTestId("icon-check");
    expect(checks.length).toBe(3);
  });

  it("segundo click no header colapsa o dropdown", () => {
    render(<QuestionChoice {...answeredProps} />);
    const button = screen.getByRole("button");
    fireEvent.click(button); // expande
    fireEvent.click(button); // colapsa
    expect(button.getAttribute("aria-expanded")).toBe("false");
    // MarkdownLazyLight não está mais visível
    expect(screen.queryByTestId("markdown-light")).toBeNull();
  });

  it("exibe até MAX_INLINE_BADGES (3) badges sem '+N mais'", () => {
    render(
      <QuestionChoice
        {...baseProps}
        answered
        selectedAnswers={["A", "B", "C"]}
      />,
    );
    expect(screen.queryByText(/mais/)).toBeNull();
  });

  it("exibe '+N mais' quando há mais de 3 respostas", () => {
    render(
      <QuestionChoice
        {...baseProps}
        answered
        selectedAnswers={["A", "B", "C", "D", "E"]}
      />,
    );
    expect(screen.getByText("+2 mais")).toBeTruthy();
    // Apenas 3 badges visíveis inline
    expect(screen.getByText("A")).toBeTruthy();
    expect(screen.getByText("B")).toBeTruthy();
    expect(screen.getByText("C")).toBeTruthy();
    // D e E não estão inline (aparecem só no dropdown)
    // Antes de expandir, D e E não estão renderizados
  });

  it("expandir com 5 respostas mostra todas no dropdown", () => {
    const answers = ["A", "B", "C", "D", "E"];
    render(
      <QuestionChoice
        {...baseProps}
        answered
        selectedAnswers={answers}
      />,
    );
    fireEvent.click(screen.getByRole("button"));
    // No dropdown expandido, todas as respostas são renderizadas novamente
    for (const answer of answers) {
      expect(screen.getAllByText(answer).length).toBeGreaterThanOrEqual(1);
    }
  });

  it("ChevronDown recebe classe rotate-180 quando expandido", () => {
    render(<QuestionChoice {...answeredProps} />);
    const chevron = screen.getByTestId("icon-chevron-down");

    // Colapsado: não tem rotate-180
    expect(chevron.className).not.toContain("rotate-180");

    fireEvent.click(screen.getByRole("button"));
    // Expandido: tem rotate-180
    expect(chevron.className).toContain("rotate-180");
  });

  it("com selectedAnswers vazio, não renderiza badges nem '+N mais'", () => {
    render(
      <QuestionChoice
        {...baseProps}
        answered
        selectedAnswers={[]}
      />,
    );
    expect(screen.queryByText(/mais/)).toBeNull();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Modo Seleção (answered=false)
// ═══════════════════════════════════════════════════════════════════════════════
describe("QuestionChoice — modo seleção (answered=false)", () => {
  it("renderiza a pergunta com ícone HelpCircle", () => {
    render(<QuestionChoice {...baseProps} />);
    expect(screen.getByTestId("icon-help-circle")).toBeTruthy();
    expect(screen.getByTestId("markdown-light").textContent).toBe(
      baseProps.question,
    );
  });

  it("renderiza todas as opções como botões", () => {
    render(<QuestionChoice {...baseProps} />);
    for (const opt of baseProps.options) {
      expect(screen.getByText(opt.label)).toBeTruthy();
    }
  });

  it("renderiza descrição das opções", () => {
    render(<QuestionChoice {...baseProps} />);
    for (const opt of baseProps.options) {
      expect(screen.getByText(opt.description)).toBeTruthy();
    }
  });

  it("opção sem description não renderiza parágrafo extra", () => {
    const opts = [{ label: "Sem desc", description: "" }];
    render(<QuestionChoice {...baseProps} options={opts} />);
    expect(screen.getByText("Sem desc")).toBeTruthy();
    // Não há texto de descrição vazio renderizado como <p>
    const button = screen.getByText("Sem desc").closest("button")!;
    const paragraphs = button.querySelectorAll("p");
    expect(paragraphs.length).toBe(0);
  });

  it("botão Confirmar está desabilitado inicialmente (sem seleção)", () => {
    render(<QuestionChoice {...baseProps} />);
    const confirm = screen.getByText("Confirmar");
    expect(confirm.hasAttribute("disabled")).toBe(true);
  });

  it("seleção única: click seleciona a opção", () => {
    render(<QuestionChoice {...baseProps} />);
    fireEvent.click(screen.getByText("Opção 1"));
    // Confirmar fica habilitado
    expect(screen.getByText("Confirmar").hasAttribute("disabled")).toBe(false);
  });

  it("seleção única: segundo click em outra opção troca a seleção", () => {
    const onSubmit = vi.fn();
    render(<QuestionChoice {...baseProps} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByText("Opção 1"));
    fireEvent.click(screen.getByText("Opção 2"));
    fireEvent.click(screen.getByText("Confirmar"));
    expect(onSubmit).toHaveBeenCalledWith(["Opção 2"]);
  });

  it("seleção múltipla: click faz toggle nas opções", () => {
    const onSubmit = vi.fn();
    render(
      <QuestionChoice {...baseProps} multiple onSubmit={onSubmit} />,
    );
    fireEvent.click(screen.getByText("Opção 1"));
    fireEvent.click(screen.getByText("Opção 3"));
    fireEvent.click(screen.getByText("Confirmar"));
    expect(onSubmit).toHaveBeenCalledWith(["Opção 1", "Opção 3"]);
  });

  it("seleção múltipla: click novamente deseleciona", () => {
    const onSubmit = vi.fn();
    render(
      <QuestionChoice {...baseProps} multiple onSubmit={onSubmit} />,
    );
    fireEvent.click(screen.getByText("Opção 1"));
    fireEvent.click(screen.getByText("Opção 2"));
    // Deseleciona Opção 1
    fireEvent.click(screen.getByText("Opção 1"));
    fireEvent.click(screen.getByText("Confirmar"));
    expect(onSubmit).toHaveBeenCalledWith(["Opção 2"]);
  });

  it("handleSubmit chama onSubmit com as labels selecionadas", () => {
    const onSubmit = vi.fn();
    render(<QuestionChoice {...baseProps} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByText("Opção 2"));
    fireEvent.click(screen.getByText("Confirmar"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith(["Opção 2"]);
  });

  it("clicar Confirmar sem nenhuma seleção NÃO chama onSubmit", () => {
    const onSubmit = vi.fn();
    render(<QuestionChoice {...baseProps} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByText("Confirmar"));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("input customizado aparece quando allowCustom=true", () => {
    render(<QuestionChoice {...baseProps} allowCustom />);
    expect(
      screen.getByPlaceholderText("Ou digite sua resposta..."),
    ).toBeTruthy();
  });

  it("input customizado NÃO aparece quando allowCustom=false", () => {
    render(<QuestionChoice {...baseProps} />);
    expect(
      screen.queryByPlaceholderText("Ou digite sua resposta..."),
    ).toBeNull();
  });

  it("texto customizado é incluído no submit junto com seleção", () => {
    const onSubmit = vi.fn();
    render(
      <QuestionChoice {...baseProps} allowCustom onSubmit={onSubmit} />,
    );
    fireEvent.click(screen.getByText("Opção 1"));
    const input = screen.getByPlaceholderText("Ou digite sua resposta...");
    fireEvent.change(input, { target: { value: "Minha resposta" } });
    fireEvent.click(screen.getByText("Confirmar"));
    expect(onSubmit).toHaveBeenCalledWith(["Opção 1", "Minha resposta"]);
  });

  it("texto customizado sozinho (sem opção) habilita e dispara submit", () => {
    const onSubmit = vi.fn();
    render(
      <QuestionChoice {...baseProps} allowCustom onSubmit={onSubmit} />,
    );
    const input = screen.getByPlaceholderText("Ou digite sua resposta...");
    fireEvent.change(input, { target: { value: "Texto livre" } });
    // Confirm fica habilitado
    expect(screen.getByText("Confirmar").hasAttribute("disabled")).toBe(false);
    fireEvent.click(screen.getByText("Confirmar"));
    expect(onSubmit).toHaveBeenCalledWith(["Texto livre"]);
  });

  it("Enter no input customizado dispara submit quando há seleção", () => {
    const onSubmit = vi.fn();
    render(
      <QuestionChoice {...baseProps} allowCustom onSubmit={onSubmit} />,
    );
    fireEvent.click(screen.getByText("Opção 1"));
    const input = screen.getByPlaceholderText("Ou digite sua resposta...");
    fireEvent.change(input, { target: { value: "Extra" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledWith(["Opção 1", "Extra"]);
  });

  it("Enter no input customizado dispara submit quando só tem texto customizado", () => {
    const onSubmit = vi.fn();
    render(
      <QuestionChoice {...baseProps} allowCustom onSubmit={onSubmit} />,
    );
    const input = screen.getByPlaceholderText("Ou digite sua resposta...");
    fireEvent.change(input, { target: { value: "Só texto" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledWith(["Só texto"]);
  });

  it("Enter no input sem seleção e sem texto NÃO dispara submit", () => {
    const onSubmit = vi.fn();
    render(
      <QuestionChoice {...baseProps} allowCustom onSubmit={onSubmit} />,
    );
    const input = screen.getByPlaceholderText("Ou digite sua resposta...");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("Enter com texto apenas espaços NÃO dispara submit", () => {
    const onSubmit = vi.fn();
    render(
      <QuestionChoice {...baseProps} allowCustom onSubmit={onSubmit} />,
    );
    const input = screen.getByPlaceholderText("Ou digite sua resposta...");
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("tecla diferente de Enter no input NÃO dispara submit", () => {
    const onSubmit = vi.fn();
    render(
      <QuestionChoice {...baseProps} allowCustom onSubmit={onSubmit} />,
    );
    fireEvent.click(screen.getByText("Opção 1"));
    const input = screen.getByPlaceholderText("Ou digite sua resposta...");
    fireEvent.keyDown(input, { key: "a" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("botão Pular aparece quando onReject é fornecido", () => {
    render(<QuestionChoice {...baseProps} onReject={vi.fn()} />);
    expect(screen.getByText("Pular")).toBeTruthy();
  });

  it("botão Pular NÃO aparece quando onReject não é fornecido", () => {
    render(<QuestionChoice {...baseProps} />);
    expect(screen.queryByText("Pular")).toBeNull();
  });

  it("clicar Pular chama onReject", () => {
    const onReject = vi.fn();
    render(<QuestionChoice {...baseProps} onReject={onReject} />);
    fireEvent.click(screen.getByText("Pular"));
    expect(onReject).toHaveBeenCalledTimes(1);
  });

  it("texto customizado com espaços é trimado no submit", () => {
    const onSubmit = vi.fn();
    render(
      <QuestionChoice {...baseProps} allowCustom onSubmit={onSubmit} />,
    );
    fireEvent.click(screen.getByText("Opção 1"));
    const input = screen.getByPlaceholderText("Ou digite sua resposta...");
    fireEvent.change(input, { target: { value: "  resposta com espaço  " } });
    fireEvent.click(screen.getByText("Confirmar"));
    expect(onSubmit).toHaveBeenCalledWith([
      "Opção 1",
      "resposta com espaço",
    ]);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Guard: click em opção enquanto answered=true
// ═══════════════════════════════════════════════════════════════════════════════
describe("QuestionChoice — guard toggleOption quando answered", () => {
  it("toggleOption é noop quando answered=true (não altera estado)", () => {
    // Renderiza em modo seleção, clica, depois re-renderiza answered
    // Melhor abordagem: garantir que o modo answered não mostra botões de opção
    // O modo answered renderiza um branch completamente diferente (badge compacto)
    // Então testamos o guard diretamente: renderiza com answered=false,
    // seleciona algo, e depois re-renderiza com answered=true.
    const onSubmit = vi.fn();
    const { rerender } = render(
      <QuestionChoice {...baseProps} onSubmit={onSubmit} />,
    );
    // Seleciona Opção 1
    fireEvent.click(screen.getByText("Opção 1"));

    // Re-renderiza como answered
    rerender(
      <QuestionChoice
        {...baseProps}
        answered
        selectedAnswers={["Opção 1"]}
        onSubmit={onSubmit}
      />,
    );

    // Agora no modo answered, não existem botões de opção — apenas o header button
    const buttons = screen.getAllByRole("button");
    expect(buttons.length).toBe(1); // Só o header
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Seleção múltipla — branch: toggle remove item existente
// ═══════════════════════════════════════════════════════════════════════════════
describe("QuestionChoice — edge cases de seleção múltipla", () => {
  it("desselecionar todas as opções desabilita botão Confirmar", () => {
    render(<QuestionChoice {...baseProps} multiple />);
    fireEvent.click(screen.getByText("Opção 1"));
    // Habilitado
    expect(screen.getByText("Confirmar").hasAttribute("disabled")).toBe(false);
    // Deseleciona
    fireEvent.click(screen.getByText("Opção 1"));
    // Desabilitado de novo
    expect(screen.getByText("Confirmar").hasAttribute("disabled")).toBe(true);
  });

  it("seleção única: clicar na mesma opção mantém ela selecionada (clear + add)", () => {
    const onSubmit = vi.fn();
    render(<QuestionChoice {...baseProps} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByText("Opção 1"));
    fireEvent.click(screen.getByText("Opção 1")); // clear + add same
    fireEvent.click(screen.getByText("Confirmar"));
    expect(onSubmit).toHaveBeenCalledWith(["Opção 1"]);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Props default
// ═══════════════════════════════════════════════════════════════════════════════
describe("QuestionChoice — valores default de props", () => {
  it("múltiple default é false (seleção única)", () => {
    const onSubmit = vi.fn();
    render(<QuestionChoice {...baseProps} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByText("Opção 1"));
    fireEvent.click(screen.getByText("Opção 2"));
    fireEvent.click(screen.getByText("Confirmar"));
    // Só Opção 2 (seleção única substituiu)
    expect(onSubmit).toHaveBeenCalledWith(["Opção 2"]);
  });

  it("answered default é false (modo seleção)", () => {
    render(<QuestionChoice {...baseProps} />);
    // Modo seleção mostra HelpCircle
    expect(screen.getByTestId("icon-help-circle")).toBeTruthy();
  });

  it("allowCustom default é false (sem input)", () => {
    render(<QuestionChoice {...baseProps} />);
    expect(
      screen.queryByPlaceholderText("Ou digite sua resposta..."),
    ).toBeNull();
  });

  it("selectedAnswers default é array vazio", () => {
    render(<QuestionChoice {...baseProps} answered />);
    // Sem badges, sem "+N mais"
    expect(screen.queryByText(/mais/)).toBeNull();
  });
});
