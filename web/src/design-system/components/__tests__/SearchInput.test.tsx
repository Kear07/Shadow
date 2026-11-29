/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { SearchInput } from "../SearchInput";

describe("SearchInput", () => {
  it("renderiza o input com type text", () => {
    render(<SearchInput value="" onChange={() => {}} />);
    const input = screen.getByRole("textbox");
    expect(input).toBeInTheDocument();
    expect(input).toHaveAttribute("type", "text");
  });

  it("renderiza o ícone de busca", () => {
    render(<SearchInput value="" onChange={() => {}} />);
    expect(screen.getByTestId("icon-search")).toBeInTheDocument();
  });

  it("exibe o valor passado", () => {
    render(<SearchInput value="teste" onChange={() => {}} />);
    expect(screen.getByRole("textbox")).toHaveValue("teste");
  });

  it("repassa placeholder", () => {
    render(
      <SearchInput value="" placeholder="Buscar skills..." onChange={() => {}} />
    );
    expect(screen.getByPlaceholderText("Buscar skills...")).toBeInTheDocument();
  });

  it("chama onChange ao digitar", () => {
    const onChange = vi.fn();
    render(<SearchInput value="" onChange={onChange} />);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "novo" },
    });
    expect(onChange).toHaveBeenCalled();
  });

  describe("botão limpar", () => {
    it("não exibe botão limpar quando value está vazio", () => {
      render(<SearchInput value="" onClear={vi.fn()} onChange={() => {}} />);
      expect(
        screen.queryByRole("button", { name: "Limpar busca" })
      ).not.toBeInTheDocument();
    });

    it("não exibe botão limpar quando onClear não é fornecido", () => {
      render(<SearchInput value="algo" onChange={() => {}} />);
      expect(
        screen.queryByRole("button", { name: "Limpar busca" })
      ).not.toBeInTheDocument();
    });

    it("exibe botão limpar quando value e onClear estão presentes", () => {
      render(<SearchInput value="algo" onClear={vi.fn()} onChange={() => {}} />);
      expect(
        screen.getByRole("button", { name: "Limpar busca" })
      ).toBeInTheDocument();
    });

    it("chama onClear ao clicar no botão limpar", () => {
      const onClear = vi.fn();
      render(<SearchInput value="algo" onClear={onClear} onChange={() => {}} />);
      fireEvent.click(screen.getByRole("button", { name: "Limpar busca" }));
      expect(onClear).toHaveBeenCalledTimes(1);
    });
  });

  describe("variante compact", () => {
    it("aplica classes compactas quando compact=true", () => {
      render(<SearchInput value="" compact onChange={() => {}} />);
      const input = screen.getByRole("textbox");
      expect(input).toHaveClass("h-8");
      expect(input).toHaveClass("text-sm");
    });

    it("aplica classes padrão quando compact=false", () => {
      render(<SearchInput value="" onChange={() => {}} />);
      const input = screen.getByRole("textbox");
      expect(input).toHaveClass("h-9");
      expect(input).toHaveClass("text-sm");
    });
  });

  describe("variante ghost", () => {
    it("aplica bg-muted/30 sem borda quando ghost=true", () => {
      render(<SearchInput value="" ghost onChange={() => {}} />);
      const input = screen.getByRole("textbox");
      expect(input).toHaveClass("bg-muted/30");
      expect(input).toHaveClass("border-0");
    });

    it("aplica border e bg-transparent quando ghost=false (padrão)", () => {
      render(<SearchInput value="" onChange={() => {}} />);
      const input = screen.getByRole("textbox");
      expect(input).toHaveClass("bg-transparent");
      expect(input).toHaveClass("border");
    });
  });

  it("aceita className extra no wrapper", () => {
    const { container } = render(
      <SearchInput value="" className="mt-2" onChange={() => {}} />
    );
    expect(container.firstElementChild).toHaveClass("mt-2");
  });

  it("aceita ref via forwardRef", () => {
    const ref = vi.fn();
    render(<SearchInput ref={ref} value="" onChange={() => {}} />);
    expect(ref).toHaveBeenCalled();
  });
});
