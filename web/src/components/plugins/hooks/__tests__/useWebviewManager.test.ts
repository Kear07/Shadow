import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

// ─── Mocks ────────────────────────────────────────────────────────────────────

const mockPluginStoreState: Record<string, any> = {
  activeSidebarPlugin: "browser-1",
  plugins: {
    "browser-1": {
      enabled: true,
      manifest: { id: "browser-1", needsBrowserView: true, renderMode: "sidebar" },
    },
  },
};

const mockPluginStoreActions = {
  setPluginLastUrl: vi.fn(),
  getPluginLastUrl: vi.fn().mockReturnValue(undefined),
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

import { useWebviewManager } from "../useWebviewManager";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function createMockWebview(overrides: Record<string, any> = {}) {
  const listeners: Record<string, ((...args: unknown[]) => void)[]> = {};
  return {
    loadURL: vi.fn(),
    reload: vi.fn(),
    goBack: vi.fn(),
    goForward: vi.fn(),
    canGoBack: vi.fn().mockReturnValue(false),
    canGoForward: vi.fn().mockReturnValue(false),
    getURL: vi.fn().mockReturnValue("https://example.com"),
    getTitle: vi.fn().mockReturnValue("Example Page"),
    addEventListener: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      if (!listeners[event]) listeners[event] = [];
      listeners[event].push(cb);
    }),
    removeEventListener: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      if (listeners[event]) {
        listeners[event] = listeners[event].filter((l) => l !== cb);
      }
    }),
    _fire(event: string, data?: any) {
      for (const cb of listeners[event] || []) cb(data);
    },
    _listeners: listeners,
    ...overrides,
  };
}

const sendToIframeMock = vi.fn();

// ─── Testes ───────────────────────────────────────────────────────────────────

describe("useWebviewManager", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPluginStoreState.activeSidebarPlugin = "browser-1";
    mockPluginStoreState.plugins = {
      "browser-1": {
        enabled: true,
        manifest: { id: "browser-1", needsBrowserView: true, renderMode: "sidebar" },
      },
    };
    mockPluginStoreActions.getPluginLastUrl.mockReturnValue(undefined);
  });

  // ── Estado inicial ──

  it("deve retornar estado inicial vazio", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    expect(result.current.browserUrl).toBe("");
    expect(result.current.browserTitle).toBe("");
    expect(result.current.browserLoading).toBe(false);
  });

  it("deve retornar webviewRefsMap e webviewReadyMap como refs vazios", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    expect(result.current.webviewRefsMap.current).toEqual({});
    expect(result.current.webviewReadyMap.current).toEqual({});
  });

  // ── mountedBrowserPlugins ──

  it("deve adicionar plugin com needsBrowserView ao mountedBrowserPlugins", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    expect(result.current.mountedBrowserPlugins.has("browser-1")).toBe(true);
  });

  it("não deve adicionar plugin sem needsBrowserView", () => {
    mockPluginStoreState.plugins = {
      "normal-1": {
        enabled: true,
        manifest: { id: "normal-1", needsBrowserView: false, renderMode: "sidebar" },
      },
    };

    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "normal-1", sendToIframe: sendToIframeMock }),
    );

    expect(result.current.mountedBrowserPlugins.has("normal-1")).toBe(false);
  });

  // ── getActiveWebview ──

  it("deve retornar null quando não há activeSidebarPlugin", () => {
    mockPluginStoreState.activeSidebarPlugin = null;

    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    expect(result.current.getActiveWebview()).toBeNull();
  });

  it("deve retornar null quando webview não está no map", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    expect(result.current.getActiveWebview()).toBeNull();
  });

  it("deve retornar webview quando está no map e plugin é ativo", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    result.current.webviewRefsMap.current["browser-1"] = wv as any;

    expect(result.current.getActiveWebview()).toBe(wv);
  });

  // ── getWebviewRefCallback ──

  it("deve retornar mesma callback para mesmo pluginId", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const cb1 = result.current.getWebviewRefCallback("browser-1");
    const cb2 = result.current.getWebviewRefCallback("browser-1");

    expect(cb1).toBe(cb2);
  });

  it("deve registrar webview no map via ref callback", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");

    act(() => {
      cb(wv as any);
    });

    expect(result.current.webviewRefsMap.current["browser-1"]).toBe(wv);
  });

  it("deve limpar webviewReadyMap quando elemento é removido (null)", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");

    // Montar
    act(() => {
      cb(wv as any);
    });

    // Desmontar
    act(() => {
      cb(null);
    });

    expect(result.current.webviewReadyMap.current["browser-1"]).toBe(false);
  });

  it("não deve fazer nada quando ref callback recebe o mesmo elemento", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");

    act(() => {
      cb(wv as any);
    });

    const addeventCalls = wv.addEventListener.mock.calls.length;

    // Mesmo elemento novamente
    act(() => {
      cb(wv as any);
    });

    // Não deve ter adicionado mais listeners
    expect(wv.addEventListener.mock.calls.length).toBe(addeventCalls);
  });

  // ── attachWebviewListeners: dom-ready ──

  it("deve atualizar estado no dom-ready para plugin ativo", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");

    act(() => {
      cb(wv as any);
    });

    // Disparar dom-ready
    act(() => {
      wv._fire("dom-ready");
    });

    expect(result.current.webviewReady).toBe(true);
    expect(result.current.browserLoading).toBe(false);
    expect(result.current.browserUrl).toBe("https://example.com");
    expect(result.current.browserTitle).toBe("Example Page");
    expect(sendToIframeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "shadow:browser-state",
        loading: false,
      }),
    );
  });

  // ── attachWebviewListeners: did-start-loading ──

  it("deve marcar loading true no did-start-loading", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");

    act(() => {
      cb(wv as any);
    });

    act(() => {
      wv._fire("did-start-loading");
    });

    expect(result.current.browserLoading).toBe(true);
    expect(sendToIframeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "shadow:browser-state",
        loading: true,
      }),
    );
  });

  // ── attachWebviewListeners: did-stop-loading ──

  it("deve marcar loading false e atualizar URL/title no did-stop-loading", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");

    act(() => {
      cb(wv as any);
    });

    act(() => {
      wv._fire("did-stop-loading");
    });

    expect(result.current.browserLoading).toBe(false);
    expect(result.current.browserTitle).toBe("Example Page");
  });

  // ── attachWebviewListeners: did-navigate ──

  it("deve atualizar URL e salvar lastUrl no did-navigate", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");

    act(() => {
      cb(wv as any);
    });

    act(() => {
      wv._fire("did-navigate", { url: "https://new-page.com" });
    });

    expect(mockPluginStoreActions.setPluginLastUrl).toHaveBeenCalledWith(
      "browser-1",
      "https://new-page.com",
    );
    expect(result.current.browserUrl).toBe("https://new-page.com");
  });

  it("não deve salvar lastUrl quando URL é about:blank", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");

    act(() => {
      cb(wv as any);
    });

    act(() => {
      wv._fire("did-navigate", { url: "about:blank" });
    });

    expect(mockPluginStoreActions.setPluginLastUrl).not.toHaveBeenCalled();
  });

  // ── attachWebviewListeners: page-title-updated ──

  it("deve atualizar título no page-title-updated", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");

    act(() => {
      cb(wv as any);
    });

    act(() => {
      wv._fire("page-title-updated", { title: "Novo Título" });
    });

    expect(result.current.browserTitle).toBe("Novo Título");
    expect(sendToIframeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "shadow:browser-state",
        title: "Novo Título",
      }),
    );
  });

  // ── attachWebviewListeners: new-window ──

  it("deve interceptar new-window e redirecionar para webview", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");

    act(() => {
      cb(wv as any);
    });

    const preventDefaultMock = vi.fn();
    act(() => {
      wv._fire("new-window", {
        url: "https://external.com",
        preventDefault: preventDefaultMock,
      });
    });

    expect(preventDefaultMock).toHaveBeenCalled();
    expect(wv.loadURL).toHaveBeenCalledWith("https://external.com");
  });

  // ── attachWebviewListeners: did-fail-load ──

  it("deve ignorar errorCode -3 e -2 no did-fail-load", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");

    act(() => {
      cb(wv as any);
    });

    act(() => {
      wv._fire("did-fail-load", { errorCode: -3, errorDescription: "aborted", validatedURL: "" });
    });

    act(() => {
      wv._fire("did-fail-load", { errorCode: -2, errorDescription: "cancelled", validatedURL: "" });
    });

    // Não deve logar warning para -3 e -2
    expect(console.warn).not.toHaveBeenCalledWith(
      expect.stringContaining("did-fail-load"),
    );
  });

  it("deve logar warning para outros errorCodes no did-fail-load", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");

    act(() => {
      cb(wv as any);
    });

    act(() => {
      wv._fire("did-fail-load", {
        errorCode: -105,
        errorDescription: "NAME_NOT_RESOLVED",
        validatedURL: "https://bad.url",
      });
    });

    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("did-fail-load"),
    );
  });

  // ── Cleanup de listeners ──

  it("deve remover listeners ao desmontar webview", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");

    act(() => {
      cb(wv as any);
    });

    // Substituir por null (desmonta)
    act(() => {
      cb(null);
    });

    // Deve ter chamado removeEventListener para cada listener
    expect(wv.removeEventListener).toHaveBeenCalledWith("dom-ready", expect.any(Function));
    expect(wv.removeEventListener).toHaveBeenCalledWith("did-start-loading", expect.any(Function));
    expect(wv.removeEventListener).toHaveBeenCalledWith("did-stop-loading", expect.any(Function));
    expect(wv.removeEventListener).toHaveBeenCalledWith("did-navigate", expect.any(Function));
    expect(wv.removeEventListener).toHaveBeenCalledWith("new-window", expect.any(Function));
    expect(wv.removeEventListener).toHaveBeenCalledWith("did-fail-load", expect.any(Function));
  });

  // ── Plugin switch: reset state ──

  it("deve resetar estado ao mudar pluginId para plugin sem webview ready", () => {
    const { result, rerender } = renderHook(
      ({ pluginId }) =>
        useWebviewManager({ pluginId, sendToIframe: sendToIframeMock }),
      { initialProps: { pluginId: "browser-1" } },
    );

    // Preparar webview ready para browser-1
    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");
    act(() => {
      cb(wv as any);
    });
    act(() => {
      wv._fire("dom-ready");
    });

    expect(result.current.webviewReady).toBe(true);

    // Mudar para plugin sem webview
    mockPluginStoreState.plugins["other"] = {
      enabled: true,
      manifest: { id: "other", needsBrowserView: false },
    };
    rerender({ pluginId: "other" });

    expect(result.current.webviewReady).toBe(false);
    expect(result.current.browserUrl).toBe("");
    expect(result.current.browserTitle).toBe("");
  });

  it("deve restaurar estado ao voltar para plugin com webview ready", () => {
    const { result, rerender } = renderHook(
      ({ pluginId }) =>
        useWebviewManager({ pluginId, sendToIframe: sendToIframeMock }),
      { initialProps: { pluginId: "browser-1" } },
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");
    act(() => {
      cb(wv as any);
    });

    // Marcar ready
    result.current.webviewReadyMap.current["browser-1"] = true;

    // Mudar e voltar
    mockPluginStoreState.plugins["other"] = {
      enabled: true,
      manifest: { id: "other", needsBrowserView: false },
    };
    rerender({ pluginId: "other" });
    rerender({ pluginId: "browser-1" });

    expect(result.current.webviewReady).toBe(true);
    expect(result.current.browserUrl).toBe("https://example.com");
  });

  // ── Toolbar postMessage handler ──

  it("deve executar comando back via postMessage shadow:browser-command", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview({ canGoBack: vi.fn().mockReturnValue(true) });
    result.current.webviewRefsMap.current["browser-1"] = wv as any;

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "shadow:browser-command", command: "back" },
        }),
      );
    });

    expect(wv.goBack).toHaveBeenCalled();
  });

  it("deve executar comando forward via postMessage", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview({ canGoForward: vi.fn().mockReturnValue(true) });
    result.current.webviewRefsMap.current["browser-1"] = wv as any;

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "shadow:browser-command", command: "forward" },
        }),
      );
    });

    expect(wv.goForward).toHaveBeenCalled();
  });

  it("deve executar comando reload via postMessage", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    result.current.webviewRefsMap.current["browser-1"] = wv as any;

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "shadow:browser-command", command: "reload" },
        }),
      );
    });

    expect(wv.reload).toHaveBeenCalled();
  });

  it("deve executar navigate com prefixo https via postMessage", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    result.current.webviewRefsMap.current["browser-1"] = wv as any;

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            type: "shadow:browser-command",
            command: "navigate",
            params: { url: "google.com" },
          },
        }),
      );
    });

    expect(wv.loadURL).toHaveBeenCalledWith("https://google.com");
  });

  it("deve fazer busca Google para texto sem ponto via postMessage navigate", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    result.current.webviewRefsMap.current["browser-1"] = wv as any;

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            type: "shadow:browser-command",
            command: "navigate",
            params: { url: "react hooks tutorial" },
          },
        }),
      );
    });

    expect(wv.loadURL).toHaveBeenCalledWith(
      expect.stringContaining("google.com/search"),
    );
  });

  it("deve usar wv.src quando loadURL não está disponível (non-electron)", () => {
    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = { src: "" } as any; // Sem loadURL
    result.current.webviewRefsMap.current["browser-1"] = wv;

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

  it("não deve processar comandos quando needsBrowserView é false", () => {
    mockPluginStoreState.plugins = {
      "no-browser": {
        enabled: true,
        manifest: { id: "no-browser", needsBrowserView: false },
      },
    };

    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "no-browser", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    result.current.webviewRefsMap.current["no-browser"] = wv as any;

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "shadow:browser-command", command: "reload" },
        }),
      );
    });

    expect(wv.reload).not.toHaveBeenCalled();
  });

  // ── Restore last URL ──

  it("deve restaurar lastUrl na primeira montagem de webview", () => {
    mockPluginStoreActions.getPluginLastUrl.mockReturnValue("https://saved-url.com");

    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");

    act(() => {
      cb(wv as any);
    });

    // Deve ter registrado dom-ready listener pra restaurar URL
    expect(wv.addEventListener).toHaveBeenCalledWith("dom-ready", expect.any(Function));

    // Simular dom-ready — a callback de restore
    const domReadyCalls = wv.addEventListener.mock.calls.filter(
      (c: any) => c[0] === "dom-ready",
    );
    // A última chamada de dom-ready é a de restore
    const restoreCb = domReadyCalls[domReadyCalls.length - 1]?.[1];
    if (restoreCb) {
      act(() => {
        restoreCb();
      });
      expect(wv.loadURL).toHaveBeenCalledWith("https://saved-url.com");
    }
  });

  it("não deve restaurar about:blank como lastUrl", () => {
    mockPluginStoreActions.getPluginLastUrl.mockReturnValue("about:blank");

    const { result } = renderHook(() =>
      useWebviewManager({ pluginId: "browser-1", sendToIframe: sendToIframeMock }),
    );

    const wv = createMockWebview();
    const cb = result.current.getWebviewRefCallback("browser-1");

    act(() => {
      cb(wv as any);
    });

    // Não deve ter chamado loadURL com about:blank
    expect(wv.loadURL).not.toHaveBeenCalledWith("about:blank");
  });
});
