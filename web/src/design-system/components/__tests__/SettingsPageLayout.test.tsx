/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { SettingsPageLayout } from "../SettingsPageLayout";

vi.mock("../ErrorBanner", () => ({
  ErrorBanner: ({ message, onDismiss }: { message: string; onDismiss?: () => void }) => (
    <div data-testid="error-banner">
      {message}
      {onDismiss && <button onClick={onDismiss}>dismiss</button>}
    </div>
  ),
}));

vi.mock("../SearchInput", () => ({
  SearchInput: ({ value, onChange, onClear, placeholder }: any) => (
    <input
      data-testid="search-input"
      value={value}
      onChange={onChange}
      placeholder={placeholder}
    />
  ),
}));

vi.mock("../Spinner", () => ({
  Spinner: ({ size }: { size?: number }) => (
    <div data-testid="spinner" data-size={size} />
  ),
}));

vi.mock("../Tabs", () => ({
  Tabs: ({ items, activeId, onTabChange }: any) => (
    <div data-testid="tabs">
      {items.map((item: any) => (
        <button
          key={item.id}
          data-active={item.id === activeId}
          onClick={() => onTabChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  ),
}));

describe("SettingsPageLayout", () => {
  beforeEach(() => cleanup());

  it("renderiza children", () => {
    render(
      <SettingsPageLayout>
        <p>Conteúdo</p>
      </SettingsPageLayout>,
    );
    expect(screen.getByText("Conteúdo")).toBeInTheDocument();
  });

  it("renderiza título quando fornecido", () => {
    render(
      <SettingsPageLayout title="Plugins">
        <p>body</p>
      </SettingsPageLayout>,
    );
    const heading = screen.getByText("Plugins");
    expect(heading.tagName).toBe("H3");
  });

  it("renderiza subtítulo quando fornecido", () => {
    render(
      <SettingsPageLayout title="Plugins" subtitle="3 instalados">
        <p>body</p>
      </SettingsPageLayout>,
    );
    expect(screen.getByText("3 instalados")).toBeInTheDocument();
  });

  it("renderiza header actions quando fornecidos", () => {
    render(
      <SettingsPageLayout headerActions={<button>Adicionar</button>}>
        <p>body</p>
      </SettingsPageLayout>,
    );
    expect(screen.getByText("Adicionar")).toBeInTheDocument();
  });

  it("não renderiza header quando sem título, subtítulo e actions", () => {
    const { container } = render(
      <SettingsPageLayout>
        <p>body</p>
      </SettingsPageLayout>,
    );
    expect(container.querySelector("h3")).toBeNull();
  });

  it("renderiza ErrorBanner quando error é fornecido", () => {
    render(
      <SettingsPageLayout error="Algo deu errado">
        <p>body</p>
      </SettingsPageLayout>,
    );
    expect(screen.getByTestId("error-banner")).toBeInTheDocument();
    expect(screen.getByText("Algo deu errado")).toBeInTheDocument();
  });

  it("não renderiza ErrorBanner quando error é null", () => {
    render(
      <SettingsPageLayout error={null}>
        <p>body</p>
      </SettingsPageLayout>,
    );
    expect(screen.queryByTestId("error-banner")).toBeNull();
  });

  it("chama onDismissError ao dispensar o banner", () => {
    const onDismiss = vi.fn();
    render(
      <SettingsPageLayout error="Erro" onDismissError={onDismiss}>
        <p>body</p>
      </SettingsPageLayout>,
    );
    fireEvent.click(screen.getByText("dismiss"));
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("renderiza SearchInput quando searchQuery e onSearchChange são fornecidos", () => {
    render(
      <SettingsPageLayout
        searchQuery="teste"
        onSearchChange={() => {}}
        searchPlaceholder="Buscar..."
      >
        <p>body</p>
      </SettingsPageLayout>,
    );
    expect(screen.getByTestId("search-input")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Buscar...")).toBeInTheDocument();
  });

  it("não renderiza SearchInput quando searchQuery é undefined", () => {
    render(
      <SettingsPageLayout onSearchChange={() => {}}>
        <p>body</p>
      </SettingsPageLayout>,
    );
    expect(screen.queryByTestId("search-input")).toBeNull();
  });

  it("renderiza Tabs quando tabs são fornecidas", () => {
    const tabs = [
      { id: "installed", label: "Instalados" },
      { id: "available", label: "Disponíveis" },
    ];
    render(
      <SettingsPageLayout tabs={tabs} activeTab="installed" onTabChange={() => {}}>
        <p>body</p>
      </SettingsPageLayout>,
    );
    expect(screen.getByTestId("tabs")).toBeInTheDocument();
    expect(screen.getByText("Instalados")).toBeInTheDocument();
    expect(screen.getByText("Disponíveis")).toBeInTheDocument();
  });

  it("chama onTabChange ao clicar numa tab", () => {
    const onTabChange = vi.fn();
    const tabs = [
      { id: "a", label: "Tab A" },
      { id: "b", label: "Tab B" },
    ];
    render(
      <SettingsPageLayout tabs={tabs} activeTab="a" onTabChange={onTabChange}>
        <p>body</p>
      </SettingsPageLayout>,
    );
    fireEvent.click(screen.getByText("Tab B"));
    expect(onTabChange).toHaveBeenCalledWith("b");
  });

  it("não renderiza Tabs quando tabs é um array vazio", () => {
    render(
      <SettingsPageLayout tabs={[]} onTabChange={() => {}}>
        <p>body</p>
      </SettingsPageLayout>,
    );
    expect(screen.queryByTestId("tabs")).toBeNull();
  });

  it("mostra Spinner quando loading=true", () => {
    render(
      <SettingsPageLayout loading>
        <p>não aparece</p>
      </SettingsPageLayout>,
    );
    expect(screen.getByTestId("spinner")).toBeInTheDocument();
    expect(screen.queryByText("não aparece")).toBeNull();
  });

  it("mostra loadingText quando loading com texto", () => {
    render(
      <SettingsPageLayout loading loadingText="Carregando plugins...">
        <p>body</p>
      </SettingsPageLayout>,
    );
    expect(screen.getByText("Carregando plugins...")).toBeInTheDocument();
  });

  it("aplica maxWidth 2xl", () => {
    const { container } = render(
      <SettingsPageLayout maxWidth="2xl">
        <p>body</p>
      </SettingsPageLayout>,
    );
    expect(container.firstElementChild!.className).toContain("max-w-2xl");
  });

  it("aplica maxWidth 4xl", () => {
    const { container } = render(
      <SettingsPageLayout maxWidth="4xl">
        <p>body</p>
      </SettingsPageLayout>,
    );
    expect(container.firstElementChild!.className).toContain("max-w-4xl");
  });

  it("aplica maxWidth full por padrão (sem max-w)", () => {
    const { container } = render(
      <SettingsPageLayout>
        <p>body</p>
      </SettingsPageLayout>,
    );
    const cls = container.firstElementChild!.className;
    expect(cls).not.toContain("max-w-2xl");
    expect(cls).not.toContain("max-w-4xl");
  });

  it("aplica className adicional", () => {
    const { container } = render(
      <SettingsPageLayout className="custom-class">
        <p>body</p>
      </SettingsPageLayout>,
    );
    expect(container.firstElementChild!.className).toContain("custom-class");
  });
});
