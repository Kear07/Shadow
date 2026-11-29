/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import {
  ToolResultToggle,
  ToolCodeBlock,
  ToolQuote,
  ToolErrorBlock,
  ToolArgsBlock,
} from "../ToolContentParts";

describe("ToolResultToggle", () => {
  beforeEach(() => cleanup());

  it("renderiza label padrão 'Resultado'", () => {
    render(<ToolResultToggle>conteúdo</ToolResultToggle>);
    expect(screen.getByText("Resultado")).toBeInTheDocument();
  });

  it("renderiza label customizado", () => {
    render(<ToolResultToggle label="Saída">conteúdo</ToolResultToggle>);
    expect(screen.getByText("Saída")).toBeInTheDocument();
  });

  it("renderiza size quando fornecido", () => {
    render(<ToolResultToggle size="2.3KB">conteúdo</ToolResultToggle>);
    expect(screen.getByText("2.3KB")).toBeInTheDocument();
  });

  it("não mostra size quando não fornecido", () => {
    const { container } = render(<ToolResultToggle>conteúdo</ToolResultToggle>);
    expect(container.querySelectorAll(".font-mono").length).toBe(0);
  });

  it("conteúdo começa fechado por padrão", () => {
    render(<ToolResultToggle>texto secreto</ToolResultToggle>);
    const wrapper = document.querySelector('[data-open]')!;
    expect(wrapper).toHaveAttribute("data-open", "false");
  });

  it("conteúdo começa aberto quando defaultOpen=true", () => {
    render(<ToolResultToggle defaultOpen>texto visível</ToolResultToggle>);
    const wrapper = document.querySelector('[data-open]')!;
    expect(wrapper).toHaveAttribute("data-open", "true");
  });

  it("abre ao clicar no botão", () => {
    render(<ToolResultToggle>conteúdo toggle</ToolResultToggle>);
    fireEvent.click(screen.getByText("Resultado"));
    const wrapper = document.querySelector('[data-open]')!;
    expect(wrapper).toHaveAttribute("data-open", "true");
  });

  it("fecha ao clicar novamente", () => {
    render(<ToolResultToggle defaultOpen>conteúdo</ToolResultToggle>);
    fireEvent.click(screen.getByText("Resultado"));
    const wrapper = document.querySelector('[data-open]')!;
    expect(wrapper).toHaveAttribute("data-open", "false");
  });

  it("renderiza ícone chevron", () => {
    render(<ToolResultToggle>x</ToolResultToggle>);
    expect(screen.getByTestId("icon-chevron-right")).toBeInTheDocument();
  });

  it("chevron tem rotate-90 quando aberto", () => {
    render(<ToolResultToggle defaultOpen>x</ToolResultToggle>);
    const chevron = screen.getByTestId("icon-chevron-right");
    expect(chevron.getAttribute("class")).toContain("rotate-90");
  });
});

describe("ToolCodeBlock", () => {
  beforeEach(() => cleanup());

  it("renderiza código", () => {
    render(<ToolCodeBlock>console.log("hello")</ToolCodeBlock>);
    expect(screen.getByText('console.log("hello")')).toBeInTheDocument();
  });

  it("renderiza caption quando fornecido", () => {
    render(<ToolCodeBlock caption="Comando">ls -la</ToolCodeBlock>);
    expect(screen.getByText("Comando")).toBeInTheDocument();
  });

  it("não renderiza caption quando não fornecido", () => {
    const { container } = render(<ToolCodeBlock>code</ToolCodeBlock>);
    const captions = container.querySelectorAll("span.block");
    expect(captions.length).toBe(0);
  });

  it("renderiza icon quando fornecido", () => {
    render(
      <ToolCodeBlock icon={<span data-testid="code-icon">$</span>}>
        cmd
      </ToolCodeBlock>,
    );
    expect(screen.getByTestId("code-icon")).toBeInTheDocument();
  });

  it("trunca texto maior que maxLength", () => {
    const longText = "a".repeat(600);
    render(<ToolCodeBlock maxLength={500}>{longText}</ToolCodeBlock>);
    const code = screen.getByText(/^a+…$/);
    expect(code.textContent!.length).toBe(501); // 500 chars + "…"
  });

  it("não trunca texto menor que maxLength", () => {
    render(<ToolCodeBlock>curto</ToolCodeBlock>);
    expect(screen.getByText("curto")).toBeInTheDocument();
  });

  it("código tem classes mono", () => {
    render(<ToolCodeBlock>x</ToolCodeBlock>);
    const code = screen.getByText("x");
    expect(code.tagName).toBe("CODE");
    expect(code.className).toContain("font-mono");
  });
});

describe("ToolQuote", () => {
  beforeEach(() => cleanup());

  it("renderiza children", () => {
    render(<ToolQuote>Citação importante</ToolQuote>);
    expect(screen.getByText("Citação importante")).toBeInTheDocument();
  });

  it("aplica borda esquerda padrão (default)", () => {
    const { container } = render(<ToolQuote>texto</ToolQuote>);
    const quote = container.firstElementChild as HTMLElement;
    expect(quote.className).toContain("border-l");
    expect(quote.className).toContain("border-muted-foreground/20");
  });

  it("aplica cor primary", () => {
    const { container } = render(<ToolQuote color="primary">texto</ToolQuote>);
    const quote = container.firstElementChild as HTMLElement;
    expect(quote.className).toContain("border-primary/20");
  });

  it("aplica cor success", () => {
    const { container } = render(<ToolQuote color="success">texto</ToolQuote>);
    const quote = container.firstElementChild as HTMLElement;
    expect(quote.className).toContain("border-success/20");
  });

  it("aplica cor warning", () => {
    const { container } = render(<ToolQuote color="warning">texto</ToolQuote>);
    const quote = container.firstElementChild as HTMLElement;
    expect(quote.className).toContain("border-warning/20");
  });

  it("aplica cor destructive", () => {
    const { container } = render(<ToolQuote color="destructive">texto</ToolQuote>);
    const quote = container.firstElementChild as HTMLElement;
    expect(quote.className).toContain("border-destructive/20");
  });

  it("aplica maxHeight padrão max-h-48", () => {
    const { container } = render(<ToolQuote>texto</ToolQuote>);
    const inner = container.querySelector(".overflow-y-auto")!;
    expect(inner.className).toContain("max-h-48");
  });

  it("aplica maxHeight customizado", () => {
    const { container } = render(
      <ToolQuote maxHeight="max-h-96">texto</ToolQuote>,
    );
    const inner = container.querySelector(".overflow-y-auto")!;
    expect(inner.className).toContain("max-h-96");
  });
});

describe("ToolErrorBlock", () => {
  beforeEach(() => cleanup());

  it("renderiza label padrão 'Erro'", () => {
    render(<ToolErrorBlock>mensagem de erro</ToolErrorBlock>);
    expect(screen.getByText(/^Erro/)).toBeInTheDocument();
  });

  it("renderiza label customizado", () => {
    render(<ToolErrorBlock label="Falha">detalhe</ToolErrorBlock>);
    expect(screen.getByText(/^Falha/)).toBeInTheDocument();
  });

  it("renderiza mensagem de erro", () => {
    render(<ToolErrorBlock>NullPointerException</ToolErrorBlock>);
    expect(screen.getByText("NullPointerException")).toBeInTheDocument();
  });

  it("mensagem usa pre com classes mono", () => {
    render(<ToolErrorBlock>err</ToolErrorBlock>);
    const pre = screen.getByText("err");
    expect(pre.tagName).toBe("PRE");
    expect(pre.className).toContain("font-mono");
  });

  it("label tem cor destructive", () => {
    render(<ToolErrorBlock>x</ToolErrorBlock>);
    const label = screen.getByText(/^Erro/);
    expect(label.className).toContain("text-destructive/80");
  });
});

describe("ToolArgsBlock", () => {
  beforeEach(() => cleanup());

  it("renderiza label 'Argumentos:'", () => {
    render(<ToolArgsBlock args={{}} />);
    expect(screen.getByText("Argumentos:")).toBeInTheDocument();
  });

  it("renderiza JSON formatado dos argumentos", () => {
    render(<ToolArgsBlock args={{ foo: "bar", num: 42 }} />);
    const pre = document.querySelector("pre")!;
    expect(pre.textContent).toContain('"foo": "bar"');
    expect(pre.textContent).toContain('"num": 42');
  });

  it("renderiza JSON vazio pra objeto vazio", () => {
    render(<ToolArgsBlock args={{}} />);
    const pre = document.querySelector("pre")!;
    expect(pre.textContent).toBe("{}");
  });

  it("pre tem classes mono", () => {
    render(<ToolArgsBlock args={{ a: 1 }} />);
    const pre = document.querySelector("pre")!;
    expect(pre.className).toContain("font-mono");
  });
});
