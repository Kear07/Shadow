/**
 * @vitest-environment happy-dom
 *
 * Testes do PluginsTab — cenários de plugin banido remotamente (NITRO-294).
 *
 * Cobre:
 * - Badge "Desabilitado remotamente" quando mcpStatus=banned
 * - Toggle desabilitado (disabled + cursor-not-allowed) quando banned
 * - Badge MCP NÃO aparece quando mcpStatus=banned
 * - Plugin normal NÃO mostra badge de ban
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import React from "react";

// ── Lucide-react stub ─────────────────────────────────────────
// ── Hoisted mutable mock state ────────────────────────────────
const mockPluginStoreState = vi.hoisted(() => ({
  plugins: {} as Record<string, any>,
  isDiscovering: false,
  isInstalling: false,
  installError: null as string | null,
  installProgress: null as number | null,
  installDownloadInfo: null,
  updatingPluginId: null as string | null,
  registry: [] as any[],
  isFetchingRegistry: false,
  discover: vi.fn(),
  fetchRegistry: vi.fn(),
  enablePlugin: vi.fn(),
  disablePlugin: vi.fn(),
  openPlugin: vi.fn(),
  updatePluginSettings: vi.fn(),
  switchMode: vi.fn(),
  installPlugin: vi.fn(),
  removePlugin: vi.fn(),
}));

vi.mock("@/store/pluginStore", () => {
  const storeFn = (selector: (s: typeof mockPluginStoreState) => unknown) =>
    selector(mockPluginStoreState);
  storeFn.getState = () => mockPluginStoreState;
  storeFn.setState = (partial: Partial<typeof mockPluginStoreState>) =>
    Object.assign(mockPluginStoreState, partial);
  return { usePluginStore: storeFn };
});

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

// ── Import component after mocks ────────────────────────────
import { PluginsTab } from "@/components/settings/PluginsTab";

// ── Helpers ─────────────────────────────────────────────────

function makePlugin(id: string, name: string, overrides: Record<string, any> = {}) {
  return {
    manifest: {
      id,
      name,
      version: "1.0.0",
      description: `Description for ${name}`,
      renderMode: "sidebar",
      entry: "index.html",
      ...overrides.manifest,
    },
    path: `/plugins/${id}`,
    enabled: true,
    currentRenderMode: "sidebar",
    mcpStatus: "stopped" as string,
    windowStatus: "closed",
    ...overrides,
  };
}

// ── Setup / Teardown ────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  mockPluginStoreState.plugins = {};
  mockPluginStoreState.isDiscovering = false;
  mockPluginStoreState.isInstalling = false;
  mockPluginStoreState.installError = null;
  mockPluginStoreState.installProgress = null;
  mockPluginStoreState.installDownloadInfo = null;
  mockPluginStoreState.updatingPluginId = null;
  mockPluginStoreState.registry = [];
  mockPluginStoreState.isFetchingRegistry = false;
});

afterEach(() => {
  cleanup();
});

// ── Tests ───────────────────────────────────────────────────

describe("PluginsTab — banned plugin UI (NITRO-294)", () => {
  it("mostra badge 'Desabilitado remotamente' quando mcpStatus=banned", () => {
    mockPluginStoreState.plugins = {
      "banned-plugin": makePlugin("banned-plugin", "Banned Plugin", {
        mcpStatus: "banned",
        enabled: false,
      }),
    };

    render(<PluginsTab />);

    expect(screen.getByText("Desabilitado remotamente")).toBeDefined();
  });

  it("NÃO mostra badge MCP quando mcpStatus=banned", () => {
    mockPluginStoreState.plugins = {
      "banned-plugin": makePlugin("banned-plugin", "Banned Plugin", {
        mcpStatus: "banned",
        enabled: false,
        manifest: { mcp: { entry: "server.js", transport: "http" } },
      }),
    };

    render(<PluginsTab />);

    expect(screen.getByText("Desabilitado remotamente")).toBeDefined();
    // Should NOT show "MCP on" or "MCP ..." or "MCP erro"
    expect(screen.queryByText(/^MCP /)).toBeNull();
  });

  it("toggle está disabled e com cursor-not-allowed quando plugin é banned", () => {
    mockPluginStoreState.plugins = {
      "banned-plugin": makePlugin("banned-plugin", "Banned Plugin", {
        mcpStatus: "banned",
        enabled: false,
      }),
    };

    render(<PluginsTab />);

    // DS Toggle renders <label><input type="checkbox" disabled class="sr-only peer" />...</label>
    const toggleInputs = screen.getAllByRole("checkbox");
    expect(toggleInputs.length).toBeGreaterThan(0);

    const toggleInput = toggleInputs[0];
    expect(toggleInput).toBeDisabled();
    // The parent <label> has cursor-not-allowed when disabled
    const toggleLabel = toggleInput.closest("label")!;
    expect(toggleLabel.className).toContain("cursor-not-allowed");
  });

  it("click no toggle de plugin banned NÃO chama enablePlugin", () => {
    mockPluginStoreState.plugins = {
      "banned-plugin": makePlugin("banned-plugin", "Banned Plugin", {
        mcpStatus: "banned",
        enabled: false,
      }),
    };

    render(<PluginsTab />);

    // DS Toggle renders <label><input type="checkbox" />...</label>
    const toggleInputs = screen.getAllByRole("checkbox");
    fireEvent.click(toggleInputs[0]);

    expect(mockPluginStoreState.enablePlugin).not.toHaveBeenCalled();
    expect(mockPluginStoreState.disablePlugin).not.toHaveBeenCalled();
  });

  it("plugin normal NÃO mostra badge de ban", () => {
    mockPluginStoreState.plugins = {
      "normal-plugin": makePlugin("normal-plugin", "Normal Plugin", {
        mcpStatus: "running",
        enabled: true,
        manifest: { mcp: { entry: "server.js", transport: "http" } },
      }),
    };

    render(<PluginsTab />);

    expect(screen.queryByText("Desabilitado remotamente")).toBeNull();
    expect(screen.getByText("MCP on")).toBeDefined();
  });

  it("plugin stopped NÃO mostra badge de ban nem MCP", () => {
    mockPluginStoreState.plugins = {
      "stopped-plugin": makePlugin("stopped-plugin", "Stopped Plugin", {
        mcpStatus: "stopped",
        enabled: true,
      }),
    };

    render(<PluginsTab />);

    expect(screen.queryByText("Desabilitado remotamente")).toBeNull();
    expect(screen.queryByText(/^MCP /)).toBeNull();
  });
});
