import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { silenceConsole } from "@/__tests__/suppress-console";
import { usePluginStore } from "@/store/pluginStore";
import type { InstalledPlugin, PluginManifest } from "@shadow/shared";

// Reset store entre testes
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

describe("PluginMenu — estado do store (lógica)", () => {
  it("deve listar plugins do store", () => {
    const p = makePlugin({ id: "test", name: "Test" });
    usePluginStore.setState({ plugins: { test: p } });

    const { plugins } = usePluginStore.getState();
    expect(Object.keys(plugins)).toHaveLength(1);
    expect(plugins.test.manifest.name).toBe("Test");
  });

  it("deve contar plugins habilitados", () => {
    const p1 = makePlugin({ id: "a", name: "A" }, { enabled: true });
    const p2 = makePlugin({ id: "b", name: "B" }, { enabled: false });
    const p3 = makePlugin({ id: "c", name: "C" }, { enabled: true });

    usePluginStore.setState({
      plugins: { a: p1, b: p2, c: p3 },
      enabledPlugins: { a: true, c: true },
    });

    const enabled = Object.values(usePluginStore.getState().plugins).filter(
      (p) => p.enabled,
    );
    expect(enabled).toHaveLength(2);
  });

  it("deve identificar plugin ativo na sidebar", () => {
    const p = makePlugin({ id: "hit", name: "Hitmaker" }, { enabled: true });
    usePluginStore.setState({
      plugins: { hit: p },
      activeSidebarPlugin: "hit",
    });

    const { activeSidebarPlugin } = usePluginStore.getState();
    expect(activeSidebarPlugin).toBe("hit");
  });

  it("deve retornar null quando nenhum plugin está na sidebar", () => {
    const { activeSidebarPlugin } = usePluginStore.getState();
    expect(activeSidebarPlugin).toBeNull();
  });

  it("deve habilitar plugin via enablePlugin", async () => {
    const p = makePlugin({ id: "test", name: "Test" });
    usePluginStore.setState({ plugins: { test: p } });

    await usePluginStore.getState().enablePlugin("test");

    const { plugins, enabledPlugins } = usePluginStore.getState();
    expect(plugins.test.enabled).toBe(true);
    expect(enabledPlugins.test).toBe(true);
  });

  it("deve desabilitar plugin via disablePlugin", async () => {
    const p = makePlugin({ id: "test", name: "Test" }, { enabled: true });
    usePluginStore.setState({
      plugins: { test: p },
      enabledPlugins: { test: true },
    });

    await usePluginStore.getState().disablePlugin("test");

    const { plugins, enabledPlugins } = usePluginStore.getState();
    expect(plugins.test.enabled).toBe(false);
    expect(enabledPlugins.test).toBe(false);
  });

  it("deve limpar activeSidebarPlugin ao desabilitar plugin ativo", async () => {
    const p = makePlugin({ id: "hit", name: "Hitmaker" }, { enabled: true });
    usePluginStore.setState({
      plugins: { hit: p },
      enabledPlugins: { hit: true },
      activeSidebarPlugin: "hit",
    });

    await usePluginStore.getState().disablePlugin("hit");

    expect(usePluginStore.getState().activeSidebarPlugin).toBeNull();
  });
});

describe("PluginMenu — openPlugin (sidebar / window)", () => {
  it("deve setar activeSidebarPlugin ao abrir em modo sidebar", async () => {
    const p = makePlugin({ id: "test", name: "Test" }, { enabled: true });
    usePluginStore.setState({ plugins: { test: p } });

    await usePluginStore.getState().openPlugin("test", "sidebar");

    expect(usePluginStore.getState().activeSidebarPlugin).toBe("test");
    expect(usePluginStore.getState().plugins.test.windowStatus).toBe("open");
  });

  it("deve abrir em modo window sem setar activeSidebarPlugin", async () => {
    const p = makePlugin(
      { id: "test", name: "Test", renderMode: "window" },
      { enabled: true, currentRenderMode: "window" },
    );
    usePluginStore.setState({ plugins: { test: p } });

    await usePluginStore.getState().openPlugin("test", "window");

    expect(usePluginStore.getState().activeSidebarPlugin).toBeNull();
    expect(usePluginStore.getState().plugins.test.windowStatus).toBe("open");
  });

  it("não deve abrir plugin headless", async () => {
    const p = makePlugin(
      { id: "bg", name: "Background", renderMode: "headless" },
      { enabled: true },
    );
    usePluginStore.setState({ plugins: { bg: p } });

    await usePluginStore.getState().openPlugin("bg");

    expect(usePluginStore.getState().activeSidebarPlugin).toBeNull();
    expect(usePluginStore.getState().plugins.bg.windowStatus).toBe("closed");
  });

  it("deve usar renderModeOverrides quando mode não é explícito", async () => {
    const p = makePlugin(
      { id: "test", name: "Test", renderMode: "sidebar" },
      { enabled: true },
    );
    usePluginStore.setState({
      plugins: { test: p },
      renderModeOverrides: { test: "window" },
    });

    // Chama sem mode explícito — deve usar override "window"
    await usePluginStore.getState().openPlugin("test");

    expect(usePluginStore.getState().activeSidebarPlugin).toBeNull();
    expect(usePluginStore.getState().plugins.test.windowStatus).toBe("open");
  });

  it("mode explícito deve ter prioridade sobre override", async () => {
    const p = makePlugin({ id: "test", name: "Test" }, { enabled: true });
    usePluginStore.setState({
      plugins: { test: p },
      renderModeOverrides: { test: "window" },
    });

    await usePluginStore.getState().openPlugin("test", "sidebar");

    expect(usePluginStore.getState().activeSidebarPlugin).toBe("test");
  });

  it("não deve crashar com plugin inexistente", async () => {
    await usePluginStore.getState().openPlugin("nope", "sidebar");
    expect(usePluginStore.getState().activeSidebarPlugin).toBeNull();
  });
});

describe("PluginMenu — closePlugin", () => {
  it("deve fechar plugin e limpar sidebar", async () => {
    const p = makePlugin({ id: "hit", name: "Hit" }, { enabled: true, windowStatus: "open" });
    usePluginStore.setState({
      plugins: { hit: p },
      activeSidebarPlugin: "hit",
    });

    await usePluginStore.getState().closePlugin("hit");

    expect(usePluginStore.getState().activeSidebarPlugin).toBeNull();
    expect(usePluginStore.getState().plugins.hit.windowStatus).toBe("closed");
  });

  it("não deve limpar sidebar se fechou plugin diferente do ativo", async () => {
    const p1 = makePlugin({ id: "a", name: "A" }, { enabled: true, windowStatus: "open" });
    const p2 = makePlugin({ id: "b", name: "B" }, { enabled: true, windowStatus: "open" });
    usePluginStore.setState({
      plugins: { a: p1, b: p2 },
      activeSidebarPlugin: "a",
    });

    await usePluginStore.getState().closePlugin("b");

    expect(usePluginStore.getState().activeSidebarPlugin).toBe("a");
    expect(usePluginStore.getState().plugins.b.windowStatus).toBe("closed");
  });
});

describe("PluginMenu — switchMode (sidebar ↔ window)", () => {
  it("deve trocar para window e limpar sidebar se era o plugin ativo", () => {
    const p = makePlugin({ id: "hit", name: "Hit" }, { enabled: true });
    usePluginStore.setState({
      plugins: { hit: p },
      activeSidebarPlugin: "hit",
    });

    usePluginStore.getState().switchMode("hit", "window");

    const state = usePluginStore.getState();
    expect(state.activeSidebarPlugin).toBeNull();
    expect(state.renderModeOverrides.hit).toBe("window");
    expect(state.plugins.hit.currentRenderMode).toBe("window");
  });

  it("deve trocar para sidebar e setar como ativo", () => {
    const p = makePlugin(
      { id: "hit", name: "Hit", renderMode: "window" },
      { enabled: true, currentRenderMode: "window" },
    );
    usePluginStore.setState({ plugins: { hit: p } });

    usePluginStore.getState().switchMode("hit", "sidebar");

    const state = usePluginStore.getState();
    expect(state.activeSidebarPlugin).toBe("hit");
    expect(state.renderModeOverrides.hit).toBe("sidebar");
    expect(state.plugins.hit.currentRenderMode).toBe("sidebar");
  });

  it("não deve afetar sidebar de outro plugin ao trocar mode", () => {
    const p1 = makePlugin({ id: "a", name: "A" }, { enabled: true });
    const p2 = makePlugin({ id: "b", name: "B" }, { enabled: true });
    usePluginStore.setState({
      plugins: { a: p1, b: p2 },
      activeSidebarPlugin: "a",
    });

    usePluginStore.getState().switchMode("b", "window");

    // "a" continua como sidebar ativa
    expect(usePluginStore.getState().activeSidebarPlugin).toBe("a");
  });
});

describe("PluginMenu — derivações e hasActive", () => {
  it("hasActive deve ser true quando plugin aberto na sidebar", () => {
    const p = makePlugin({ id: "hit", name: "Hit" }, { enabled: true });
    usePluginStore.setState({ plugins: { hit: p }, activeSidebarPlugin: "hit" });

    const { activeSidebarPlugin } = usePluginStore.getState();
    expect(!!activeSidebarPlugin).toBe(true);
  });

  it("hasActive deve ser true quando plugin aberto como window", () => {
    const p = makePlugin(
      { id: "hit", name: "Hit", renderMode: "window" },
      { enabled: true, currentRenderMode: "window", windowStatus: "open" },
    );
    usePluginStore.setState({ plugins: { hit: p } });

    const plugins = Object.values(usePluginStore.getState().plugins);
    const hasActive = plugins.some((p) => p.windowStatus === "open");
    expect(hasActive).toBe(true);
  });

  it("hasActive deve ser false quando nenhum plugin está aberto", () => {
    const p = makePlugin({ id: "hit", name: "Hit" }, { enabled: true, windowStatus: "closed" });
    usePluginStore.setState({ plugins: { hit: p } });

    const state = usePluginStore.getState();
    const plugins = Object.values(state.plugins);
    const hasActive = !!state.activeSidebarPlugin || plugins.some((p) => p.windowStatus === "open");
    expect(hasActive).toBe(false);
  });
});
