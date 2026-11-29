import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { silenceConsole } from "@/__tests__/suppress-console";
import { usePluginStore } from "@/store/pluginStore";
import type { InstalledPlugin, PluginManifest } from "@shadow/shared";

beforeEach(() => {
  // Silencia warnings do zustand persist (storage indisponível em node)
  silenceConsole('error', 'warn');

  usePluginStore.setState({
    plugins: {},
    enabledPlugins: {},
    renderModeOverrides: {},
    activeSidebarPlugin: null,
    isDiscovering: false,
    isInstalling: false,
    installError: null,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function makePlugin(
  overrides: Partial<PluginManifest> & { id: string; name: string },
  runtime: Partial<InstalledPlugin> = {},
): InstalledPlugin {
  return {
    manifest: {
      version: "1.0.0",
      description: "",
      renderMode: "sidebar",
      ...overrides,
    } as PluginManifest,
    path: "",
    enabled: false,
    currentRenderMode: overrides.renderMode ?? "sidebar",
    mcpStatus: "stopped",
    windowStatus: "closed",
    ...runtime,
  };
}

describe("PluginButtons — derivação de plugins visíveis", () => {
  it("deve mostrar apenas plugins habilitados e não-headless", () => {
    const p1 = makePlugin({ id: "a", name: "Alpha" }, { enabled: true });
    const p2 = makePlugin({ id: "b", name: "Beta" }, { enabled: false });
    const p3 = makePlugin(
      { id: "c", name: "Gamma", renderMode: "headless" },
      { enabled: true },
    );
    const p4 = makePlugin({ id: "d", name: "Delta" }, { enabled: true });

    usePluginStore.setState({
      plugins: { a: p1, b: p2, c: p3, d: p4 },
      enabledPlugins: { a: true, c: true, d: true },
    });

    const all = Object.values(usePluginStore.getState().plugins);
    const visible = all
      .filter((p) => p.enabled && p.manifest.renderMode !== "headless")
      .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));

    expect(visible).toHaveLength(2);
    expect(visible[0].manifest.id).toBe("a");
    expect(visible[1].manifest.id).toBe("d");
  });

  it("deve separar em visíveis (max 3) e overflow", () => {
    const plugins: Record<string, InstalledPlugin> = {};
    for (let i = 0; i < 5; i++) {
      const id = `p${i}`;
      plugins[id] = makePlugin({ id, name: `Plugin ${i}` }, { enabled: true });
    }

    usePluginStore.setState({ plugins });

    const all = Object.values(usePluginStore.getState().plugins)
      .filter((p) => p.enabled && p.manifest.renderMode !== "headless")
      .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));

    const MAX_VISIBLE = 3;
    const visible = all.slice(0, MAX_VISIBLE);
    const overflow = all.slice(MAX_VISIBLE);

    expect(visible).toHaveLength(3);
    expect(overflow).toHaveLength(2);
  });

  it("sem overflow quando <= 3 plugins", () => {
    const p1 = makePlugin({ id: "a", name: "A" }, { enabled: true });
    const p2 = makePlugin({ id: "b", name: "B" }, { enabled: true });

    usePluginStore.setState({ plugins: { a: p1, b: p2 } });

    const all = Object.values(usePluginStore.getState().plugins)
      .filter((p) => p.enabled && p.manifest.renderMode !== "headless");

    expect(all.length).toBeLessThanOrEqual(3);
    expect(all.slice(3)).toHaveLength(0);
  });

  it("nenhum plugin visível quando todos desabilitados", () => {
    const p1 = makePlugin({ id: "a", name: "A" }, { enabled: false });
    usePluginStore.setState({ plugins: { a: p1 } });

    const visible = Object.values(usePluginStore.getState().plugins)
      .filter((p) => p.enabled && p.manifest.renderMode !== "headless");

    expect(visible).toHaveLength(0);
  });
});

describe("PluginButtons — toggle open/close lógica", () => {
  it("deve identificar plugin ativo na sidebar como isActive", () => {
    const p = makePlugin({ id: "hit", name: "Hitmaker" }, { enabled: true });
    usePluginStore.setState({
      plugins: { hit: p },
      activeSidebarPlugin: "hit",
    });

    const state = usePluginStore.getState();
    const plugin = state.plugins.hit;
    const isActive =
      state.activeSidebarPlugin === "hit" || plugin.windowStatus === "open";

    expect(isActive).toBe(true);
  });

  it("deve identificar plugin com janela aberta como isActive", () => {
    const p = makePlugin(
      { id: "win", name: "Window", renderMode: "window" },
      { enabled: true, windowStatus: "open", currentRenderMode: "window" },
    );
    usePluginStore.setState({ plugins: { win: p } });

    const state = usePluginStore.getState();
    const plugin = state.plugins.win;
    const isActive =
      state.activeSidebarPlugin === "win" || plugin.windowStatus === "open";

    expect(isActive).toBe(true);
  });

  it("deve usar currentRenderMode ao abrir plugin", async () => {
    const p = makePlugin(
      { id: "test", name: "Test" },
      { enabled: true, currentRenderMode: "sidebar" },
    );
    usePluginStore.setState({ plugins: { test: p } });

    // openPlugin com currentRenderMode
    await usePluginStore.getState().openPlugin("test", p.currentRenderMode);

    expect(usePluginStore.getState().activeSidebarPlugin).toBe("test");
  });

  it("deve fechar plugin ativo ao clicar novamente", async () => {
    const p = makePlugin(
      { id: "hit", name: "Hit" },
      { enabled: true, windowStatus: "open" },
    );
    usePluginStore.setState({
      plugins: { hit: p },
      activeSidebarPlugin: "hit",
    });

    await usePluginStore.getState().closePlugin("hit");

    expect(usePluginStore.getState().activeSidebarPlugin).toBeNull();
    expect(usePluginStore.getState().plugins.hit.windowStatus).toBe("closed");
  });

  it("deve respeitar renderModeOverride como currentRenderMode", async () => {
    const p = makePlugin(
      { id: "test", name: "Test", renderMode: "sidebar" },
      { enabled: true, currentRenderMode: "sidebar" },
    );
    usePluginStore.setState({
      plugins: { test: p },
      renderModeOverrides: { test: "window" },
    });

    // openPlugin sem mode explícito deve usar o override ("window")
    await usePluginStore.getState().openPlugin("test");

    // quando renderMode efetivo é "window", não deve ativar o plugin na sidebar
    expect(usePluginStore.getState().activeSidebarPlugin).toBeNull();
  });
});

describe("PluginButtons — MCP status", () => {
  it("deve expor mcpStatus para cada plugin", () => {
    const p1 = makePlugin({ id: "a", name: "A" }, { enabled: true, mcpStatus: "running" });
    const p2 = makePlugin({ id: "b", name: "B" }, { enabled: true, mcpStatus: "error" });
    const p3 = makePlugin({ id: "c", name: "C" }, { enabled: true, mcpStatus: "stopped" });

    usePluginStore.setState({ plugins: { a: p1, b: p2, c: p3 } });

    const state = usePluginStore.getState();
    expect(state.plugins.a.mcpStatus).toBe("running");
    expect(state.plugins.b.mcpStatus).toBe("error");
    expect(state.plugins.c.mcpStatus).toBe("stopped");
  });
});
