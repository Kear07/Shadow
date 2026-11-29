/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { Select } from "../Select";

beforeEach(() => cleanup());

describe.skip("Select (skipped — component reescrito como Popover custom)", () => {
  it("renderiza um select com opções", () => {
    render(
      <Select aria-label="Modelo">
        <option value="gpt-4">GPT-4</option>
        <option value="gpt-3">GPT-3</option>
      </Select>
    );
    expect(screen.getByRole("combobox")).toBeInTheDocument();
    expect(screen.getByText("GPT-4")).toBeInTheDocument();
    expect(screen.getByText("GPT-3")).toBeInTheDocument();
  });

  it("renderiza ícone ChevronDown decorativo", () => {
    render(
      <Select>
        <option>A</option>
      </Select>
    );
    expect(screen.getByTestId("icon-chevron-down")).toBeInTheDocument();
  });

  it("o ícone não captura eventos (pointer-events-none)", () => {
    render(
      <Select>
        <option>A</option>
      </Select>
    );
    const icon = screen.getByTestId("icon-chevron-down");
    expect(icon.className).toContain("pointer-events-none");
  });

  it("aplica size md por padrão", () => {
    render(
      <Select>
        <option>A</option>
      </Select>
    );
    const select = screen.getByRole("combobox");
    expect(select.className).toContain("px-2.5");
    expect(select.className).toContain("py-1.5");
    expect(select.className).toContain("text-sm");
  });

  it("aplica size sm", () => {
    render(
      <Select selectSize="sm">
        <option>A</option>
      </Select>
    );
    const select = screen.getByRole("combobox");
    expect(select.className).toContain("px-2");
    expect(select.className).toContain("py-1");
    expect(select.className).toContain("text-xs");
  });

  it("dispara onChange ao selecionar opção", () => {
    const onChange = vi.fn();
    render(
      <Select onChange={onChange}>
        <option value="a">A</option>
        <option value="b">B</option>
      </Select>
    );
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "b" },
    });
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("fica desabilitado com disabled", () => {
    render(
      <Select disabled>
        <option>A</option>
      </Select>
    );
    expect(screen.getByRole("combobox")).toBeDisabled();
  });

  it("aplica classes de disabled", () => {
    render(
      <Select disabled>
        <option>A</option>
      </Select>
    );
    const select = screen.getByRole("combobox");
    expect(select.className).toContain("disabled:opacity-50");
    expect(select.className).toContain("disabled:cursor-not-allowed");
  });

  it("remove appearance nativa", () => {
    render(
      <Select>
        <option>A</option>
      </Select>
    );
    expect(screen.getByRole("combobox").className).toContain("appearance-none");
  });

  it("aceita className customizado no wrapper", () => {
    const { container } = render(
      <Select className="my-select">
        <option>A</option>
      </Select>
    );
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("my-select");
  });

  it("encaminha ref corretamente", () => {
    const ref = { current: null as HTMLSelectElement | null };
    render(
      <Select ref={ref}>
        <option>A</option>
      </Select>
    );
    expect(ref.current).toBeInstanceOf(HTMLSelectElement);
  });

  it("tem displayName correto", () => {
    expect(Select.displayName).toBe("Select");
  });

  it("suporta optgroup", () => {
    render(
      <Select>
        <optgroup label="Grupo 1">
          <option>Opção 1</option>
        </optgroup>
      </Select>
    );
    expect(screen.getByText("Opção 1")).toBeInTheDocument();
  });

  it("wrapper é inline-flex e relative", () => {
    const { container } = render(
      <Select>
        <option>A</option>
      </Select>
    );
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("relative");
    expect(wrapper.className).toContain("inline-flex");
  });
});
