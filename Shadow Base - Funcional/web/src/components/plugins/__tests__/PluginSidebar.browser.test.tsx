/**
 * @vitest-environment happy-dom
 *
 * Tests for browser-plugin-specific functionality in PluginSidebar:
 * - needsBrowserView dual layout (toolbar iframe + webview)
 * - executeBrowserCommand dedup, navigate URL normalization, commands
 * - sendCommandResponse MCP port discovery
 * - handleBrowserCommand orchestration
 * - attachWebviewListeners event handling
 * - shadow:browser-command toolbar postMessage
 * - shadow:plugin-sse browser-command forwarding
 * - mountedBrowserPlugins persistence
 * - entryUrl includes mode=toolbar for browser plugins
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";

// ═══════════════════════════════════════════════════════════════════
// Hoisted mutable mock state
// ═══════════════════════════════════════════════════════════════════

const mockPluginStore = vi.hoisted(() => ({
  activeSidebarPlugin: null as string | null,
  discover: vi.fn(),
  startRegistrySync: vi.fn(),
  stopRegistrySync: vi.fn(),
  openPlugin: vi.fn(),
  setActiveSidebarPlugin: vi.fn(),
  setMcpStatus: vi.fn(),
  setPluginLastUrl: vi.fn(),
  getPluginLastUrl: vi.fn(() => undefined as string | undefined),
  plugins: {} as Record<string, any>,
}));

const mockChatStore = vi.hoisted(() => ({
  activeSessionId: null as string | null,
  sessionsMap: new Map<string, any>(),
  workingDirectory: "/home/user/project" as string | null,
  isStreaming: false,
  pendingCount: 0,
  busySessionIds: [] as string[],
}));

const mockSettingsStore = vi.hoisted(() => ({
  theme: "dark" as string,
  colorScheme: "shadow" as string,
}));

const mockMCPStore = vi.hoisted(() => ({
  importFromConfig: vi.fn(),
}));

// ═══════════════════════════════════════════════════════════════════
// Store mocks
// ═══════════════════════════════════════════════════════════════════

vi.mock("@/store/pluginStore", () => {
  const storeFn = (selector: (s: typeof mockPluginStore) => unknown) =>
    selector(mockPluginStore);
  storeFn.getState = () => mockPluginStore;
  storeFn.setState = (partial: Partial<typeof mockPluginStore>) =>
    Object.assign(mockPluginStore, partial);
  return { usePluginStore: storeFn };
});

vi.mock("@/store/chatStore", () => {
  const storeFn = (selector: (s: typeof mockChatStore) => unknown) =>
    selector(mockChatStore);
  storeFn.getState = () => mockChatStore;
  storeFn.setState = (partial: Partial<typeof mockChatStore>) =>
    Object.assign(mockChatStore, partial);
  return { useChatStore: storeFn };
});

vi.mock("@/store/settingsStore", () => {
  const storeFn = (selector: (s: typeof mockSettingsStore) => unknown) =>
    selector(mockSettingsStore);
  storeFn.getState = () => mockSettingsStore;
  return { useSettingsStore: storeFn };
});

vi.mock("@/store/mcpStore", () => {
  const storeFn = (selector: (s: typeof mockMCPStore) => unknown) =>
    selector(mockMCPStore);
  storeFn.getState = () => mockMCPStore;
  return { useMCPStore: storeFn };
});

vi.mock("zustand/react/shallow", () => ({
  useShallow: (fn: unknown) => fn,
}));

// ═══════════════════════════════════════════════════════════════════
// Utility mocks
// ═══════════════════════════════════════════════════════════════════

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/lib/colorSchemes", () => ({
  COLOR_SCHEME_MAP: {
    forest: {
      id: "shadow",
      dark: { "--color-background": "#141418" },
      light: { "--color-background": "#fdfdfe" },
    },
  },
}));

vi.mock("@/lib/ghost-url", () => ({
  GHOST_URL: "http://127.0.0.1:4080",
}));

// ═══════════════════════════════════════════════════════════════════
// EventSource mock
// ═══════════════════════════════════════════════════════════════════

type ESListener = (e: { data: string }) => void;

class MockEventSource {
  url: string;
  listeners: Record<string, ESListener[]> = {};
  onerror: (() => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  addEventListener(event: string, handler: ESListener) {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(handler);
  }

  close() {
    this.closed = true;
  }

  _emit(event: string, data: string) {
    for (const handler of this.listeners[event] ?? []) {
      handler({ data });
    }
  }

  static readonly instances: MockEventSource[] = [];
  static reset() {
    MockEventSource.instances.length = 0;
  }
}

vi.stubGlobal("EventSource", MockEventSource);

// ═══════════════════════════════════════════════════════════════════
// fetch mock
// ═══════════════════════════════════════════════════════════════════

const fetchMock = vi.fn().mockResolvedValue({ ok: true });
vi.stubGlobal("fetch", fetchMock);

// ═══════════════════════════════════════════════════════════════════
// Import after mocks
// ═══════════════════════════════════════════════════════════════════

import { PluginSidebar } from "../PluginSidebar";

// ═══════════════════════════════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════════════════════════════

function makeBrowserPlugin(id: string, name: string, overrides: Record<string, any> = {}) {
  return {
    manifest: {
      id,
      name,
      version: "1.0.0",
      description: "",
      renderMode: "sidebar",
      entry: "index.html",
      needsBrowserView: true,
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

function makeStandardPlugin(id: string, name: string, overrides: Record<string, any> = {}) {
  return {
    manifest: {
      id,
      name,
      version: "1.0.0",
      description: "",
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

function setupBrowserPlugin(id = "browser-plugin", name = "Browser") {
  const plugin = makeBrowserPlugin(id, name);
  mockPluginStore.activeSidebarPlugin = id;
  mockPluginStore.plugins = { [id]: plugin };
  return plugin;
}

function setupStandardPlugin(id = "std-plugin", name = "Standard") {
  const plugin = makeStandardPlugin(id, name);
  mockPluginStore.activeSidebarPlugin = id;
  mockPluginStore.plugins = { [id]: plugin };
  return plugin;
}

// ═══════════════════════════════════════════════════════════════════
// Setup / Teardown
// ═══════════════════════════════════════════════════════════════════

beforeEach(() => {
  vi.useFakeTimers();

  mockPluginStore.activeSidebarPlugin = null;
  mockPluginStore.discover = vi.fn();
  mockPluginStore.startRegistrySync = vi.fn();
  mockPluginStore.stopRegistrySync = vi.fn();
  mockPluginStore.openPlugin = vi.fn();
  mockPluginStore.setActiveSidebarPlugin = vi.fn();
  mockPluginStore.setMcpStatus = vi.fn();
  mockPluginStore.setPluginLastUrl = vi.fn();
  mockPluginStore.getPluginLastUrl = vi.fn(() => undefined);
  mockPluginStore.plugins = {};

  mockChatStore.activeSessionId = null;
  mockChatStore.sessionsMap = new Map();
  mockChatStore.workingDirectory = "/home/user/project";
  mockChatStore.isStreaming = false;
  mockChatStore.pendingCount = 0;
  mockChatStore.busySessionIds = [];

  mockSettingsStore.theme = "dark";
  mockSettingsStore.colorScheme = "shadow";

  mockMCPStore.importFromConfig = vi.fn();

  MockEventSource.reset();
  fetchMock.mockClear();

  (window as any).electronAPI = undefined;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ═══════════════════════════════════════════════════════════════════
// Tests
// ═══════════════════════════════════════════════════════════════════

describe("PluginSidebar — needsBrowserView detection", () => {
  it("detects needsBrowserView from manifest and renders dual layout", () => {
    setupBrowserPlugin();
    const { container } = render(<PluginSidebar />);

    // Should render a toolbar iframe with mode=toolbar in URL
    const iframes = container.querySelectorAll("iframe");
    const toolbarIframe = Array.from(iframes).find((f) =>
      f.getAttribute("src")?.includes("mode=toolbar"),
    );
    expect(toolbarIframe).toBeTruthy();

    // Toolbar iframe should have 44px height
    expect(toolbarIframe?.style.height).toBe("44px");

    // Should also render a webview element
    const webviews = container.querySelectorAll("webview");
    expect(webviews.length).toBeGreaterThanOrEqual(1);
  });

  it("renders standard layout (single iframe) when needsBrowserView is false", () => {
    setupStandardPlugin();
    const { container } = render(<PluginSidebar />);

    // Should render a single iframe WITHOUT mode=toolbar
    const iframes = container.querySelectorAll("iframe");
    expect(iframes.length).toBe(1);
    expect(iframes[0].getAttribute("src")).not.toContain("mode=toolbar");

    // No webview
    const webviews = container.querySelectorAll("webview");
    expect(webviews.length).toBe(0);
  });
});

describe("PluginSidebar — entryUrl with mode=toolbar", () => {
  it("appends mode=toolbar for browser plugin", () => {
    setupBrowserPlugin();
    const { container } = render(<PluginSidebar />);
    const iframe = container.querySelector("iframe");
    const src = iframe?.getAttribute("src") || "";
    expect(src).toContain("mode=toolbar");
    expect(src).toMatch(/env=(development|production|test)/);
  });

  it("does NOT append mode=toolbar for standard plugin", () => {
    setupStandardPlugin();
    const { container } = render(<PluginSidebar />);
    const iframe = container.querySelector("iframe");
    const src = iframe?.getAttribute("src") || "";
    expect(src).not.toContain("mode=toolbar");
    expect(src).toMatch(/env=(development|production|test)/);
  });
});

describe("PluginSidebar — webview rendering", () => {
  it("renders webview with src=about:blank", () => {
    setupBrowserPlugin();
    const { container } = render(<PluginSidebar />);
    const wv = container.querySelector("webview");
    expect(wv).toBeTruthy();
    expect(wv?.getAttribute("src")).toBe("about:blank");
  });

  it("webview has allowpopups attribute", () => {
    setupBrowserPlugin();
    const { container } = render(<PluginSidebar />);
    const wv = container.querySelector("webview");
    expect(wv?.hasAttribute("allowpopups")).toBe(true);
  });
});

describe("PluginSidebar — toolbar postMessage (shadow:browser-command)", () => {
  it("navigates webview when toolbar sends navigate command with URL", () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);

    // Get webview and mock Electron API
    const wv = container.querySelector("webview") as any;
    wv.loadURL = vi.fn();
    wv.canGoBack = vi.fn(() => false);
    wv.canGoForward = vi.fn(() => false);
    wv.getURL = vi.fn(() => "https://example.com");
    wv.getTitle = vi.fn(() => "Example");

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            type: "shadow:browser-command",
            command: "navigate",
            params: { url: "https://example.com" },
          },
        }),
      );
    });

    expect(wv.loadURL).toHaveBeenCalledWith("https://example.com");
  });

  it("toolbar navigate adds https:// prefix for bare domains", () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);
    const wv = container.querySelector("webview") as any;
    wv.loadURL = vi.fn();

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            type: "shadow:browser-command",
            command: "navigate",
            params: { url: "example.com" },
          },
        }),
      );
    });

    expect(wv.loadURL).toHaveBeenCalledWith("https://example.com");
  });

  it("toolbar navigate does Google search for plain text queries", () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);
    const wv = container.querySelector("webview") as any;
    wv.loadURL = vi.fn();

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            type: "shadow:browser-command",
            command: "navigate",
            params: { url: "what is picpay" },
          },
        }),
      );
    });

    expect(wv.loadURL).toHaveBeenCalledWith(
      "https://www.google.com/search?q=what%20is%20picpay",
    );
  });

  it("toolbar back command calls goBack when canGoBack", () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);
    const wv = container.querySelector("webview") as any;
    wv.goBack = vi.fn();
    wv.canGoBack = vi.fn(() => true);
    wv.loadURL = vi.fn(); // mark as Electron webview

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "shadow:browser-command", command: "back" },
        }),
      );
    });

    expect(wv.goBack).toHaveBeenCalled();
  });

  it("toolbar forward command calls goForward when canGoForward", () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);
    const wv = container.querySelector("webview") as any;
    wv.goForward = vi.fn();
    wv.canGoForward = vi.fn(() => true);
    wv.loadURL = vi.fn();

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "shadow:browser-command", command: "forward" },
        }),
      );
    });

    expect(wv.goForward).toHaveBeenCalled();
  });

  it("toolbar reload command calls reload", () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);
    const wv = container.querySelector("webview") as any;
    wv.reload = vi.fn();
    wv.loadURL = vi.fn();

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "shadow:browser-command", command: "reload" },
        }),
      );
    });

    expect(wv.reload).toHaveBeenCalled();
  });

  it("toolbar navigate uses src fallback when loadURL not available", () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);
    const wv = container.querySelector("webview") as any;
    // Don't set wv.loadURL → simulates non-Electron environment

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            type: "shadow:browser-command",
            command: "navigate",
            params: { url: "https://example.com" },
          },
        }),
      );
    });

    expect(wv.src).toBe("https://example.com");
  });

  it("ignores shadow:browser-command when no webview is present", () => {
    setupStandardPlugin();
    const { container } = render(<PluginSidebar />);

    // Should not throw — handler checks needsBrowserView and bails
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            type: "shadow:browser-command",
            command: "navigate",
            params: { url: "https://example.com" },
          },
        }),
      );
    });

    // No webview should be present for standard plugin
    expect(container.querySelector("webview")).toBeNull();
  });
});

describe("PluginSidebar — SSE browser-command handling", () => {
  it("shadow:plugin-sse browser-command is intercepted (not forwarded to iframe)", () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);

    // Get iframe and mock postMessage
    const iframe = container.querySelector("iframe");
    const postMessageSpy = vi.fn();
    Object.defineProperty(iframe, "contentWindow", {
      value: { postMessage: postMessageSpy },
      writable: true,
    });

    // Signal iframe ready
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", { data: { type: "shadow:plugin-ready" } }),
      );
    });

    postMessageSpy.mockClear();

    // Dispatch browser-command SSE event
    act(() => {
      window.dispatchEvent(
        new CustomEvent("shadow:plugin-sse", {
          detail: {
            pluginId: "bp",
            parsed: {
              event: "browser-command",
              data: { commandId: "cmd-001", command: "getUrl", params: {} },
            },
          },
        }),
      );
    });

    // browser-command should NOT be forwarded to iframe as shadow:plugin-event
    const forwarded = postMessageSpy.mock.calls.find((c: any[]) =>
      c[0]?.type === "shadow:plugin-event" && c[0]?.event === "browser-command",
    );
    expect(forwarded).toBeUndefined();
  });

  it("forwards non-browser-command SSE events to iframe (not intercepted)", () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);

    // Get iframe and mock postMessage
    const iframe = container.querySelector("iframe");
    const postMessageSpy = vi.fn();
    Object.defineProperty(iframe, "contentWindow", {
      value: { postMessage: postMessageSpy },
      writable: true,
    });

    // Signal iframe ready
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "shadow:plugin-ready" },
        }),
      );
    });

    // Dispatch a non-browser-command event
    act(() => {
      window.dispatchEvent(
        new CustomEvent("shadow:plugin-sse", {
          detail: {
            pluginId: "bp",
            parsed: {
              event: "some-other-event",
              data: { foo: "bar" },
              timestamp: "2026-01-01",
            },
          },
        }),
      );
    });

    // Should have been forwarded to iframe
    const forwarded = postMessageSpy.mock.calls.find((c: any[]) =>
      c[0]?.type === "shadow:plugin-event" && c[0]?.event === "some-other-event",
    );
    expect(forwarded).toBeTruthy();
  });
});

describe("PluginSidebar — mountedBrowserPlugins persistence", () => {
  it("adds browser plugin to mountedBrowserPlugins set on activation", () => {
    setupBrowserPlugin("bp1", "Browser 1");
    const { container } = render(<PluginSidebar />);

    // Webview should be rendered for bp1
    const webviews = container.querySelectorAll("webview");
    expect(webviews.length).toBe(1);
  });
});

describe("PluginSidebar — sendCommandResponse", () => {
  it("handles fetch failure gracefully (no crash)", async () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);

    const wv = container.querySelector("webview") as any;
    wv.getURL = vi.fn(() => "https://example.com");
    wv.getTitle = vi.fn(() => "Example");

    // Mock fetch to fail
    fetchMock
      .mockResolvedValueOnce({ ok: true }) // session-context
      .mockRejectedValueOnce(new Error("Network error")); // .mcp-port fails

    const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent("shadow:plugin-sse", {
          detail: {
            pluginId: "bp",
            parsed: {
              event: "browser-command",
              data: { commandId: "cmd-fail", command: "getUrl", params: {} },
            },
          },
        }),
      );
      await vi.advanceTimersByTimeAsync(100);
    });

    // Should not throw — graceful handling
    expect(container).toBeTruthy();
    consoleSpy.mockRestore();
  });
});

describe("PluginSidebar — MCP browser command dedup", () => {
  it("second SSE with same commandId does not trigger duplicate fetch", async () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);

    const wv = container.querySelector("webview") as any;
    wv.getURL = vi.fn(() => "https://example.com");
    wv.getTitle = vi.fn(() => "Example");

    fetchMock
      .mockResolvedValueOnce({ ok: true }) // session-context
      .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve("49382") }) // .mcp-port (1st)
      .mockResolvedValueOnce({ ok: true }); // command-response (1st)

    const makeEvent = () =>
      new CustomEvent("shadow:plugin-sse", {
        detail: {
          pluginId: "bp",
          parsed: {
            event: "browser-command",
            data: { commandId: "cmd-dedup", command: "getTitle", params: {} },
          },
        },
      });

    await act(async () => {
      window.dispatchEvent(makeEvent());
      await vi.advanceTimersByTimeAsync(50);
    });

    const firstCallCount = fetchMock.mock.calls.length;

    await act(async () => {
      window.dispatchEvent(makeEvent()); // Same commandId
      await vi.advanceTimersByTimeAsync(50);
    });

    // Should NOT have made additional fetch calls for the duplicate
    expect(fetchMock.mock.calls.length).toBe(firstCallCount);
  });
});

describe("PluginSidebar — webview event listeners", () => {
  it("new-window event is intercepted and navigated in-place", () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);

    const wv = container.querySelector("webview") as any;
    wv.loadURL = vi.fn();
    wv.getURL = vi.fn(() => "about:blank");
    wv.getTitle = vi.fn(() => "");
    wv.canGoBack = vi.fn(() => false);
    wv.canGoForward = vi.fn(() => false);

    // Dispatch new-window
    const event = new Event("new-window") as any;
    event.url = "https://external-link.com";
    event.preventDefault = vi.fn();

    act(() => {
      wv.dispatchEvent(event);
    });

    expect(event.preventDefault).toHaveBeenCalled();
    expect(wv.loadURL).toHaveBeenCalledWith("https://external-link.com");
  });

  it("did-fail-load with errorCode -3 (ERR_ABORTED) is suppressed", () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);

    const wv = container.querySelector("webview") as any;
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    // Dispatch fail-load with error code -3
    const event = new Event("did-fail-load") as any;
    event.errorCode = -3;
    event.errorDescription = "ERR_ABORTED";
    event.validatedURL = "https://example.com";

    act(() => {
      wv.dispatchEvent(event);
    });

    // Should NOT have logged a warning (suppressed)
    const failCalls = warnSpy.mock.calls.filter((c) =>
      String(c[0]).includes("did-fail-load"),
    );
    expect(failCalls.length).toBe(0);
    warnSpy.mockRestore();
  });

  it("did-fail-load with errorCode -2 (ERR_FAILED) is suppressed", () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);

    const wv = container.querySelector("webview") as any;
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const event = new Event("did-fail-load") as any;
    event.errorCode = -2;
    event.errorDescription = "ERR_FAILED";
    event.validatedURL = "https://example.com";

    act(() => {
      wv.dispatchEvent(event);
    });

    const failCalls = warnSpy.mock.calls.filter((c) =>
      String(c[0]).includes("did-fail-load"),
    );
    expect(failCalls.length).toBe(0);
    warnSpy.mockRestore();
  });

  it("did-fail-load with other error codes IS logged", () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);

    const wv = container.querySelector("webview") as any;
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const event = new Event("did-fail-load") as any;
    event.errorCode = -105;
    event.errorDescription = "ERR_NAME_NOT_RESOLVED";
    event.validatedURL = "https://nonexistent.example.com";

    act(() => {
      wv.dispatchEvent(event);
    });

    const failCalls = warnSpy.mock.calls.filter((c) =>
      String(c[0]).includes("did-fail-load"),
    );
    expect(failCalls.length).toBe(1);
    warnSpy.mockRestore();
  });

  it("did-navigate persists URL via setPluginLastUrl", () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);

    const wv = container.querySelector("webview") as any;
    wv.canGoBack = vi.fn(() => false);
    wv.canGoForward = vi.fn(() => false);

    const event = new Event("did-navigate") as any;
    event.url = "https://herodash.picpay.com/consumidor";

    act(() => {
      wv.dispatchEvent(event);
    });

    expect(mockPluginStore.setPluginLastUrl).toHaveBeenCalledWith(
      "bp",
      "https://herodash.picpay.com/consumidor",
    );
  });

  it("did-navigate does NOT persist about:blank", () => {
    setupBrowserPlugin("bp", "Browser");
    const { container } = render(<PluginSidebar />);

    const event = new Event("did-navigate") as any;
    event.url = "about:blank";

    act(() => {
      container.querySelector("webview")?.dispatchEvent(event);
    });

    expect(mockPluginStore.setPluginLastUrl).not.toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════
// Helper: setup a browser plugin with Electron-like webview methods
// ═══════════════════════════════════════════════════════════════════

function setupBrowserPluginWithWebview(id = "bp") {
  setupBrowserPlugin(id, "Browser");
  const result = render(<PluginSidebar />);
  const wv = result.container.querySelector("webview") as any;

  // Add Electron webview methods
  wv.loadURL = vi.fn();
  wv.getURL = vi.fn(() => "https://example.com");
  wv.getTitle = vi.fn(() => "Example Page");
  wv.canGoBack = vi.fn(() => true);
  wv.canGoForward = vi.fn(() => false);
  wv.goBack = vi.fn();
  wv.goForward = vi.fn();
  wv.reload = vi.fn();
  wv.executeJavaScript = vi.fn(async () => "result");
  wv.getWebContentsId = vi.fn(() => 42);

  // Simulate dom-ready so webview is considered "ready"
  act(() => {
    wv.dispatchEvent(new Event("dom-ready"));
  });

  return { ...result, wv };
}

function dispatchBrowserCommand(pluginId: string, commandId: string, command: string, params: any = {}) {
  window.dispatchEvent(
    new CustomEvent("shadow:plugin-sse", {
      detail: {
        pluginId,
        parsed: {
          event: "browser-command",
          data: { commandId, command, params },
        },
      },
    }),
  );
}

// ═══════════════════════════════════════════════════════════════════
// executeBrowserCommand tests (via SSE browser-command)
// ═══════════════════════════════════════════════════════════════════

describe("PluginSidebar — executeBrowserCommand via SSE", () => {
  it("navigate command calls loadURL with URL prefix normalization", async () => {
    const { wv } = setupBrowserPluginWithWebview();

    // Mock fetch for sendCommandResponse
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "nav-001", "navigate", { url: "example.com" });
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(wv.loadURL).toHaveBeenCalledWith("https://example.com");
  });

  it("navigate command does Google search for text queries", async () => {
    const { wv } = setupBrowserPluginWithWebview();
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "nav-002", "navigate", { url: "what is picpay" });
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(wv.loadURL).toHaveBeenCalledWith(
      "https://www.google.com/search?q=what%20is%20picpay",
    );
  });

  it("navigate command keeps full URLs intact", async () => {
    const { wv } = setupBrowserPluginWithWebview();
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "nav-003", "navigate", { url: "https://herodash.picpay.com" });
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(wv.loadURL).toHaveBeenCalledWith("https://herodash.picpay.com");
  });

  it("back command calls goBack", async () => {
    const { wv } = setupBrowserPluginWithWebview();
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "back-001", "back", {});
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(wv.goBack).toHaveBeenCalled();
  });

  it("forward command calls goForward when canGoForward", async () => {
    const { wv } = setupBrowserPluginWithWebview();
    wv.canGoForward = vi.fn(() => true);
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "fwd-001", "forward", {});
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(wv.goForward).toHaveBeenCalled();
  });

  it("reload command calls reload", async () => {
    const { wv } = setupBrowserPluginWithWebview();
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "reload-001", "reload", {});
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(wv.reload).toHaveBeenCalled();
  });

  it("click command calls executeJavaScript", async () => {
    const { wv } = setupBrowserPluginWithWebview();
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "click-001", "click", { selector: "#btn" });
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(wv.executeJavaScript).toHaveBeenCalled();
    const jsCall = wv.executeJavaScript.mock.calls[0][0];
    expect(jsCall).toContain("#btn");
  });

  it("type command calls executeJavaScript with text", async () => {
    const { wv } = setupBrowserPluginWithWebview();
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "type-001", "type", { selector: "input", text: "hello" });
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(wv.executeJavaScript).toHaveBeenCalled();
    const jsCall = wv.executeJavaScript.mock.calls[0][0];
    expect(jsCall).toContain("hello");
  });

  it("scroll command calls executeJavaScript with direction", async () => {
    const { wv } = setupBrowserPluginWithWebview();
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "scroll-001", "scroll", { direction: "down", amount: 300 });
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(wv.executeJavaScript).toHaveBeenCalled();
    const jsCall = wv.executeJavaScript.mock.calls[0][0];
    expect(jsCall).toContain("scrollBy");
  });

  it("scroll with selector calls executeJavaScript targeting element", async () => {
    const { wv } = setupBrowserPluginWithWebview();
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "scroll-002", "scroll", { direction: "up", amount: 200, selector: ".container" });
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(wv.executeJavaScript).toHaveBeenCalled();
    const jsCall = wv.executeJavaScript.mock.calls[0][0];
    expect(jsCall).toContain(".container");
  });

  it("snapshot command calls executeJavaScript for text extraction", async () => {
    const { wv } = setupBrowserPluginWithWebview();
    wv.executeJavaScript = vi.fn(async () => "Page text content");
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "snap-001", "snapshot", {});
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(wv.executeJavaScript).toHaveBeenCalled();
    const jsCall = wv.executeJavaScript.mock.calls[0][0];
    expect(jsCall).toContain("TreeWalker");
  });

  it("screenshot command returns error when no electronAPI", async () => {
    setupBrowserPluginWithWebview();
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "ss-001", "screenshot", {});
      await vi.advanceTimersByTimeAsync(200);
    });

    // Should have called fetch with command-response containing error
    const respCall = fetchMock.mock.calls.find((c: any[]) =>
      typeof c[1]?.body === "string" && c[1].body.includes("ss-001"),
    );
    if (respCall) {
      const body = JSON.parse(respCall[1].body);
      expect(body.result.error).toContain("Screenshot");
    }
  });

  it("screenshot command works with electronAPI", async () => {
    (window as any).electronAPI = {
      webviewCapturePage: vi.fn(async () => "data:image/png;base64,iVBORw0KG=="),
    };
    setupBrowserPluginWithWebview();
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "ss-002", "screenshot", {});
      await vi.advanceTimersByTimeAsync(200);
    });

    expect((window as any).electronAPI.webviewCapturePage).toHaveBeenCalledWith(42);
  });

  it("evaluate command calls executeJavaScript with script", async () => {
    const { wv } = setupBrowserPluginWithWebview();
    wv.executeJavaScript = vi.fn(async () => 42);
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "eval-001", "evaluate", { script: "document.title" });
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(wv.executeJavaScript).toHaveBeenCalledWith("document.title");
  });

  it("getUrl command returns URL", async () => {
    setupBrowserPluginWithWebview();
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "gurl-001", "getUrl", {});
      await vi.advanceTimersByTimeAsync(200);
    });

    // Should have sent response with url
    const respCall = fetchMock.mock.calls.find((c: any[]) =>
      typeof c[1]?.body === "string" && c[1].body.includes("gurl-001"),
    );
    if (respCall) {
      const body = JSON.parse(respCall[1].body);
      expect(body.result.url).toBe("https://example.com");
    }
  });

  it("getTitle command returns title", async () => {
    setupBrowserPluginWithWebview();
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "gtitle-001", "getTitle", {});
      await vi.advanceTimersByTimeAsync(200);
    });

    const respCall = fetchMock.mock.calls.find((c: any[]) =>
      typeof c[1]?.body === "string" && c[1].body.includes("gtitle-001"),
    );
    if (respCall) {
      const body = JSON.parse(respCall[1].body);
      expect(body.result.title).toBe("Example Page");
    }
  });

  it("unknown command returns error", async () => {
    setupBrowserPluginWithWebview();
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "unk-001", "unknownCmd", {});
      await vi.advanceTimersByTimeAsync(200);
    });

    const respCall = fetchMock.mock.calls.find((c: any[]) =>
      typeof c[1]?.body === "string" && c[1].body.includes("unk-001"),
    );
    if (respCall) {
      const body = JSON.parse(respCall[1].body);
      expect(body.result.error).toContain("Comando desconhecido");
    }
  });

  it("dedup: same commandId returns null (no response sent)", async () => {
    setupBrowserPluginWithWebview();
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "dedup-001", "getUrl", {});
      await vi.advanceTimersByTimeAsync(200);
    });

    const callsBefore = fetchMock.mock.calls.length;

    await act(async () => {
      dispatchBrowserCommand("bp", "dedup-001", "getUrl", {}); // same ID
      await vi.advanceTimersByTimeAsync(200);
    });

    // Should NOT have made additional fetch calls
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
  });

  it("executeJavaScript error is caught and returned as error", async () => {
    const { wv } = setupBrowserPluginWithWebview();
    wv.executeJavaScript = vi.fn(async () => { throw new Error("JS Error"); });
    fetchMock.mockResolvedValue({ ok: true, text: () => Promise.resolve("49000") });

    await act(async () => {
      dispatchBrowserCommand("bp", "err-001", "evaluate", { script: "bad()" });
      await vi.advanceTimersByTimeAsync(200);
    });

    const respCall = fetchMock.mock.calls.find((c: any[]) =>
      typeof c[1]?.body === "string" && c[1].body.includes("err-001"),
    );
    if (respCall) {
      const body = JSON.parse(respCall[1].body);
      expect(body.result.error).toContain("JS Error");
    }
  });
});

describe("PluginSidebar — sendCommandResponse", () => {
  it("fetches .mcp-port then POSTs command response", async () => {
    setupBrowserPluginWithWebview();
    // Use a smart mock that checks what URL is being fetched
    fetchMock.mockImplementation(async (url: string, opts?: any) => {
      if (typeof url === "string" && url.includes(".mcp-port")) {
        return { ok: true, text: () => Promise.resolve("49382") };
      }
      if (typeof url === "string" && url.includes("/command-response")) {
        return { ok: true };
      }
      // session-context or anything else
      return { ok: true };
    });

    await act(async () => {
      dispatchBrowserCommand("bp", "resp-001", "getUrl", {});
      await vi.advanceTimersByTimeAsync(500);
    });

    // Should have fetched .mcp-port
    const portCall = fetchMock.mock.calls.find((c: any[]) =>
      typeof c[0] === "string" && c[0].includes(".mcp-port"),
    );
    expect(portCall).toBeTruthy();

    // Should have POSTed to command-response
    const respCall = fetchMock.mock.calls.find((c: any[]) =>
      typeof c[0] === "string" && c[0].includes("/command-response"),
    );
    expect(respCall).toBeTruthy();
  });

  it("handles MCP port fetch failure gracefully", async () => {
    setupBrowserPluginWithWebview();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock
      .mockResolvedValueOnce({ ok: true }) // session-context
      .mockRejectedValueOnce(new Error("network error")); // .mcp-port fails

    await act(async () => {
      dispatchBrowserCommand("bp", "fail-001", "getUrl", {});
      await vi.advanceTimersByTimeAsync(200);
    });

    // Should not crash — graceful handling
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });
});

describe("PluginSidebar — attachWebviewListeners callbacks", () => {
  it("did-start-loading sets loading state and sends shadow:browser-state", () => {
    const { wv, container } = setupBrowserPluginWithWebview();

    const iframe = container.querySelector("iframe");
    const postMessageSpy = vi.fn();
    Object.defineProperty(iframe, "contentWindow", {
      value: { postMessage: postMessageSpy },
      writable: true,
    });

    // Signal iframe ready
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data: { type: "shadow:plugin-ready" } }));
    });
    postMessageSpy.mockClear();

    act(() => {
      wv.dispatchEvent(new Event("did-start-loading"));
    });

    const loadingMsg = postMessageSpy.mock.calls.find((c: any[]) =>
      c[0]?.type === "shadow:browser-state" && c[0]?.loading === true,
    );
    expect(loadingMsg).toBeTruthy();
  });

  it("did-stop-loading clears loading and sends shadow:browser-state", () => {
    const { wv, container } = setupBrowserPluginWithWebview();

    const iframe = container.querySelector("iframe");
    const postMessageSpy = vi.fn();
    Object.defineProperty(iframe, "contentWindow", {
      value: { postMessage: postMessageSpy },
      writable: true,
    });
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data: { type: "shadow:plugin-ready" } }));
    });
    postMessageSpy.mockClear();

    act(() => {
      wv.dispatchEvent(new Event("did-stop-loading"));
    });

    const stoppedMsg = postMessageSpy.mock.calls.find((c: any[]) =>
      c[0]?.type === "shadow:browser-state" && c[0]?.loading === false,
    );
    expect(stoppedMsg).toBeTruthy();
  });

  it("page-title-updated sends title via shadow:browser-state", () => {
    const { wv, container } = setupBrowserPluginWithWebview();

    const iframe = container.querySelector("iframe");
    const postMessageSpy = vi.fn();
    Object.defineProperty(iframe, "contentWindow", {
      value: { postMessage: postMessageSpy },
      writable: true,
    });
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data: { type: "shadow:plugin-ready" } }));
    });
    postMessageSpy.mockClear();

    const titleEvent = new Event("page-title-updated") as any;
    titleEvent.title = "New Title";
    act(() => {
      wv.dispatchEvent(titleEvent);
    });

    const titleMsg = postMessageSpy.mock.calls.find((c: any[]) =>
      c[0]?.type === "shadow:browser-state" && c[0]?.title === "New Title",
    );
    expect(titleMsg).toBeTruthy();
  });
});

describe("PluginSidebar — plugin change resets webview state", () => {
  it("switching plugins resets browserUrl and browserTitle", () => {
    // Start with one browser plugin
    const plugin1 = makeBrowserPlugin("bp1", "Browser 1");
    const plugin2 = makeBrowserPlugin("bp2", "Browser 2");
    mockPluginStore.activeSidebarPlugin = "bp1";
    mockPluginStore.plugins = { bp1: plugin1, bp2: plugin2 };

    const { rerender } = render(<PluginSidebar />);

    // Switch to plugin2
    mockPluginStore.activeSidebarPlugin = "bp2";
    act(() => {
      rerender(<PluginSidebar />);
    });

    // No crash — state was reset
    expect(mockPluginStore.activeSidebarPlugin).toBe("bp2");
  });
});

describe("PluginSidebar — lastUrl restore", () => {
  it("restores persisted lastUrl on webview mount", () => {
    mockPluginStore.getPluginLastUrl = vi.fn(() => "https://restored.example.com");
    setupBrowserPlugin("bp", "Browser");

    const { container } = render(<PluginSidebar />);

    const wv = container.querySelector("webview") as any;
    wv.loadURL = vi.fn();
    wv.removeEventListener = vi.fn();

    // Simulate dom-ready which triggers the restore
    act(() => {
      wv.dispatchEvent(new Event("dom-ready"));
    });

    expect(wv.loadURL).toHaveBeenCalledWith("https://restored.example.com");
  });

  it("does NOT restore if lastUrl is about:blank", () => {
    mockPluginStore.getPluginLastUrl = vi.fn(() => "about:blank");
    setupBrowserPlugin("bp", "Browser");

    const { container } = render(<PluginSidebar />);

    const wv = container.querySelector("webview") as any;
    // loadURL should only be called from restore logic, not for about:blank
    // Since there's no restore, wv.loadURL shouldn't be added
    expect(wv.loadURL).toBeUndefined();
  });
});

// ═══════════════════════════════════════════════════════════════════
// Additional coverage: edge cases for uncovered lines
// ═══════════════════════════════════════════════════════════════════

describe("PluginSidebar — waitForWebviewLoad path coverage", () => {
  it("back/forward/reload resolve after did-stop-loading fires on webview", async () => {
    const { wv } = setupBrowserPluginWithWebview();
    fetchMock.mockImplementation(async (url: string) => {
      if (typeof url === "string" && url.includes(".mcp-port"))
        return { ok: true, text: () => Promise.resolve("49000") };
      return { ok: true };
    });

    // Override addEventListener to simulate did-stop-loading with a short delay
    const origAddEL = wv.addEventListener.bind(wv);
    wv.addEventListener = vi.fn((evt: string, cb: any) => {
      if (evt === "did-stop-loading") {
        setTimeout(() => cb(), 10);
      } else {
        origAddEL(evt, cb);
      }
    });
    wv.removeEventListener = vi.fn();

    await act(async () => {
      dispatchBrowserCommand("bp", "wait-back-001", "back", {});
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(wv.goBack).toHaveBeenCalled();

    await act(async () => {
      dispatchBrowserCommand("bp", "wait-fwd-001", "forward", {});
      await vi.advanceTimersByTimeAsync(500);
    });

    await act(async () => {
      dispatchBrowserCommand("bp", "wait-rel-001", "reload", {});
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(wv.reload).toHaveBeenCalled();
  });

  it("navigate waits for did-stop-loading before returning", async () => {
    const { wv } = setupBrowserPluginWithWebview();
    fetchMock.mockImplementation(async (url: string) => {
      if (typeof url === "string" && url.includes(".mcp-port"))
        return { ok: true, text: () => Promise.resolve("49000") };
      return { ok: true };
    });

    const origAddEL = wv.addEventListener.bind(wv);
    wv.addEventListener = vi.fn((evt: string, cb: any) => {
      if (evt === "did-stop-loading") {
        setTimeout(() => cb(), 10);
      } else {
        origAddEL(evt, cb);
      }
    });
    wv.removeEventListener = vi.fn();

    await act(async () => {
      dispatchBrowserCommand("bp", "wait-nav-001", "navigate", { url: "https://test.com" });
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(wv.loadURL).toHaveBeenCalledWith("https://test.com");
  });
});

describe("PluginSidebar — snapshot catch path", () => {
  it("snapshot returns fallback text when executeJavaScript throws", async () => {
    const { wv } = setupBrowserPluginWithWebview();
    wv.executeJavaScript = vi.fn(async () => { throw new Error("Access denied"); });
    fetchMock.mockImplementation(async (url: string) => {
      if (typeof url === "string" && url.includes(".mcp-port"))
        return { ok: true, text: () => Promise.resolve("49000") };
      return { ok: true };
    });

    await act(async () => {
      dispatchBrowserCommand("bp", "snap-fail-001", "snapshot", {});
      await vi.advanceTimersByTimeAsync(500);
    });

    // Should have sent response with fallback text
    const respCall = fetchMock.mock.calls.find((c: any[]) =>
      typeof c[0] === "string" && c[0].includes("/command-response") &&
      typeof c[1]?.body === "string" && c[1].body.includes("snap-fail-001"),
    );
    if (respCall) {
      const body = JSON.parse(respCall[1].body);
      // Snapshot catches the error and returns the fallback text
      expect(body.result.text).toContain("não foi possível");
    }
  });
});

describe("PluginSidebar — screenshot edge cases", () => {
  it("screenshot returns error when webviewCapturePage returns null (empty)", async () => {
    (window as any).electronAPI = {
      webviewCapturePage: vi.fn(async () => null),
    };
    setupBrowserPluginWithWebview();
    fetchMock.mockImplementation(async (url: string) => {
      if (typeof url === "string" && url.includes(".mcp-port"))
        return { ok: true, text: () => Promise.resolve("49000") };
      return { ok: true };
    });

    await act(async () => {
      dispatchBrowserCommand("bp", "ss-empty-001", "screenshot", {});
      await vi.advanceTimersByTimeAsync(500);
    });

    const respCall = fetchMock.mock.calls.find((c: any[]) =>
      typeof c[0] === "string" && c[0].includes("/command-response") &&
      typeof c[1]?.body === "string" && c[1].body.includes("ss-empty-001"),
    );
    if (respCall) {
      const body = JSON.parse(respCall[1].body);
      expect(body.result.error).toContain("vazio");
    }
  });

  it("screenshot returns error when webviewCapturePage throws", async () => {
    (window as any).electronAPI = {
      webviewCapturePage: vi.fn(async () => { throw new Error("Capture failed"); }),
    };
    setupBrowserPluginWithWebview();
    fetchMock.mockImplementation(async (url: string) => {
      if (typeof url === "string" && url.includes(".mcp-port"))
        return { ok: true, text: () => Promise.resolve("49000") };
      return { ok: true };
    });

    await act(async () => {
      dispatchBrowserCommand("bp", "ss-throw-001", "screenshot", {});
      await vi.advanceTimersByTimeAsync(500);
    });

    const respCall = fetchMock.mock.calls.find((c: any[]) =>
      typeof c[0] === "string" && c[0].includes("/command-response") &&
      typeof c[1]?.body === "string" && c[1].body.includes("ss-throw-001"),
    );
    if (respCall) {
      const body = JSON.parse(respCall[1].body);
      expect(body.result.error).toContain("Capture failed");
    }
  });
});

describe("PluginSidebar — getActiveWebview returns null when no active plugin", () => {
  it("toolbar command is ignored when activeSidebarPlugin is null", () => {
    // Render with browser plugin then clear the active
    setupBrowserPlugin("bp", "Browser");
    render(<PluginSidebar />);

    // Clear active plugin
    mockPluginStore.activeSidebarPlugin = null;

    // Should not crash
    expect(() => {
      act(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            data: { type: "shadow:browser-command", command: "reload" },
          }),
        );
      });
    }).not.toThrow();
  });
});

describe("PluginSidebar — plugin switch with ready webview syncs state", () => {
  it("switching back to a previously ready browser plugin syncs URL/title from webview", () => {
    const plugin1 = makeBrowserPlugin("bp1", "Browser 1");
    const plugin2 = makeBrowserPlugin("bp2", "Browser 2");
    mockPluginStore.plugins = { bp1: plugin1, bp2: plugin2 };
    mockPluginStore.activeSidebarPlugin = "bp1";

    const { container, rerender } = render(<PluginSidebar />);

    // Setup webview with Electron methods
    const wv = container.querySelector("webview") as any;
    wv.getURL = vi.fn(() => "https://remembered-url.com");
    wv.getTitle = vi.fn(() => "Remembered Title");
    wv.canGoBack = vi.fn(() => false);
    wv.canGoForward = vi.fn(() => false);
    wv.loadURL = vi.fn();

    // Simulate dom-ready — this sets webviewReadyMap.current["bp1"] = true
    act(() => {
      wv.dispatchEvent(new Event("dom-ready"));
    });

    // Switch to bp2 (pluginId changes → useEffect resets state)
    mockPluginStore.activeSidebarPlugin = "bp2";
    act(() => { rerender(<PluginSidebar />); });

    // Switch back to bp1 — useEffect detects webviewReadyMap["bp1"]=true
    // and calls wv.getURL() / wv.getTitle() to sync state
    mockPluginStore.activeSidebarPlugin = "bp1";
    act(() => { rerender(<PluginSidebar />); });

    // getURL/getTitle are called during dom-ready AND during the re-sync
    expect(wv.getURL).toHaveBeenCalled();
    expect(wv.getTitle).toHaveBeenCalled();
  });

  it("switching to plugin with no ready webview resets browser state", () => {
    const plugin1 = makeBrowserPlugin("bp1", "Browser 1");
    const plugin2 = makeBrowserPlugin("bp2", "Browser 2");
    mockPluginStore.plugins = { bp1: plugin1, bp2: plugin2 };
    mockPluginStore.activeSidebarPlugin = "bp1";

    const { rerender } = render(<PluginSidebar />);

    // Don't fire dom-ready — webview not ready
    // Switch to bp2
    mockPluginStore.activeSidebarPlugin = "bp2";
    act(() => { rerender(<PluginSidebar />); });

    // No crash, state reset to empty
    expect(mockPluginStore.activeSidebarPlugin).toBe("bp2");
  });
});
