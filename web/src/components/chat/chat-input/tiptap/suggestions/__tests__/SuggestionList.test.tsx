/**
 * Testes do SuggestionList — popup de sugestões para / e @.
 *
 * O componente tem dois layouts:
 * - Flat grouped (default): lista única com section dividers + DropdownRow items
 * - Drill-down: MCP servers com tools → click/Enter/ArrowRight entra no tools panel
 *
 * Cenários cobertos:
 * - Empty state ("Nenhum resultado")
 * - Flat mode: painel único com section dividers
 * - Flat mode: header mostra "Resultados" com query ou "Comandos" sem query
 * - Drill-down: MCP server com tools mostra chevron trailing
 * - Drill-down: click em server com tools abre tools panel com breadcrumb
 * - Drill-down: Escape/ArrowLeft volta dos tools pro flat list
 * - ItemRow: renderiza label, description, ícone
 * - ItemRow: isSelected aplica highlight (aria-selected)
 * - Keyboard navigation (ArrowUp, ArrowDown, Enter, Escape, ArrowRight drill-down)
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { createRef } from "react";

// ─── Mocks ──────────────────────────────────────────────────────────

vi.mock("../../../../../../lib/utils", () => ({
  cn: (...args: any[]) =>
    args
      .flat(Infinity)
      .filter((x: any) => typeof x === "string" && x.length > 0)
      .join(" "),
}));

import {
  SuggestionList,
  type SuggestionListHandle,
  type SuggestionPopupItem,
} from "../SuggestionList";

// ─── Helpers ────────────────────────────────────────────────────────

afterEach(cleanup);

function makeItem(
  overrides: Partial<SuggestionPopupItem> & { id: string }
): SuggestionPopupItem {
  return {
    label: overrides.id,
    kind: "skill",
    section: "skills",
    ...overrides,
  };
}

/** Items que cobrem múltiplas seções pra testar agrupamento */
function makeFlatItems(): SuggestionPopupItem[] {
  return [
    makeItem({ id: "qp1", label: "Prompt A", kind: "quick-prompt", section: "quick-prompts" }),
    makeItem({ id: "qp2", label: "Prompt B", kind: "quick-prompt", section: "quick-prompts" }),
    makeItem({ id: "sk1", label: "Skill Alpha", kind: "skill", section: "skills", description: "Does alpha things" }),
    makeItem({ id: "sk2", label: "Skill Beta", kind: "skill", section: "skills" }),
    makeItem({ id: "ag1", label: "Agent One", kind: "agent", section: "agents" }),
  ];
}

/** Items com seção MCP incluindo servers + tools */
function makeBrowseItems(): SuggestionPopupItem[] {
  return [
    makeItem({ id: "qp1", label: "Prompt A", kind: "quick-prompt", section: "quick-prompts" }),
    makeItem({ id: "sk1", label: "Skill X", kind: "skill", section: "skills" }),
    makeItem({ id: "mcp:server-a", label: "Server A", kind: "mcp", section: "mcp" }),
    makeItem({ id: "mcp:server-b", label: "Server B", kind: "mcp", section: "mcp" }),
    makeItem({ id: "tool-1", label: "Tool 1", kind: "tool", section: "mcp", parentMcpKey: "server-a" }),
    makeItem({ id: "tool-2", label: "Tool 2", kind: "tool", section: "mcp", parentMcpKey: "server-a" }),
    makeItem({ id: "tool-3", label: "Tool 3", kind: "tool", section: "mcp", parentMcpKey: "server-b" }),
    makeItem({ id: "ag1", label: "Agent Z", kind: "agent", section: "agents" }),
    makeItem({ id: "f1", label: "readme.md", kind: "file", section: "files" }),
  ];
}

function simulateKeyDown(
  handle: SuggestionListHandle,
  key: string
): boolean {
  const event = new KeyboardEvent("keydown", { key, bubbles: true });
  const preventDefaultSpy = vi.fn();
  Object.defineProperty(event, "preventDefault", { value: preventDefaultSpy });
  let consumed = false;
  act(() => {
    consumed = handle.onKeyDown({ event });
  });
  return consumed;
}

// ─── Tests ──────────────────────────────────────────────────────────

describe("SuggestionList", () => {
  // 1. Empty items shows "Nenhum resultado"
  it("exibe 'Nenhum resultado' quando items está vazio", () => {
    const command = vi.fn();
    render(<SuggestionList items={[]} command={command} />);

    expect(screen.getByText("Nenhum resultado")).toBeInTheDocument();
    expect(screen.getByTestId("icon-search")).toBeInTheDocument();
  });

  // 2. Flat mode (query set) — single panel with items
  it("renderiza flat mode quando query está preenchida", () => {
    const items = makeFlatItems();
    const command = vi.fn();
    render(<SuggestionList items={items} command={command} query="alpha" />);

    const listbox = screen.getByRole("listbox");
    expect(listbox).toBeInTheDocument();

    const options = screen.getAllByRole("option");
    expect(options.length).toBe(items.length);
  });

  // 3. Flat mode shows section headers
  it("mostra section headers com labels corretos no flat mode", () => {
    const items = makeFlatItems();
    const command = vi.fn();
    render(<SuggestionList items={items} command={command} query="test" />);

    // SECTION_META labels: "Prompts", "Skills", "Agentes"
    expect(screen.getByText("Prompts")).toBeInTheDocument();
    expect(screen.getByText("Skills")).toBeInTheDocument();
    expect(screen.getByText("Agentes")).toBeInTheDocument();

    // Section header icons (can have dupes because ItemRow also uses same icon for kind)
    expect(screen.getAllByTestId("icon-zap").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByTestId("icon-sparkles").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByTestId("icon-bot").length).toBeGreaterThanOrEqual(1);
  });

  // 4. Header shows "Resultados" with query, "Comandos" without
  it("renderiza header 'Resultados' quando query preenchida", () => {
    const items = makeFlatItems();
    render(<SuggestionList items={items} command={vi.fn()} query="test" />);
    expect(screen.getByText("Resultados")).toBeInTheDocument();
  });

  it("renderiza header 'Comandos' quando query vazia", () => {
    const items = makeFlatItems();
    render(<SuggestionList items={items} command={vi.fn()} query="" />);
    expect(screen.getByText("Comandos")).toBeInTheDocument();
  });

  // 5. Footer shows keyboard hints
  it("mostra footer com dicas de teclado", () => {
    const items = makeFlatItems();
    render(<SuggestionList items={items} command={vi.fn()} query="test" />);
    expect(screen.getByText(/navegar/)).toBeInTheDocument();
    expect(screen.getByText(/selecionar/)).toBeInTheDocument();
  });

  // 6. parentMcpKey tools are filtered from flat list
  it("flat mode filtra parentMcpKey tools dos items renderizados", () => {
    const items = makeBrowseItems();
    const command = vi.fn();
    render(<SuggestionList items={items} command={command} query="test" />);

    // Tools (Tool 1, Tool 2, Tool 3) não devem aparecer no flat mode
    expect(screen.queryByText("Tool 1")).not.toBeInTheDocument();
    expect(screen.queryByText("Tool 2")).not.toBeInTheDocument();
    expect(screen.queryByText("Tool 3")).not.toBeInTheDocument();

    // Servers e outros items devem aparecer
    expect(screen.getByText("Prompt A")).toBeInTheDocument();
    expect(screen.getByText("Server A")).toBeInTheDocument();
  });

  // 7. MCP servers with tools show chevron trailing
  it("servers MCP com tools exibem chevron trailing", () => {
    const items = makeBrowseItems();
    render(<SuggestionList items={items} command={vi.fn()} query="test" />);

    // Server A and Server B have tools → should have chevron-right icons as trailing
    const chevrons = screen.getAllByTestId("icon-chevron-right");
    expect(chevrons.length).toBeGreaterThanOrEqual(2);
  });

  // 8. Click on MCP server with tools enters drill-down
  it("click em MCP server com tools abre drill-down (tools panel)", () => {
    const items = makeBrowseItems();
    const command = vi.fn();
    render(<SuggestionList items={items} command={command} query="test" />);

    fireEvent.click(screen.getByText("Server A"));

    // Command NÃO deve ser chamado (server com tools → drill-down)
    expect(command).not.toHaveBeenCalled();

    // Breadcrumb header com label do server e back button
    expect(screen.getByText("Server A")).toBeInTheDocument();

    // Tools visíveis
    expect(screen.getByText("Tool 1")).toBeInTheDocument();
    expect(screen.getByText("Tool 2")).toBeInTheDocument();
  });

  // 9. Click on tool in drill-down calls command
  it("click em tool no drill-down chama command", () => {
    const items = makeBrowseItems();
    const command = vi.fn();
    render(<SuggestionList items={items} command={command} query="test" />);

    fireEvent.click(screen.getByText("Server A"));
    fireEvent.click(screen.getByText("Tool 1"));
    expect(command).toHaveBeenCalledWith(expect.objectContaining({ id: "tool-1", label: "Tool 1" }));
  });

  // 10. Back button exits drill-down
  it("back button no drill-down volta pro flat list", () => {
    const items = makeBrowseItems();
    render(<SuggestionList items={items} command={vi.fn()} query="test" />);

    fireEvent.click(screen.getByText("Server A"));
    expect(screen.getByText("Tool 1")).toBeInTheDocument();

    // Click back button (ArrowLeft icon)
    const backButton = screen.getByTestId("icon-arrow-left").closest("button")!;
    fireEvent.click(backButton);

    // Should be back in flat list
    expect(screen.queryByText("Tool 1")).not.toBeInTheDocument();
    expect(screen.getByText("Server A")).toBeInTheDocument();
  });

  // 11. Drill-down shows tool count
  it("drill-down mostra contagem de ferramentas", () => {
    const items = makeBrowseItems();
    render(<SuggestionList items={items} command={vi.fn()} query="test" />);

    fireEvent.click(screen.getByText("Server A"));
    expect(screen.getByText(/2 ferramentas/)).toBeInTheDocument();
  });

  // ─── ItemRow rendering ──────────────────────────────────────────

  it("ItemRow renderiza label, description e ícone", () => {
    const items: SuggestionPopupItem[] = [
      makeItem({
        id: "sk1",
        label: "My Skill",
        kind: "skill",
        section: "skills",
        description: "Detailed description here",
      }),
    ];
    const command = vi.fn();
    render(<SuggestionList items={items} command={command} query="my" />);

    expect(screen.getByText("My Skill")).toBeInTheDocument();
    expect(screen.getByText("Detailed description here")).toBeInTheDocument();
    const sparklesIcons = screen.getAllByTestId("icon-sparkles");
    expect(sparklesIcons.length).toBeGreaterThanOrEqual(1);
  });

  it("primeiro item tem aria-selected=true por padrão", () => {
    const items = makeFlatItems();
    render(<SuggestionList items={items} command={vi.fn()} query="test" />);

    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    expect(options[1]).toHaveAttribute("aria-selected", "false");
  });

  describe("ItemRow — icon rendering branches", () => {
    it("renderiza <img> quando item tem avatarUrl", () => {
      const items: SuggestionPopupItem[] = [
        makeItem({ id: "ag1", label: "Bot X", kind: "agent", section: "agents", avatarUrl: "/img/bot.png" }),
      ];
      const { container } = render(<SuggestionList items={items} command={vi.fn()} query="bot" />);
      const img = container.querySelector("img");
      expect(img).not.toBeNull();
      expect(img).toHaveAttribute("src", "/img/bot.png");
    });

    it("renderiza emoji quando item tem emoji mas não avatarUrl", () => {
      const items: SuggestionPopupItem[] = [
        makeItem({ id: "ag1", label: "Bot Y", kind: "agent", section: "agents", emoji: "🤖" }),
      ];
      render(<SuggestionList items={items} command={vi.fn()} query="bot" />);
      expect(screen.getByText("🤖")).toBeInTheDocument();
    });

    it("renderiza ícone padrão quando item não tem avatarUrl nem emoji", () => {
      const items: SuggestionPopupItem[] = [
        makeItem({ id: "ag1", label: "Bot Z", kind: "agent", section: "agents" }),
      ];
      render(<SuggestionList items={items} command={vi.fn()} query="bot" />);
      expect(screen.getAllByTestId("icon-bot").length).toBeGreaterThanOrEqual(1);
    });

    it("aplica font-mono para file kind", () => {
      const items: SuggestionPopupItem[] = [
        makeItem({ id: "f1", label: "index.ts", kind: "file", section: "files" }),
      ];
      render(<SuggestionList items={items} command={vi.fn()} query="index" />);
      // The DropdownRow gets className with font-mono via the cn() call
      const option = screen.getByRole("option");
      expect(option.className).toContain("font-mono");
    });

    it("usa DEFAULT_CONFIG quando kind desconhecido", () => {
      const items: SuggestionPopupItem[] = [
        makeItem({ id: "x1", label: "Unknown", kind: "unknown-kind" as any, section: "agents" }),
      ];
      render(<SuggestionList items={items} command={vi.fn()} query="unk" />);
      expect(screen.getByText("Unknown")).toBeInTheDocument();
    });
  });

  // ─── SectionHeader rendering ──────────────────────────────────────

  it("SectionHeader renderiza ícone e label corretos para cada seção", () => {
    const items: SuggestionPopupItem[] = [
      makeItem({ id: "f1", label: "readme.md", kind: "file", section: "files" }),
      makeItem({ id: "ag1", label: "Bot", kind: "agent", section: "agents" }),
    ];
    render(<SuggestionList items={items} command={vi.fn()} query="test" />);
    expect(screen.getByText("Arquivos")).toBeInTheDocument();
    expect(screen.getByText("Agentes")).toBeInTheDocument();
  });

  // ─── Empty state ──

  it("empty state não tem role=listbox", () => {
    render(<SuggestionList items={[]} command={vi.fn()} />);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  // ─── Click em item no flat mode chama command ─────────────────────

  it("click em item no flat mode chama command com o item correto", () => {
    const items = makeFlatItems();
    const command = vi.fn();
    render(<SuggestionList items={items} command={command} query="test" />);

    fireEvent.click(screen.getByText("Skill Alpha"));
    expect(command).toHaveBeenCalledOnce();
    expect(command).toHaveBeenCalledWith(
      expect.objectContaining({ id: "sk1", label: "Skill Alpha" })
    );
  });

  // ─── Keyboard navigation ─────────────────────────────────────────

  describe("keyboard navigation — flat mode", () => {
    it("ArrowDown move seleção pra baixo", () => {
      const items = makeFlatItems();
      const command = vi.fn();
      const ref = createRef<SuggestionListHandle>();
      render(
        <SuggestionList ref={ref} items={items} command={command} query="x" />
      );

      expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");

      const consumed = simulateKeyDown(ref.current!, "ArrowDown");
      expect(consumed).toBe(true);

      expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "false");
      expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    });

    it("ArrowUp do primeiro item vai pro último (wrap)", () => {
      const items = makeFlatItems();
      const ref = createRef<SuggestionListHandle>();
      render(
        <SuggestionList ref={ref} items={items} command={vi.fn()} query="x" />
      );

      simulateKeyDown(ref.current!, "ArrowUp");

      const options = screen.getAllByRole("option");
      const lastOption = options[options.length - 1];
      expect(lastOption).toHaveAttribute("aria-selected", "true");
    });

    it("Enter seleciona o item atual e chama command", () => {
      const items = makeFlatItems();
      const command = vi.fn();
      const ref = createRef<SuggestionListHandle>();
      render(
        <SuggestionList ref={ref} items={items} command={command} query="x" />
      );

      const consumed = simulateKeyDown(ref.current!, "Enter");
      expect(consumed).toBe(true);
      expect(command).toHaveBeenCalledOnce();
      expect(command).toHaveBeenCalledWith(items[0]);
    });

    it("Escape retorna true (consumido pelo popup)", () => {
      const items = makeFlatItems();
      const ref = createRef<SuggestionListHandle>();
      render(
        <SuggestionList ref={ref} items={items} command={vi.fn()} query="x" />
      );

      const consumed = simulateKeyDown(ref.current!, "Escape");
      expect(consumed).toBe(true);
    });

    it("Tab funciona como Enter (seleciona item)", () => {
      const items = makeFlatItems();
      const command = vi.fn();
      const ref = createRef<SuggestionListHandle>();
      render(
        <SuggestionList ref={ref} items={items} command={command} query="x" />
      );

      const consumed = simulateKeyDown(ref.current!, "Tab");
      expect(consumed).toBe(true);
      expect(command).toHaveBeenCalledOnce();
    });

    it("ArrowDown no último item volta pro primeiro (wrap)", () => {
      const items = makeFlatItems();
      const ref = createRef<SuggestionListHandle>();
      render(
        <SuggestionList ref={ref} items={items} command={vi.fn()} query="x" />
      );

      for (let i = 0; i < items.length - 1; i++) {
        simulateKeyDown(ref.current!, "ArrowDown");
      }

      const options = screen.getAllByRole("option");
      expect(options[options.length - 1]).toHaveAttribute("aria-selected", "true");

      simulateKeyDown(ref.current!, "ArrowDown");
      expect(options[0]).toHaveAttribute("aria-selected", "true");
    });

    it("tecla não mapeada retorna false", () => {
      const items = makeFlatItems();
      const ref = createRef<SuggestionListHandle>();
      render(<SuggestionList ref={ref} items={items} command={vi.fn()} query="x" />);

      expect(simulateKeyDown(ref.current!, "a")).toBe(false);
    });

    it("Enter com items vazio retorna false", () => {
      const ref = createRef<SuggestionListHandle>();
      render(<SuggestionList ref={ref} items={[]} command={vi.fn()} query="x" />);

      const consumed = simulateKeyDown(ref.current!, "Enter");
      expect(consumed).toBe(false);
    });

    it("mouse hover em flat item muda seleção", () => {
      const items = makeFlatItems();
      render(<SuggestionList items={items} command={vi.fn()} query="test" />);

      const opts = screen.getAllByRole("option");
      expect(opts[0]).toHaveAttribute("aria-selected", "true");

      fireEvent.mouseEnter(opts[2]);
      expect(opts[2]).toHaveAttribute("aria-selected", "true");
      expect(opts[0]).toHaveAttribute("aria-selected", "false");
    });
  });

  // ─── Drill-down keyboard navigation ──────────────────────────────

  describe("keyboard navigation — drill-down", () => {
    it("ArrowRight em MCP server com tools entra no drill-down", () => {
      const items = makeBrowseItems();
      const command = vi.fn();
      const ref = createRef<SuggestionListHandle>();
      render(
        <SuggestionList ref={ref} items={items} command={command} query="test" />
      );

      // Navigate to Server A (index in flatItems: Prompt A=0, Skill X=1, Server A=2)
      simulateKeyDown(ref.current!, "ArrowDown"); // → Skill X
      simulateKeyDown(ref.current!, "ArrowDown"); // → Server A

      const consumed = simulateKeyDown(ref.current!, "ArrowRight");
      expect(consumed).toBe(true);
      expect(command).not.toHaveBeenCalled();

      // Tools should be visible
      expect(screen.getByText("Tool 1")).toBeInTheDocument();
      expect(screen.getByText("Tool 2")).toBeInTheDocument();
    });

    it("Enter em MCP server com tools entra no drill-down", () => {
      const items = makeBrowseItems();
      const command = vi.fn();
      const ref = createRef<SuggestionListHandle>();
      render(
        <SuggestionList ref={ref} items={items} command={command} query="test" />
      );

      // Navigate to Server A
      simulateKeyDown(ref.current!, "ArrowDown");
      simulateKeyDown(ref.current!, "ArrowDown");

      simulateKeyDown(ref.current!, "Enter");
      expect(command).not.toHaveBeenCalled();
      expect(screen.getByText("Tool 1")).toBeInTheDocument();
    });

    it("Escape no drill-down volta pro flat list", () => {
      const items = makeBrowseItems();
      const ref = createRef<SuggestionListHandle>();
      render(
        <SuggestionList ref={ref} items={items} command={vi.fn()} query="test" />
      );

      // Enter drill-down
      simulateKeyDown(ref.current!, "ArrowDown");
      simulateKeyDown(ref.current!, "ArrowDown");
      simulateKeyDown(ref.current!, "ArrowRight");
      expect(screen.getByText("Tool 1")).toBeInTheDocument();

      // Escape back
      simulateKeyDown(ref.current!, "Escape");
      expect(screen.queryByText("Tool 1")).not.toBeInTheDocument();
      expect(screen.getByText("Server A")).toBeInTheDocument();
    });

    it("ArrowLeft no drill-down volta pro flat list", () => {
      const items = makeBrowseItems();
      const ref = createRef<SuggestionListHandle>();
      render(
        <SuggestionList ref={ref} items={items} command={vi.fn()} query="test" />
      );

      simulateKeyDown(ref.current!, "ArrowDown");
      simulateKeyDown(ref.current!, "ArrowDown");
      simulateKeyDown(ref.current!, "ArrowRight");

      const consumed = simulateKeyDown(ref.current!, "ArrowLeft");
      expect(consumed).toBe(true);
      expect(screen.queryByText("Tool 1")).not.toBeInTheDocument();
    });

    it("Enter no drill-down seleciona tool e chama command", () => {
      const items = makeBrowseItems();
      const command = vi.fn();
      const ref = createRef<SuggestionListHandle>();
      render(
        <SuggestionList ref={ref} items={items} command={command} query="test" />
      );

      // Enter drill-down for Server A
      simulateKeyDown(ref.current!, "ArrowDown");
      simulateKeyDown(ref.current!, "ArrowDown");
      simulateKeyDown(ref.current!, "ArrowRight");

      // Select first tool
      simulateKeyDown(ref.current!, "Enter");
      expect(command).toHaveBeenCalledWith(expect.objectContaining({ id: "tool-1" }));
    });

    it("ArrowDown/ArrowUp wrapa no drill-down", () => {
      const items = makeBrowseItems();
      const ref = createRef<SuggestionListHandle>();
      render(
        <SuggestionList ref={ref} items={items} command={vi.fn()} query="test" />
      );

      // Enter drill-down for Server A (2 tools)
      simulateKeyDown(ref.current!, "ArrowDown");
      simulateKeyDown(ref.current!, "ArrowDown");
      simulateKeyDown(ref.current!, "ArrowRight");

      // idx=0 → ArrowDown → idx=1
      simulateKeyDown(ref.current!, "ArrowDown");
      const opts = screen.getAllByRole("option");
      expect(opts[1]).toHaveAttribute("aria-selected", "true");

      // idx=1 → ArrowDown → wrap → idx=0
      simulateKeyDown(ref.current!, "ArrowDown");
      expect(opts[0]).toHaveAttribute("aria-selected", "true");
    });

    it("hover em tool no drill-down muda seleção", () => {
      const items = makeBrowseItems();
      render(<SuggestionList items={items} command={vi.fn()} query="test" />);

      fireEvent.click(screen.getByText("Server A"));

      fireEvent.mouseEnter(screen.getByText("Tool 2"));
      const tool2 = screen.getByText("Tool 2").closest("[role='option']");
      expect(tool2).toHaveAttribute("aria-selected", "true");
    });

    it("drill-down para Server B mostra Tool 3", () => {
      const items = makeBrowseItems();
      const ref = createRef<SuggestionListHandle>();
      render(
        <SuggestionList ref={ref} items={items} command={vi.fn()} query="test" />
      );

      // Navigate to Server B (index: Prompt A=0, Skill X=1, Server A=2, Server B=3)
      simulateKeyDown(ref.current!, "ArrowDown");
      simulateKeyDown(ref.current!, "ArrowDown");
      simulateKeyDown(ref.current!, "ArrowDown");
      simulateKeyDown(ref.current!, "ArrowRight");

      expect(screen.getByText("Server B")).toBeInTheDocument();
      expect(screen.getByText("Tool 3")).toBeInTheDocument();
    });

    it("ArrowRight em non-MCP item não faz nada (retorna false)", () => {
      const items: SuggestionPopupItem[] = [
        makeItem({ id: "sk1", label: "Skill Only", kind: "skill", section: "skills" }),
      ];
      const ref = createRef<SuggestionListHandle>();
      render(<SuggestionList ref={ref} items={items} command={vi.fn()} query="x" />);

      const consumed = simulateKeyDown(ref.current!, "ArrowRight");
      expect(consumed).toBe(false);
    });
  });

  // ─── Non-MCP click ───────────────────────────────────────────────

  it("click em non-MCP item chama command diretamente", () => {
    const items: SuggestionPopupItem[] = [
      makeItem({ id: "sk1", label: "Skill Direct", kind: "skill", section: "skills" }),
    ];
    const command = vi.fn();
    render(<SuggestionList items={items} command={command} query="x" />);

    fireEvent.click(screen.getByText("Skill Direct"));
    expect(command).toHaveBeenCalledWith(expect.objectContaining({ id: "sk1" }));
  });
});
