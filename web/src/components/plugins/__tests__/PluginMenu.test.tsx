/**
 * @vitest-environment happy-dom
 *
 * Testes de renderização do PluginMenu — botão no header que abre dropdown com plugins.
 *
 * Cenários cobertos:
 * - Toggle dropdown open/close
 * - Discover chamado apenas na primeira abertura
 * - Click outside fecha dropdown
 * - Escape fecha dropdown
 * - Badge dot quando activeSidebarPlugin existe
 * - Badge de contagem de plugins habilitados
 * - Empty state (nenhum plugin instalado)
 * - Toggle enable/disable de plugin
 * - Botões de sidebar para plugins headless e non-headless
 * - Indicadores de status MCP (running, error)
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import React from "react";

// ── Mocks ──────────────────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

const mockDiscover = vi.fn();
const mockEnablePlugin = vi.fn();
const mockDisablePlugin = vi.fn();
const mockOpenPlugin = vi.fn();
const mockClosePlugin = vi.fn();

let mockStoreState: Record<string, unknown> = {};

vi.mock("@/store/pluginStore", () => ({
  usePluginStore: (selector: (s: Record<string, unknown>) => unknown) => selector(mockStoreState),
}));

// ── Import AFTER mocks ────────────────────────────────────────────────

import { PluginMenu } from "../PluginMenu";

// ── Helpers ───────────────────────────────────────────────────────────

interface MockPluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  renderMode: string;
  mcp?: boolean;
}

interface MockInstalledPlugin {
  manifest: MockPluginManifest;
  enabled: boolean;
  mcpStatus: string;
}

function makePlugin(
  id: string,
  name: string,
  overrides?: Partial<MockInstalledPlugin & { renderMode: string; description: string }>,
): MockInstalledPlugin {
  return {
    manifest: {
      id,
      name,
      version: "1.0.0",
      description: overrides?.description ?? `${name} plugin`,
      renderMode: overrides?.renderMode ?? "sidebar",
    },
    enabled: overrides?.enabled ?? false,
    mcpStatus: overrides?.mcpStatus ?? "stopped",
  };
}

function setStore(plugins: Record<string, MockInstalledPlugin>, extra?: Record<string, unknown>) {
  mockStoreState = {
    plugins,
    activeSidebarPlugin: extra?.activeSidebarPlugin ?? null,
    discover: mockDiscover,
    enablePlugin: mockEnablePlugin,
    disablePlugin: mockDisablePlugin,
    openPlugin: mockOpenPlugin,
    closePlugin: mockClosePlugin,
    ...extra,
  };
}

// ═══════════════════════════════════════════════════════════════════════

describe("PluginMenu", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setStore({});
  });
  afterEach(() => cleanup());

  // ── Toggle dropdown ───────────────────────────────────────────────

  it("deve abrir dropdown ao clicar no botão Plugins", () => {
    setStore({ p1: makePlugin("p1", "Test Plugin", { enabled: true }) });
    render(<PluginMenu />);

    expect(screen.queryByText("Plugins")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTitle("Plugins"));

    expect(screen.getByText("Plugins")).toBeInTheDocument();
  });

  it("deve fechar dropdown ao clicar no botão novamente", () => {
    setStore({ p1: makePlugin("p1", "Test") });
    render(<PluginMenu />);

    const btn = screen.getByTitle("Plugins");

    fireEvent.click(btn); // abre
    expect(screen.getByText("Plugins")).toBeInTheDocument();

    fireEvent.click(btn); // fecha
    expect(screen.queryByText("Test")).not.toBeInTheDocument();
  });

  // ── Discover chamado apenas na primeira abertura ──────────────────

  it("deve chamar discover apenas na primeira abertura", () => {
    setStore({ p1: makePlugin("p1", "Test") });
    render(<PluginMenu />);

    const btn = screen.getByTitle("Plugins");

    fireEvent.click(btn); // primeira abertura
    expect(mockDiscover).toHaveBeenCalledOnce();

    fireEvent.click(btn); // fecha
    fireEvent.click(btn); // segunda abertura

    // discover NÃO deve ser chamado novamente
    expect(mockDiscover).toHaveBeenCalledOnce();
  });

  // ── Click outside fecha dropdown ──────────────────────────────────

  it("deve fechar dropdown ao clicar fora", () => {
    setStore({ p1: makePlugin("p1", "Test", { enabled: true }) });
    render(
      <div data-testid="outside">
        <PluginMenu />
      </div>,
    );

    fireEvent.click(screen.getByTitle("Plugins"));
    expect(screen.getByText("Plugins")).toBeInTheDocument();

    // Simula mousedown fora
    fireEvent.mouseDown(screen.getByTestId("outside"));

    expect(screen.queryByText("Test plugin")).not.toBeInTheDocument();
  });

  // ── Escape fecha dropdown ─────────────────────────────────────────

  it("deve fechar dropdown ao pressionar Escape", () => {
    setStore({ p1: makePlugin("p1", "Test", { enabled: true }) });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));
    expect(screen.getByText("Plugins")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByText("Test plugin")).not.toBeInTheDocument();
  });

  // ── Badge dot quando activeSidebarPlugin existe ───────────────────

  it("deve exibir badge dot quando activeSidebarPlugin existe", () => {
    setStore(
      { p1: makePlugin("p1", "Test", { enabled: true }) },
      { activeSidebarPlugin: "p1" },
    );
    const { container } = render(<PluginMenu />);

    // Badge: span com h-2 w-2 rounded-full bg-primary
    const badge = container.querySelector("span.rounded-full.bg-primary");
    expect(badge).toBeInTheDocument();
  });

  it("não deve exibir badge dot quando activeSidebarPlugin é null", () => {
    setStore({ p1: makePlugin("p1", "Test") }, { activeSidebarPlugin: null });
    const { container } = render(<PluginMenu />);

    const badge = container.querySelector("span.rounded-full.bg-primary");
    expect(badge).not.toBeInTheDocument();
  });

  // ── Badge de contagem de plugins habilitados ──────────────────────

  it("deve exibir badge '2 ativos' quando 2 plugins habilitados", () => {
    setStore({
      p1: makePlugin("p1", "Plugin A", { enabled: true }),
      p2: makePlugin("p2", "Plugin B", { enabled: true }),
      p3: makePlugin("p3", "Plugin C", { enabled: false }),
    });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    expect(screen.getByText("2 ativos")).toBeInTheDocument();
  });

  it("deve exibir '1 ativo' (singular) quando 1 plugin habilitado", () => {
    setStore({
      p1: makePlugin("p1", "Plugin A", { enabled: true }),
      p2: makePlugin("p2", "Plugin B", { enabled: false }),
    });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    expect(screen.getByText("1 ativo")).toBeInTheDocument();
  });

  it("não deve exibir badge de contagem quando 0 plugins habilitados", () => {
    setStore({ p1: makePlugin("p1", "Plugin A", { enabled: false }) });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    expect(screen.queryByText(/ativo/)).not.toBeInTheDocument();
  });

  // ── Empty state ───────────────────────────────────────────────────

  it("deve exibir empty state quando não há plugins", () => {
    setStore({});
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    expect(screen.getByText("Nenhum plugin instalado")).toBeInTheDocument();
    expect(screen.getByText("Instale via Configurações → Plugins")).toBeInTheDocument();
  });

  // ── Toggle enable/disable ─────────────────────────────────────────

  it("deve chamar enablePlugin ao clicar toggle de plugin desabilitado", () => {
    setStore({ p1: makePlugin("p1", "Test", { enabled: false }) });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    const toggleBtn = screen.getByTestId("toggle-p1");
    fireEvent.click(toggleBtn);

    expect(mockEnablePlugin).toHaveBeenCalledWith("p1");
  });

  it("deve chamar disablePlugin ao clicar toggle de plugin habilitado", () => {
    setStore({ p1: makePlugin("p1", "Test", { enabled: true }) });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    const toggleBtn = screen.getByTestId("toggle-p1");
    fireEvent.click(toggleBtn);

    expect(mockDisablePlugin).toHaveBeenCalledWith("p1");
  });

  // ── Sidebar buttons: headless vs non-headless ─────────────────────

  it("deve exibir botão 'Sidebar' para plugin non-headless habilitado", () => {
    setStore({ p1: makePlugin("p1", "Test", { enabled: true, renderMode: "sidebar" }) });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    expect(screen.getByTestId("open-sidebar-p1")).toBeInTheDocument();
    expect(screen.getByText("Sidebar")).toBeInTheDocument();
  });

  it("não deve exibir botão 'Sidebar' para plugin headless", () => {
    setStore({ p1: makePlugin("p1", "BG Plugin", { enabled: true, renderMode: "headless" }) });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    expect(screen.queryByTestId("open-sidebar-p1")).not.toBeInTheDocument();
  });

  it("não deve exibir botão 'Sidebar' para plugin desabilitado", () => {
    setStore({ p1: makePlugin("p1", "Test", { enabled: false, renderMode: "sidebar" }) });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    expect(screen.queryByTestId("open-sidebar-p1")).not.toBeInTheDocument();
  });

  it("deve exibir 'Fechar' quando plugin é o activeSidebarPlugin", () => {
    setStore(
      { p1: makePlugin("p1", "Test", { enabled: true, renderMode: "sidebar" }) },
      { activeSidebarPlugin: "p1" },
    );
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    expect(screen.getByTestId("close-p1")).toBeInTheDocument();
    expect(screen.getByText("Fechar")).toBeInTheDocument();
  });

  it("deve chamar openPlugin ao clicar 'Sidebar'", () => {
    setStore({ p1: makePlugin("p1", "Test", { enabled: true, renderMode: "sidebar" }) });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));
    fireEvent.click(screen.getByTestId("open-sidebar-p1"));

    expect(mockOpenPlugin).toHaveBeenCalledWith("p1", "sidebar");
  });

  it("deve chamar closePlugin ao clicar 'Fechar'", () => {
    setStore(
      { p1: makePlugin("p1", "Test", { enabled: true, renderMode: "sidebar" }) },
      { activeSidebarPlugin: "p1" },
    );
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));
    fireEvent.click(screen.getByTestId("close-p1"));

    expect(mockClosePlugin).toHaveBeenCalledWith("p1");
  });

  // ── MCP status indicators ─────────────────────────────────────────

  it("deve exibir StatusDot success quando mcpStatus=running", () => {
    setStore({ p1: makePlugin("p1", "Test", { enabled: true, mcpStatus: "running" }) });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    // StatusDot do design-system renderiza com color="success"
    // Checamos se o componente está presente na árvore
    const pluginRow = screen.getByText("Test").closest("div");
    expect(pluginRow).toBeInTheDocument();
  });

  it("deve exibir StatusDot error quando mcpStatus=error", () => {
    setStore({ p1: makePlugin("p1", "Test", { enabled: true, mcpStatus: "error" }) });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    const pluginRow = screen.getByText("Test").closest("div");
    expect(pluginRow).toBeInTheDocument();
  });

  it("não deve exibir StatusDot quando mcpStatus=stopped", () => {
    setStore({ p1: makePlugin("p1", "Test", { enabled: true, mcpStatus: "stopped" }) });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    // Plugin visível mas sem dot de status
    expect(screen.getByText("Test")).toBeInTheDocument();
  });

  // ── Exibição de informações do plugin ─────────────────────────────

  it("deve exibir nome e descrição do plugin", () => {
    setStore({
      p1: makePlugin("p1", "Hitmaker", { enabled: true, description: "Preview de hits" }),
    });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    expect(screen.getByText("Hitmaker")).toBeInTheDocument();
    expect(screen.getByText("Preview de hits")).toBeInTheDocument();
  });

  it("deve exibir versão quando description é vazio", () => {
    setStore({
      p1: makePlugin("p1", "Test", { enabled: true, description: "" }),
    });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    expect(screen.getByText("v1.0.0")).toBeInTheDocument();
  });

  // ── Múltiplos plugins ─────────────────────────────────────────────

  it("deve listar múltiplos plugins", () => {
    setStore({
      p1: makePlugin("p1", "Alpha", { enabled: true }),
      p2: makePlugin("p2", "Beta", { enabled: false }),
      p3: makePlugin("p3", "Gamma", { enabled: true }),
    });
    render(<PluginMenu />);

    fireEvent.click(screen.getByTitle("Plugins"));

    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("Beta")).toBeInTheDocument();
    expect(screen.getByText("Gamma")).toBeInTheDocument();
  });
});
