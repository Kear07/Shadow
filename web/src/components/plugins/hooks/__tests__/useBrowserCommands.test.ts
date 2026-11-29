import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";

// ─── Mocks ────────────────────────────────────────────────────────────────────

const mockPluginStoreState: Record<string, any> = {
  activeSidebarPlugin: "browser-plugin",
};

vi.mock("@/store/pluginStore", () => ({
  usePluginStore: Object.assign(
    (selector: (s: any) => any) => selector(mockPluginStoreState),
    { getState: () => mockPluginStoreState },
  ),
}));

vi.mock("@/lib/ghost-url", () => ({
  GHOST_URL: "http://localhost:4070",
}));

import { useBrowserCommands } from "../useBrowserCommands";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function createMockWebview(overrides: Record<string, any> = {}) {
  const listeners: Record<string, ((...args: unknown[]) => void)[]> = {};
  return {
    loadURL: vi.fn(),
    reload: vi.fn(),
    goBack: vi.fn(),
    goForward: vi.fn(),
    canGoBack: vi.fn().mockReturnValue(true),
    canGoForward: vi.fn().mockReturnValue(true),
    getURL: vi.fn().mockReturnValue("https://example.com"),
    getTitle: vi.fn().mockReturnValue("Example"),
    getWebContentsId: vi.fn().mockReturnValue(1),
    executeJavaScript: vi.fn().mockResolvedValue(undefined),
    addEventListener: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      if (!listeners[event]) listeners[event] = [];
      listeners[event].push(cb);
    }),
    removeEventListener: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      if (listeners[event]) {
        listeners[event] = listeners[event].filter((l) => l !== cb);
      }
    }),
    _fire(event: string) {
      for (const cb of listeners[event] || []) cb();
    },
    ...overrides,
  };
}

function makeRefs(webview?: any) {
  return {
    webviewRefsMap: {
      current: webview
        ? { "browser-plugin": webview }
        : ({} as Record<string, any>),
    } as React.RefObject<Record<string, HTMLWebViewElement | null>>,
    webviewReadyMap: {
      current: webview
        ? { "browser-plugin": true }
        : ({} as Record<string, boolean>),
    } as React.RefObject<Record<string, boolean>>,
  };
}

// ─── Testes ───────────────────────────────────────────────────────────────────

describe("useBrowserCommands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPluginStoreState.activeSidebarPlugin = "browser-plugin";
    (globalThis as any).fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: () => Promise.resolve("3941"),
    });
  });

  afterEach(() => {
    delete (globalThis as any).fetch;
  });

  // ── Deduplicação ──

  it("deve ignorar comandos duplicados com mesmo commandId", async () => {
    const wv = createMockWebview();
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));

    const r1 = await result.current.handleBrowserCommand("cmd-1", "getUrl", {});
    const r2 = await result.current.handleBrowserCommand("cmd-1", "getUrl", {});

    // Primeira chamada executa, segunda é ignorada (dedup retorna null, sendCommandResponse não é chamado)
    expect(wv.getURL).toHaveBeenCalledTimes(1);
  });

  // ── navigate: adiciona https:// ──

  it("deve adicionar https:// em URLs sem protocolo", async () => {
    const wv = createMockWebview();
    // Simular did-stop-loading após loadURL
    wv.loadURL.mockImplementation(() => {
      setTimeout(() => wv._fire("did-stop-loading"), 0);
    });
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-nav", "navigate", {
      url: "example.com",
    });

    expect(wv.loadURL).toHaveBeenCalledWith("https://example.com");
  });

  it("deve fazer busca Google para texto sem ponto", async () => {
    const wv = createMockWebview();
    wv.loadURL.mockImplementation(() => {
      setTimeout(() => wv._fire("did-stop-loading"), 0);
    });
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-search", "navigate", {
      url: "como usar react hooks",
    });

    expect(wv.loadURL).toHaveBeenCalledWith(
      expect.stringContaining("google.com/search?q="),
    );
  });

  it("não deve modificar URLs com protocolo", async () => {
    const wv = createMockWebview();
    wv.loadURL.mockImplementation(() => {
      setTimeout(() => wv._fire("did-stop-loading"), 0);
    });
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-full", "navigate", {
      url: "https://google.com",
    });

    expect(wv.loadURL).toHaveBeenCalledWith("https://google.com");
  });

  // ── back/forward/reload ──

  it("deve executar goBack quando canGoBack", async () => {
    const wv = createMockWebview();
    // Simular did-stop-loading para waitForWebviewLoad
    wv.addEventListener.mockImplementation((event: string, cb: (...args: unknown[]) => void) => {
      if (event === "did-stop-loading") setTimeout(() => cb(), 0);
    });
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-back", "back", {});

    expect(wv.goBack).toHaveBeenCalled();
  });

  it("não deve executar goBack quando canGoBack retorna false", async () => {
    const wv = createMockWebview({ canGoBack: vi.fn().mockReturnValue(false) });
    wv.addEventListener.mockImplementation((event: string, cb: (...args: unknown[]) => void) => {
      if (event === "did-stop-loading") setTimeout(() => cb(), 0);
    });
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-back2", "back", {});

    expect(wv.goBack).not.toHaveBeenCalled();
  });

  it("deve executar goForward", async () => {
    const wv = createMockWebview();
    wv.addEventListener.mockImplementation((event: string, cb: (...args: unknown[]) => void) => {
      if (event === "did-stop-loading") setTimeout(() => cb(), 0);
    });
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-fwd", "forward", {});

    expect(wv.goForward).toHaveBeenCalled();
  });

  it("deve executar reload", async () => {
    const wv = createMockWebview();
    wv.addEventListener.mockImplementation((event: string, cb: (...args: unknown[]) => void) => {
      if (event === "did-stop-loading") setTimeout(() => cb(), 0);
    });
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-reload", "reload", {});

    expect(wv.reload).toHaveBeenCalled();
  });

  // ── click ──

  it("deve executar click via executeJavaScript", async () => {
    const wv = createMockWebview();
    wv.executeJavaScript.mockResolvedValue({ text: "Botão" });
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-click", "click", {
      selector: "#btn",
    });

    expect(wv.executeJavaScript).toHaveBeenCalledWith(expect.stringContaining("#btn"));
  });

  // ── type ──

  it("deve executar type via executeJavaScript", async () => {
    const wv = createMockWebview();
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-type", "type", {
      selector: "input",
      text: "hello",
    });

    expect(wv.executeJavaScript).toHaveBeenCalledWith(expect.stringContaining("hello"));
  });

  // ── scroll ──

  it("deve executar scroll com selector", async () => {
    const wv = createMockWebview();
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-scroll", "scroll", {
      direction: "down",
      amount: 300,
      selector: "#container",
    });

    expect(wv.executeJavaScript).toHaveBeenCalledWith(expect.stringContaining("#container"));
  });

  it("deve executar scroll sem selector (window)", async () => {
    const wv = createMockWebview();
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-scroll2", "scroll", {
      direction: "up",
      amount: 200,
    });

    expect(wv.executeJavaScript).toHaveBeenCalledWith(expect.stringContaining("scrollBy"));
  });

  // ── snapshot ──

  it("deve retornar url, title e text no snapshot", async () => {
    const wv = createMockWebview();
    wv.executeJavaScript.mockResolvedValue("Conteúdo da página");
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-snap", "snapshot", {});

    expect(wv.executeJavaScript).toHaveBeenCalledWith(expect.stringContaining("TreeWalker"));
  });

  it("deve tratar erro no snapshot gracefully", async () => {
    const wv = createMockWebview();
    wv.executeJavaScript.mockRejectedValue(new Error("blocked"));
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-snap-err", "snapshot", {});

    // Não deve lançar — retorna texto fallback
    expect(wv.executeJavaScript).toHaveBeenCalled();
  });

  // ── screenshot ──

  it("deve retornar erro quando electronAPI não disponível para screenshot", async () => {
    delete (window as any).electronAPI;
    const wv = createMockWebview();
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-ss", "screenshot", {});

    // Verifica que fetch foi chamado para enviar response (com erro)
    expect(globalThis.fetch).toHaveBeenCalled();
  });

  it("deve capturar screenshot via electronAPI", async () => {
    (window as any).electronAPI = {
      webviewCapturePage: vi.fn().mockResolvedValue("data:image/png;base64,AAAA"),
    };

    const wv = createMockWebview();
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-ss2", "screenshot", {});

    expect((window as any).electronAPI.webviewCapturePage).toHaveBeenCalledWith(1);

    delete (window as any).electronAPI;
  });

  it("deve retornar erro quando screenshot é vazio", async () => {
    (window as any).electronAPI = {
      webviewCapturePage: vi.fn().mockResolvedValue(null),
    };

    const wv = createMockWebview();
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-ss3", "screenshot", {});

    // Deve ter enviado response com erro
    expect(globalThis.fetch).toHaveBeenCalled();

    delete (window as any).electronAPI;
  });

  // ── evaluate ──

  it("deve executar evaluate com script customizado", async () => {
    const wv = createMockWebview();
    wv.executeJavaScript.mockResolvedValue(42);
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-eval", "evaluate", {
      script: "1 + 1",
    });

    expect(wv.executeJavaScript).toHaveBeenCalledWith("1 + 1");
  });

  // ── getUrl / getTitle ──

  it("deve retornar URL atual via getUrl", async () => {
    const wv = createMockWebview();
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-geturl", "getUrl", {});

    expect(wv.getURL).toHaveBeenCalled();
  });

  it("deve retornar título via getTitle", async () => {
    const wv = createMockWebview();
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-gettitle", "getTitle", {});

    expect(wv.getTitle).toHaveBeenCalled();
  });

  // ── Comando desconhecido ──

  it("deve retornar erro para comando desconhecido", async () => {
    const wv = createMockWebview();
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-unknown", "teleport", {});

    // A response de erro deve ter sido enviada via fetch
    const fetchCalls = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls;
    const responseCall = fetchCalls.find(
      (c: any) => typeof c[0] === "string" && c[0].includes("command-response"),
    );
    expect(responseCall).toBeDefined();
    const body = JSON.parse(responseCall![1].body);
    expect(body.result.error).toContain("desconhecido");
  });

  // ── Webview não disponível ──

  it("deve retornar erro quando webview não está disponível", async () => {
    const refs = makeRefs(); // Sem webview

    const { result } = renderHook(() => useBrowserCommands(refs));
    // Precisamos que o polling falhe rapidamente — usamos fake timers
    vi.useFakeTimers();

    const promise = result.current.handleBrowserCommand("cmd-nowv", "getUrl", {});

    // Avançar polling (50 tentativas × 100ms = 5s)
    for (let i = 0; i < 55; i++) {
      await vi.advanceTimersByTimeAsync(100);
    }

    await promise;

    vi.useRealTimers();

    // Deve ter enviado response com erro
    const fetchCalls = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls;
    const responseCall = fetchCalls.find(
      (c: any) => typeof c[0] === "string" && c[0].includes("command-response"),
    );
    expect(responseCall).toBeDefined();
    const body = JSON.parse(responseCall![1].body);
    expect(body.result.error).toContain("Webview não disponível");
  });

  // ── sendCommandResponse error handling ──

  it("deve logar warning quando MCP server é unreachable", async () => {
    (globalThis as any).fetch = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
    const wv = createMockWebview();
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-fail", "getUrl", {});

    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("Could not send command response"),
    );
  });

  it("deve logar warning quando .mcp-port retorna não-ok", async () => {
    (globalThis as any).fetch = vi.fn().mockResolvedValue({ ok: false });
    const wv = createMockWebview();
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-nook", "getUrl", {});

    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("Could not send command response"),
    );
  });

  it("deve logar warning quando .mcp-port retorna porta vazia", async () => {
    (globalThis as any).fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: () => Promise.resolve("  "),
    });
    const wv = createMockWebview();
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-empty-port", "getUrl", {});

    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("Could not send command response"),
    );
  });

  // ── Webview não pronto (non-navigate command) ──

  it("deve esperar dom-ready para comando não-navigate quando webview não está pronto", async () => {
    const wv = createMockWebview();
    const refs = makeRefs(wv);
    refs.webviewReadyMap.current["browser-plugin"] = false;

    // dom-ready resolve imediatamente
    wv.addEventListener.mockImplementation((event: string, cb: (...args: unknown[]) => void) => {
      if (event === "dom-ready") setTimeout(() => cb(), 0);
    });

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-wait", "getUrl", {});

    // Deve ter registrado listener dom-ready
    expect(wv.addEventListener).toHaveBeenCalledWith("dom-ready", expect.any(Function));
  });

  // ── Error handling genérico ──

  it("deve retornar erro quando executeJavaScript lança exceção", async () => {
    const wv = createMockWebview();
    wv.executeJavaScript.mockRejectedValue(new Error("Script failed"));
    const refs = makeRefs(wv);

    const { result } = renderHook(() => useBrowserCommands(refs));
    await result.current.handleBrowserCommand("cmd-err", "evaluate", {
      script: "throw new Error()",
    });

    const fetchCalls = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls;
    const responseCall = fetchCalls.find(
      (c: any) => typeof c[0] === "string" && c[0].includes("command-response"),
    );
    expect(responseCall).toBeDefined();
    const body = JSON.parse(responseCall![1].body);
    expect(body.result.error).toContain("Script failed");
  });
});
