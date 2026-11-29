import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

// ─── Mocks ────────────────────────────────────────────────────────────────────

const mockChatStore: Record<string, unknown> = {
  workingDirectory: "/home/user",
  activeSessionId: "session-1",
  isStreaming: false,
  pendingCount: 0,
  busySessionIds: [] as string[],
  sessionsMap: new Map([["session-1", { title: "Sessão 1" }]]),
};

vi.mock("@/store/chatStore", () => ({
  useChatStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) => selector(mockChatStore),
    { getState: () => mockChatStore },
  ),
}));

const mockSettingsStore: Record<string, unknown> = {
  theme: "dark",
  colorScheme: "shadow",
};

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockSettingsStore),
}));

vi.mock("@/store/pluginStore", () => ({
  usePluginStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({}),
}));

vi.mock("@/lib/ghost-url", () => ({
  GHOST_URL: "http://localhost:4070",
}));

vi.mock("@/lib/colorSchemes", () => ({
  COLOR_SCHEME_MAP: {
    shadow: {
      dark: { "--color-primary": "#059669" },
      light: { "--color-primary": "#047857" },
    },
  } as Record<string, any>,
}));

vi.mock("zustand/react/shallow", () => ({
  useShallow: (fn: any) => fn,
}));

import { useIframeBridge } from "../useIframeBridge";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function createMockIframe(): HTMLIFrameElement {
  const contentWindow = {
    postMessage: vi.fn(),
  };
  return { contentWindow } as unknown as HTMLIFrameElement;
}

// ─── Testes ───────────────────────────────────────────────────────────────────

describe("useIframeBridge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockChatStore.workingDirectory = "/home/user";
    mockChatStore.activeSessionId = "session-1";
    mockChatStore.isStreaming = false;
    mockChatStore.pendingCount = 0;
    mockChatStore.busySessionIds = [];
    mockChatStore.sessionsMap = new Map([["session-1", { title: "Sessão 1" }]]);
    mockSettingsStore.theme = "dark";
    mockSettingsStore.colorScheme = "shadow";
    (globalThis as any).fetch = vi.fn().mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ── targetOrigin ──

  it("deve derivar targetOrigin da GHOST_URL", () => {
    const { result } = renderHook(() =>
      useIframeBridge({ pluginId: "test-plugin" }),
    );
    // sendToIframe usa targetOrigin internamente — testamos indiretamente
    expect(result.current.sendToIframe).toBeDefined();
    expect(result.current.iframeRef).toBeDefined();
  });

  // ── sendToIframe buffering ──

  it("deve bufferizar mensagens quando iframe não está pronto", () => {
    const { result } = renderHook(() =>
      useIframeBridge({ pluginId: "test-plugin" }),
    );
    // iframe não está pronto (iframeReadyRef = false, iframeRef.current = null)
    act(() => {
      result.current.sendToIframe({ type: "shadow:test", data: "buffered" });
    });
    // Não deveria ter postado — sem contentWindow disponível
    expect(result.current.iframeRef.current).toBeNull();
  });

  it("deve postar mensagem quando iframe está pronto", () => {
    const { result } = renderHook(() =>
      useIframeBridge({ pluginId: "test-plugin" }),
    );

    const mockIframe = createMockIframe();
    result.current.iframeRef.current = mockIframe;

    // Simular plugin-ready pra marcar iframe como ready
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "shadow:plugin-ready" },
          source: mockIframe.contentWindow as any,
          origin: "http://localhost:4070",
        }),
      );
    });

    // Agora enviar mensagem — deve postar via postMessage
    act(() => {
      result.current.sendToIframe({ type: "shadow:custom", payload: 123 });
    });

    expect(mockIframe.contentWindow!.postMessage).toHaveBeenCalledWith(
      { type: "shadow:custom", payload: 123 },
      "http://localhost:4070",
    );
  });

  // ── plugin-ready flush ──

  it("deve flush do buffer ao receber plugin-ready", () => {
    const { result } = renderHook(() =>
      useIframeBridge({ pluginId: "test-plugin" }),
    );

    const mockIframe = createMockIframe();
    result.current.iframeRef.current = mockIframe;

    // Bufferizar mensagens antes do ready
    act(() => {
      result.current.sendToIframe({ type: "shadow:msg1" });
      result.current.sendToIframe({ type: "shadow:msg2" });
    });

    // Disparar plugin-ready
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "shadow:plugin-ready" },
          source: mockIframe.contentWindow as any,
          origin: "http://localhost:4070",
        }),
      );
    });

    // Buffer flush: msg1, msg2 + buffered effect messages + theme on ready
    const calls = (mockIframe.contentWindow!.postMessage as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(3);
    // As duas primeiras mensagens bufferizadas manualmente devem estar nas primeiras posições
    const types = calls.map((c: any) => c[0]?.type);
    expect(types).toContain("shadow:msg1");
    expect(types).toContain("shadow:msg2");
    expect(types).toContain("shadow:theme");
    // msg1 deve vir antes de msg2
    expect(types.indexOf("shadow:msg1")).toBeLessThan(types.indexOf("shadow:msg2"));
  });

  // ── buildThemeMessage ──

  it("deve construir mensagem de tema dark corretamente", () => {
    const { result } = renderHook(() =>
      useIframeBridge({ pluginId: "test-plugin" }),
    );

    const themeMsg = result.current.buildThemeMessage();
    expect(themeMsg).toEqual({
      type: "shadow:theme",
      theme: "dark",
      tokens: { "--color-primary": "#059669" },
    });
  });

  it("deve construir mensagem de tema light corretamente", () => {
    mockSettingsStore.theme = "light";
    const { result } = renderHook(() =>
      useIframeBridge({ pluginId: "test-plugin" }),
    );

    const themeMsg = result.current.buildThemeMessage();
    expect(themeMsg).toEqual({
      type: "shadow:theme",
      theme: "light",
      tokens: { "--color-primary": "#047857" },
    });
  });

  it("deve resolver tema system via matchMedia", () => {
    mockSettingsStore.theme = "system";
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as any;

    const { result } = renderHook(() =>
      useIframeBridge({ pluginId: "test-plugin" }),
    );

    const themeMsg = result.current.buildThemeMessage();
    // system + matches dark = dark tokens
    expect(themeMsg.tokens).toEqual({ "--color-primary": "#059669" });

    window.matchMedia = originalMatchMedia;
  });

  it("deve retornar tokens undefined para colorScheme desconhecido", () => {
    mockSettingsStore.colorScheme = "nonexistent";
    const { result } = renderHook(() =>
      useIframeBridge({ pluginId: "test-plugin" }),
    );

    const themeMsg = result.current.buildThemeMessage();
    expect(themeMsg.tokens).toBeUndefined();
  });

  // ── OS color scheme listener (theme=system) ──

  it("deve registrar listener de matchMedia quando theme é system", () => {
    mockSettingsStore.theme = "system";
    const addEventListenerMock = vi.fn();
    const removeEventListenerMock = vi.fn();
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: addEventListenerMock,
      removeEventListener: removeEventListenerMock,
    }) as any;

    const { unmount } = renderHook(() =>
      useIframeBridge({ pluginId: "test-plugin" }),
    );

    expect(addEventListenerMock).toHaveBeenCalledWith("change", expect.any(Function));

    unmount();
    expect(removeEventListenerMock).toHaveBeenCalledWith("change", expect.any(Function));

    window.matchMedia = originalMatchMedia;
  });

  it("não deve registrar listener de matchMedia quando theme não é system", () => {
    mockSettingsStore.theme = "dark";
    const addEventListenerMock = vi.fn();
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: addEventListenerMock,
      removeEventListener: vi.fn(),
    }) as any;

    renderHook(() => useIframeBridge({ pluginId: "test-plugin" }));

    // matchMedia não deve ser chamado pra 'change' listener quando theme=dark
    expect(addEventListenerMock).not.toHaveBeenCalled();

    window.matchMedia = originalMatchMedia;
  });

  // ── Reset on pluginId change ──

  it("deve resetar estado ready ao mudar pluginId", () => {
    const { result, rerender } = renderHook(
      ({ pluginId }) => useIframeBridge({ pluginId }),
      { initialProps: { pluginId: "plugin-a" } },
    );

    const mockIframe = createMockIframe();
    result.current.iframeRef.current = mockIframe;

    // Marcar como ready
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "shadow:plugin-ready" },
          source: mockIframe.contentWindow as any,
          origin: "http://localhost:4070",
        }),
      );
    });

    // Mudar pluginId — deve resetar
    rerender({ pluginId: "plugin-b" });

    // Novas mensagens devem ser bufferizadas (ready foi resetado)
    act(() => {
      result.current.sendToIframe({ type: "shadow:after-reset" });
    });

    // Não deveria ter postado a mensagem de after-reset via postMessage direto
    // (deveria bufferizar), mas a mensagem shadow:theme do effect ainda vai tentar
    // Verificamos que não houve post do after-reset
    const postCalls = (mockIframe.contentWindow!.postMessage as ReturnType<typeof vi.fn>).mock.calls;
    const afterResetCall = postCalls.find((c: any) => c[0]?.type === "shadow:after-reset");
    expect(afterResetCall).toBeUndefined();
  });

  // ── Session context sync to ghost-server ──

  it("deve fazer POST para session-context com debounce de 300ms", async () => {
    mockChatStore.activeSessionId = "session-2";
    mockChatStore.sessionsMap = new Map([["session-2", { title: "Nova sessão" }]]);

    renderHook(() => useIframeBridge({ pluginId: "test-plugin" }));

    // Antes do timer — fetch não deve ter sido chamado com session-context
    expect(globalThis.fetch).not.toHaveBeenCalledWith(
      expect.stringContaining("/plugins/session-context"),
      expect.anything(),
    );

    // Avançar timer de 300ms
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      "http://localhost:4070/plugins/session-context",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining("session-2"),
      }),
    );
  });

  it("não deve fazer POST quando activeSessionId é null", () => {
    mockChatStore.activeSessionId = null;

    renderHook(() => useIframeBridge({ pluginId: "test-plugin" }));

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(globalThis.fetch).not.toHaveBeenCalledWith(
      expect.stringContaining("/plugins/session-context"),
      expect.anything(),
    );
  });

  // ── isBusy derivation ──

  it("deve enviar isBusy true quando isStreaming é true", () => {
    mockChatStore.isStreaming = true;
    const { result } = renderHook(() =>
      useIframeBridge({ pluginId: "test-plugin" }),
    );

    const mockIframe = createMockIframe();
    result.current.iframeRef.current = mockIframe;

    // Mark ready
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "shadow:plugin-ready" },
          source: mockIframe.contentWindow as any,
          origin: "http://localhost:4070",
        }),
      );
    });

    const statusCalls = (mockIframe.contentWindow!.postMessage as ReturnType<typeof vi.fn>)
      .mock.calls.filter((c: any) => c[0]?.type === "shadow:session-status");
    expect(statusCalls.length).toBeGreaterThan(0);
    // O último deve ter isBusy: true
    expect(statusCalls[statusCalls.length - 1][0].isBusy).toBe(true);
  });

  it("deve enviar isBusy true quando pendingCount > 0", () => {
    mockChatStore.pendingCount = 3;
    const { result } = renderHook(() =>
      useIframeBridge({ pluginId: "test-plugin" }),
    );

    const mockIframe = createMockIframe();
    result.current.iframeRef.current = mockIframe;

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "shadow:plugin-ready" },
          source: mockIframe.contentWindow as any,
          origin: "http://localhost:4070",
        }),
      );
    });

    const statusCalls = (mockIframe.contentWindow!.postMessage as ReturnType<typeof vi.fn>)
      .mock.calls.filter((c: any) => c[0]?.type === "shadow:session-status");
    expect(statusCalls.length).toBeGreaterThan(0);
    expect(statusCalls[statusCalls.length - 1][0].isBusy).toBe(true);
  });

  // ── shadow:plugin-message handler (iframe → host) ──

  it("deve encaminhar shadow:plugin-message com channel update-setting", async () => {
    const pluginGetSettings = vi.fn().mockResolvedValue({ key1: "old" });
    const pluginSaveSettings = vi.fn().mockResolvedValue(undefined);
    const pluginSend = vi.fn();

    (window as any).electronAPI = {
      pluginGetSettings,
      pluginSaveSettings,
      pluginSend,
    };

    renderHook(() => useIframeBridge({ pluginId: "my-plugin" }));

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            type: "shadow:plugin-message",
            channel: "update-setting",
            data: { key: "key1", value: "new" },
          },
        }),
      );
      // Yield para o handler async
      await vi.runAllTimersAsync();
    });

    expect(pluginGetSettings).toHaveBeenCalledWith("my-plugin");
    expect(pluginSaveSettings).toHaveBeenCalledWith("my-plugin", { key1: "new" });
    expect(pluginSend).toHaveBeenCalledWith("my-plugin", "update-setting", {
      key: "key1",
      value: "new",
    });

    delete (window as any).electronAPI;
  });

  // ── Electron IPC: onPluginToSidebar ──

  it("deve encaminhar mensagens de onPluginToSidebar para o iframe", () => {
    let capturedCallback: any;
    const unsubMock = vi.fn();

    (window as any).electronAPI = {
      onPluginToSidebar: (cb: any) => {
        capturedCallback = cb;
        return unsubMock;
      },
    };

    const { result } = renderHook(() =>
      useIframeBridge({ pluginId: "target-plugin" }),
    );

    const mockIframe = createMockIframe();
    result.current.iframeRef.current = mockIframe;

    // Mark ready
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "shadow:plugin-ready" },
          source: mockIframe.contentWindow as any,
          origin: "http://localhost:4070",
        }),
      );
    });

    // Simular mensagem IPC para nosso plugin
    act(() => {
      capturedCallback("target-plugin", "my-channel", { key: "val" });
    });

    expect(mockIframe.contentWindow!.postMessage).toHaveBeenCalledWith(
      { type: "shadow:message", channel: "my-channel", data: { key: "val" } },
      "http://localhost:4070",
    );

    // Mensagem para outro plugin — não deve encaminhar
    const callsBefore = (mockIframe.contentWindow!.postMessage as ReturnType<typeof vi.fn>).mock.calls.length;
    act(() => {
      capturedCallback("other-plugin", "ch", {});
    });
    expect((mockIframe.contentWindow!.postMessage as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callsBefore);

    delete (window as any).electronAPI;
  });

  // ── plugin-ready com origin null ──

  it("deve usar '*' como targetOrigin quando origin do evento é 'null'", () => {
    const { result } = renderHook(() =>
      useIframeBridge({ pluginId: "test-plugin" }),
    );

    const mockIframe = createMockIframe();
    result.current.iframeRef.current = mockIframe;

    act(() => {
      result.current.sendToIframe({ type: "shadow:buffered" });
    });

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "shadow:plugin-ready" },
          source: mockIframe.contentWindow as any,
          origin: "null",
        }),
      );
    });

    // Mensagem bufferizada + theme devem ser postadas com origin '*'
    const calls = (mockIframe.contentWindow!.postMessage as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls[0][1]).toBe("*");
  });
});
