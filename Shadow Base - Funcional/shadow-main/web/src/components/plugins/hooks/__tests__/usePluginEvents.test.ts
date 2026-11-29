import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";

// ─── Mocks ────────────────────────────────────────────────────────────────────

const mockPluginStoreState: Record<string, any> = {
  plugins: {},
  activeSidebarPlugin: null,
};

const mockPluginStoreActions = {
  openPlugin: vi.fn(),
  setActiveSidebarPlugin: vi.fn(),
  setMcpStatus: vi.fn(),
};

vi.mock("@/store/pluginStore", () => ({
  usePluginStore: Object.assign(
    (selector: (s: any) => any) =>
      selector({ ...mockPluginStoreState, ...mockPluginStoreActions }),
    {
      getState: () => ({ ...mockPluginStoreState, ...mockPluginStoreActions }),
    },
  ),
}));

const mockMCPStoreActions = {
  importFromConfig: vi.fn(),
};

vi.mock("@/store/mcpStore", () => ({
  useMCPStore: Object.assign(
    (selector: (s: any) => any) => selector(mockMCPStoreActions),
    { getState: () => mockMCPStoreActions },
  ),
}));

vi.mock("@/lib/ghost-url", () => ({
  GHOST_URL: "http://localhost:4070",
}));

import { usePluginEvents } from "../usePluginEvents";

// ─── Helpers ──────────────────────────────────────────────────────────────────

class MockEventSource {
  _listeners: Record<string, ((...args: unknown[]) => void)[]> = {};
  close = vi.fn();
  onerror: any = null;

  constructor(public url: string) {}

  addEventListener = vi.fn((event: string, cb: (...args: unknown[]) => void) => {
    if (!this._listeners[event]) this._listeners[event] = [];
    this._listeners[event].push(cb);
  });

  _fire(event: string, data: any) {
    for (const cb of this._listeners[event] || []) cb(data);
  }
}

// ─── Testes ───────────────────────────────────────────────────────────────────

describe("usePluginEvents", () => {
  let originalElectronAPI: any;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    originalElectronAPI = (window as any).electronAPI;
    delete (window as any).electronAPI;
    mockPluginStoreState.plugins = {};
    mockPluginStoreState.activeSidebarPlugin = null;
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalElectronAPI) {
      (window as any).electronAPI = originalElectronAPI;
    } else {
      delete (window as any).electronAPI;
    }
  });

  // ── Web path: EventSource per enabled plugin ──

  it("deve criar EventSource para cada plugin habilitado (web path)", () => {
    const instances: MockEventSource[] = [];
    const OrigEventSource = globalThis.EventSource;
    globalThis.EventSource = class extends MockEventSource {
      constructor(url: string) {
        super(url);
        instances.push(this);
      }
    } as any;

    mockPluginStoreState.plugins = {
      "plugin-a": { enabled: true, manifest: { id: "plugin-a", renderMode: "sidebar" } },
      "plugin-b": { enabled: true, manifest: { id: "plugin-b", renderMode: "sidebar" } },
      "plugin-c": { enabled: false, manifest: { id: "plugin-c", renderMode: "sidebar" } },
      "plugin-d": { enabled: true, manifest: { id: "plugin-d", renderMode: "headless" } },
    };

    const setSidebarData = vi.fn();
    const { unmount } = renderHook(() =>
      usePluginEvents({ setSidebarData }),
    );

    // Apenas plugin-a e plugin-b (enabled + não headless)
    expect(instances.length).toBe(2);
    expect(instances[0].url).toBe("http://localhost:4070/plugins/plugin-a/events");
    expect(instances[1].url).toBe("http://localhost:4070/plugins/plugin-b/events");

    unmount();
    // Deve fechar os EventSources no cleanup
    for (const es of instances) {
      expect(es.close).toHaveBeenCalled();
    }

    globalThis.EventSource = OrigEventSource;
  });

  it("deve abrir plugin no sidebar ao receber preview-ready via SSE (web path)", () => {
    const instances: MockEventSource[] = [];
    const OrigEventSource = globalThis.EventSource;
    globalThis.EventSource = class extends MockEventSource {
      constructor(url: string) {
        super(url);
        instances.push(this);
      }
    } as any;

    mockPluginStoreState.plugins = {
      "plugin-x": { enabled: true, manifest: { id: "plugin-x", renderMode: "sidebar" } },
    };
    mockPluginStoreState.activeSidebarPlugin = null;

    const setSidebarData = vi.fn();
    renderHook(() => usePluginEvents({ setSidebarData }));

    const dispatchSpy = vi.spyOn(window, "dispatchEvent");

    // Disparar evento SSE com preview-ready
    instances[0]._fire("plugin-event", {
      data: JSON.stringify({ event: "preview-ready", data: {} }),
    });

    expect(mockPluginStoreActions.openPlugin).toHaveBeenCalledWith("plugin-x", "sidebar");
    expect(dispatchSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "shadow:plugin-sse",
      }),
    );

    dispatchSpy.mockRestore();
    globalThis.EventSource = OrigEventSource;
  });

  it("não deve abrir plugin se já é o ativo (web path)", () => {
    const instances: MockEventSource[] = [];
    const OrigEventSource = globalThis.EventSource;
    globalThis.EventSource = class extends MockEventSource {
      constructor(url: string) {
        super(url);
        instances.push(this);
      }
    } as any;

    mockPluginStoreState.plugins = {
      "plugin-x": { enabled: true, manifest: { id: "plugin-x", renderMode: "sidebar" } },
    };
    mockPluginStoreState.activeSidebarPlugin = "plugin-x";

    const setSidebarData = vi.fn();
    renderHook(() => usePluginEvents({ setSidebarData }));

    instances[0]._fire("plugin-event", {
      data: JSON.stringify({ event: "preview-ready" }),
    });

    expect(mockPluginStoreActions.openPlugin).not.toHaveBeenCalled();

    globalThis.EventSource = OrigEventSource;
  });

  it("deve logar warning no SSE parse error (web path)", () => {
    const instances: MockEventSource[] = [];
    const OrigEventSource = globalThis.EventSource;
    globalThis.EventSource = class extends MockEventSource {
      constructor(url: string) {
        super(url);
        instances.push(this);
      }
    } as any;

    mockPluginStoreState.plugins = {
      "plugin-x": { enabled: true, manifest: { id: "plugin-x", renderMode: "sidebar" } },
    };

    const setSidebarData = vi.fn();
    renderHook(() => usePluginEvents({ setSidebarData }));

    // JSON inválido
    instances[0]._fire("plugin-event", { data: "NOT-JSON{{{" });

    expect(console.warn).toHaveBeenCalledWith(
      "[PluginSidebar] SSE parse error:",
      expect.any(Error),
    );

    globalThis.EventSource = OrigEventSource;
  });

  it("não deve criar EventSources quando não há plugins habilitados (web path)", () => {
    const instances: MockEventSource[] = [];
    const OrigEventSource = globalThis.EventSource;
    globalThis.EventSource = class extends MockEventSource {
      constructor(url: string) {
        super(url);
        instances.push(this);
      }
    } as any;

    mockPluginStoreState.plugins = {};

    const setSidebarData = vi.fn();
    renderHook(() => usePluginEvents({ setSidebarData }));

    expect(instances.length).toBe(0);

    globalThis.EventSource = OrigEventSource;
  });

  // ── Electron path ──

  it("deve registrar onPluginEvent no path Electron", () => {
    const unsubMock = vi.fn();
    let capturedCallback: any;

    (window as any).electronAPI = {
      onPluginEvent: (cb: any) => {
        capturedCallback = cb;
        return unsubMock;
      },
      onPluginOpenSidebar: null,
      onPluginCloseSidebar: null,
      onPluginToggleSidebar: null,
      onPluginMcpStatus: null,
      onPluginWindowClosed: null,
      onPluginMessage: null,
    };

    const setSidebarData = vi.fn();
    const dispatchSpy = vi.spyOn(window, "dispatchEvent");

    renderHook(() => usePluginEvents({ setSidebarData }));

    // Simular preview-ready event
    capturedCallback("plugin-a", {
      event: "preview-ready",
      data: {},
      timestamp: "2026-01-01",
    });

    expect(mockPluginStoreActions.openPlugin).toHaveBeenCalledWith("plugin-a", "sidebar");
    expect(dispatchSpy).toHaveBeenCalledWith(
      expect.objectContaining({ type: "shadow:plugin-sse" }),
    );

    dispatchSpy.mockRestore();
  });

  // ── IPC handlers: open/close/toggle sidebar ──

  it("deve chamar setSidebarData ao receber onPluginOpenSidebar", () => {
    const setSidebarData = vi.fn();

    let openCb: any;
    (window as any).electronAPI = {
      onPluginOpenSidebar: (cb: any) => { openCb = cb; return vi.fn(); },
      onPluginCloseSidebar: null,
      onPluginToggleSidebar: null,
      onPluginMcpStatus: null,
      onPluginWindowClosed: null,
      onPluginMessage: null,
    };

    renderHook(() => usePluginEvents({ setSidebarData }));

    const data = { pluginId: "p1", entryUrl: "url", pluginDir: "dir" };
    openCb(data);

    expect(setSidebarData).toHaveBeenCalledWith(data);
    expect(mockPluginStoreActions.setActiveSidebarPlugin).toHaveBeenCalledWith("p1");
  });

  it("deve limpar sidebarData ao receber onPluginCloseSidebar para o plugin ativo", () => {
    const setSidebarData = vi.fn();

    let closeCb: any;
    (window as any).electronAPI = {
      onPluginOpenSidebar: null,
      onPluginCloseSidebar: (cb: any) => { closeCb = cb; return vi.fn(); },
      onPluginToggleSidebar: null,
      onPluginMcpStatus: null,
      onPluginWindowClosed: null,
      onPluginMessage: null,
    };

    renderHook(() => usePluginEvents({ setSidebarData }));

    closeCb("p1");

    expect(setSidebarData).toHaveBeenCalledWith(expect.any(Function));
    // Testar a função passada ao setSidebarData
    const fn = setSidebarData.mock.calls[0][0];
    expect(fn({ pluginId: "p1" })).toBeNull();
    expect(fn({ pluginId: "other" })).toEqual({ pluginId: "other" });
  });

  it("deve toggle sidebarData ao receber onPluginToggleSidebar", () => {
    const setSidebarData = vi.fn();

    let toggleCb: any;
    (window as any).electronAPI = {
      onPluginOpenSidebar: null,
      onPluginCloseSidebar: null,
      onPluginToggleSidebar: (cb: any) => { toggleCb = cb; return vi.fn(); },
      onPluginMcpStatus: null,
      onPluginWindowClosed: null,
      onPluginMessage: null,
    };

    renderHook(() => usePluginEvents({ setSidebarData }));

    toggleCb("p1");

    expect(setSidebarData).toHaveBeenCalledWith(expect.any(Function));
    const fn = setSidebarData.mock.calls[0][0];
    expect(fn({ pluginId: "p1" })).toBeNull();
    expect(fn({ pluginId: "other" })).toEqual({ pluginId: "other" });
  });

  // ── mcpStatus handler ──

  it("deve chamar setMcpStatus e importFromConfig ao receber onPluginMcpStatus running", () => {
    const setSidebarData = vi.fn();

    let mcpCb: any;
    (window as any).electronAPI = {
      onPluginOpenSidebar: null,
      onPluginCloseSidebar: null,
      onPluginToggleSidebar: null,
      onPluginMcpStatus: (cb: any) => { mcpCb = cb; return vi.fn(); },
      onPluginWindowClosed: null,
      onPluginMessage: null,
    };

    renderHook(() => usePluginEvents({ setSidebarData }));

    mcpCb("plugin-a", "running");

    expect(mockPluginStoreActions.setMcpStatus).toHaveBeenCalledWith("plugin-a", "running");

    // importFromConfig chamado após setTimeout de 500ms
    vi.advanceTimersByTime(500);
    expect(mockMCPStoreActions.importFromConfig).toHaveBeenCalled();
  });

  it("deve chamar setMcpStatus stopped ao receber onPluginWindowClosed", () => {
    const setSidebarData = vi.fn();

    let closedCb: any;
    (window as any).electronAPI = {
      onPluginOpenSidebar: null,
      onPluginCloseSidebar: null,
      onPluginToggleSidebar: null,
      onPluginMcpStatus: null,
      onPluginWindowClosed: (cb: any) => { closedCb = cb; return vi.fn(); },
      onPluginMessage: null,
    };

    renderHook(() => usePluginEvents({ setSidebarData }));

    closedCb("plugin-b");

    expect(mockPluginStoreActions.setMcpStatus).toHaveBeenCalledWith("plugin-b", "stopped");
  });

  // ── Cleanup ──

  it("deve chamar todas as funções de cleanup no unmount (Electron)", () => {
    const unsubs = {
      onPluginOpenSidebar: vi.fn(),
      onPluginCloseSidebar: vi.fn(),
      onPluginToggleSidebar: vi.fn(),
      onPluginMcpStatus: vi.fn(),
      onPluginWindowClosed: vi.fn(),
      onPluginMessage: vi.fn(),
    };

    (window as any).electronAPI = {
      onPluginEvent: null,
      onPluginOpenSidebar: () => unsubs.onPluginOpenSidebar,
      onPluginCloseSidebar: () => unsubs.onPluginCloseSidebar,
      onPluginToggleSidebar: () => unsubs.onPluginToggleSidebar,
      onPluginMcpStatus: () => unsubs.onPluginMcpStatus,
      onPluginWindowClosed: () => unsubs.onPluginWindowClosed,
      onPluginMessage: () => unsubs.onPluginMessage,
    };

    const setSidebarData = vi.fn();
    const { unmount } = renderHook(() => usePluginEvents({ setSidebarData }));

    unmount();

    for (const unsub of Object.values(unsubs)) {
      expect(unsub).toHaveBeenCalled();
    }
  });
});
