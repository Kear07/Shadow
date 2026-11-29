/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { Tabs } from "../Tabs";

describe("Tabs", () => {
  beforeEach(() => cleanup());

  const items = [
    { id: "tab1", label: "Geral" },
    { id: "tab2", label: "Avançado" },
    { id: "tab3", label: "Sobre" },
  ];

  it("renderiza todas as tabs", () => {
    render(<Tabs items={items} activeId="tab1" onTabChange={() => {}} />);
    expect(screen.getByText("Geral")).toBeInTheDocument();
    expect(screen.getByText("Avançado")).toBeInTheDocument();
    expect(screen.getByText("Sobre")).toBeInTheDocument();
  });

  it("aplica role tablist no container", () => {
    render(<Tabs items={items} activeId="tab1" onTabChange={() => {}} />);
    expect(screen.getByRole("tablist")).toBeInTheDocument();
  });

  it("cada item tem role tab", () => {
    render(<Tabs items={items} activeId="tab1" onTabChange={() => {}} />);
    expect(screen.getAllByRole("tab")).toHaveLength(3);
  });

  it("tab ativa tem aria-selected=true", () => {
    render(<Tabs items={items} activeId="tab2" onTabChange={() => {}} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs[0]).toHaveAttribute("aria-selected", "false");
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs[2]).toHaveAttribute("aria-selected", "false");
  });

  it("tab ativa tem tabIndex 0 e inativas -1", () => {
    render(<Tabs items={items} activeId="tab1" onTabChange={() => {}} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs[0]).toHaveAttribute("tabindex", "0");
    expect(tabs[1]).toHaveAttribute("tabindex", "-1");
    expect(tabs[2]).toHaveAttribute("tabindex", "-1");
  });

  it("chama onTabChange ao clicar numa tab", () => {
    const onTabChange = vi.fn();
    render(<Tabs items={items} activeId="tab1" onTabChange={onTabChange} />);
    fireEvent.click(screen.getByText("Avançado"));
    expect(onTabChange).toHaveBeenCalledWith("tab2");
  });

  it("navega com ArrowRight (horizontal)", () => {
    const onTabChange = vi.fn();
    render(<Tabs items={items} activeId="tab1" onTabChange={onTabChange} />);
    const firstTab = screen.getAllByRole("tab")[0];
    fireEvent.keyDown(firstTab, { key: "ArrowRight" });
    expect(onTabChange).toHaveBeenCalledWith("tab2");
  });

  it("navega com ArrowLeft (horizontal)", () => {
    const onTabChange = vi.fn();
    render(<Tabs items={items} activeId="tab2" onTabChange={onTabChange} />);
    const secondTab = screen.getAllByRole("tab")[1];
    fireEvent.keyDown(secondTab, { key: "ArrowLeft" });
    expect(onTabChange).toHaveBeenCalledWith("tab1");
  });

  it("ArrowRight faz wrap pra primeira tab no final", () => {
    const onTabChange = vi.fn();
    render(<Tabs items={items} activeId="tab3" onTabChange={onTabChange} />);
    const lastTab = screen.getAllByRole("tab")[2];
    fireEvent.keyDown(lastTab, { key: "ArrowRight" });
    expect(onTabChange).toHaveBeenCalledWith("tab1");
  });

  it("ArrowLeft faz wrap pra última tab no início", () => {
    const onTabChange = vi.fn();
    render(<Tabs items={items} activeId="tab1" onTabChange={onTabChange} />);
    const firstTab = screen.getAllByRole("tab")[0];
    fireEvent.keyDown(firstTab, { key: "ArrowLeft" });
    expect(onTabChange).toHaveBeenCalledWith("tab3");
  });

  it("Home vai pra primeira tab", () => {
    const onTabChange = vi.fn();
    render(<Tabs items={items} activeId="tab3" onTabChange={onTabChange} />);
    const lastTab = screen.getAllByRole("tab")[2];
    fireEvent.keyDown(lastTab, { key: "Home" });
    expect(onTabChange).toHaveBeenCalledWith("tab1");
  });

  it("End vai pra última tab", () => {
    const onTabChange = vi.fn();
    render(<Tabs items={items} activeId="tab1" onTabChange={onTabChange} />);
    const firstTab = screen.getAllByRole("tab")[0];
    fireEvent.keyDown(firstTab, { key: "End" });
    expect(onTabChange).toHaveBeenCalledWith("tab3");
  });

  it("navega com ArrowDown em vertical", () => {
    const onTabChange = vi.fn();
    render(
      <Tabs
        items={items}
        activeId="tab1"
        onTabChange={onTabChange}
        orientation="vertical"
      />,
    );
    const firstTab = screen.getAllByRole("tab")[0];
    fireEvent.keyDown(firstTab, { key: "ArrowDown" });
    expect(onTabChange).toHaveBeenCalledWith("tab2");
  });

  it("navega com ArrowUp em vertical", () => {
    const onTabChange = vi.fn();
    render(
      <Tabs
        items={items}
        activeId="tab2"
        onTabChange={onTabChange}
        orientation="vertical"
      />,
    );
    const secondTab = screen.getAllByRole("tab")[1];
    fireEvent.keyDown(secondTab, { key: "ArrowUp" });
    expect(onTabChange).toHaveBeenCalledWith("tab1");
  });

  it("aplica aria-orientation horizontal por padrão", () => {
    render(<Tabs items={items} activeId="tab1" onTabChange={() => {}} />);
    expect(screen.getByRole("tablist")).toHaveAttribute(
      "aria-orientation",
      "horizontal",
    );
  });

  it("aplica aria-orientation vertical", () => {
    render(
      <Tabs
        items={items}
        activeId="tab1"
        onTabChange={() => {}}
        orientation="vertical"
      />,
    );
    expect(screen.getByRole("tablist")).toHaveAttribute(
      "aria-orientation",
      "vertical",
    );
  });

  it("variante pill aplica bg-accent na tab ativa", () => {
    render(
      <Tabs items={items} activeId="tab1" onTabChange={() => {}} variant="pill" />,
    );
    const activeTab = screen.getAllByRole("tab")[0];
    expect(activeTab.className).toContain("bg-accent");
  });

  it("variante pill aplica rounded-md", () => {
    render(
      <Tabs items={items} activeId="tab1" onTabChange={() => {}} variant="pill" />,
    );
    const tab = screen.getAllByRole("tab")[0];
    expect(tab.className).toContain("rounded-md");
  });

  it("variante underline aplica border-b-2 na tab ativa", () => {
    render(
      <Tabs
        items={items}
        activeId="tab1"
        onTabChange={() => {}}
        variant="underline"
      />,
    );
    const activeTab = screen.getAllByRole("tab")[0];
    expect(activeTab.className).toContain("border-b-2");
    expect(activeTab.className).toContain("border-primary");
  });

  it("variante underline container tem border-b", () => {
    render(
      <Tabs
        items={items}
        activeId="tab1"
        onTabChange={() => {}}
        variant="underline"
      />,
    );
    const tablist = screen.getByRole("tablist");
    expect(tablist.className).toContain("border-b");
  });

  it("renderiza icon quando fornecido", () => {
    const itemsWithIcon = [
      { id: "a", label: "Com ícone", icon: <span data-testid="tab-icon">★</span> },
    ];
    render(<Tabs items={itemsWithIcon} activeId="a" onTabChange={() => {}} />);
    expect(screen.getByTestId("tab-icon")).toBeInTheDocument();
  });

  it("renderiza badge quando fornecido", () => {
    const itemsWithBadge = [
      { id: "a", label: "Com badge", badge: <span data-testid="tab-badge">3</span> },
    ];
    render(<Tabs items={itemsWithBadge} activeId="a" onTabChange={() => {}} />);
    expect(screen.getByTestId("tab-badge")).toBeInTheDocument();
  });

  it("aplica className adicional", () => {
    render(
      <Tabs
        items={items}
        activeId="tab1"
        onTabChange={() => {}}
        className="custom-tabs"
      />,
    );
    expect(screen.getByRole("tablist").className).toContain("custom-tabs");
  });
});
