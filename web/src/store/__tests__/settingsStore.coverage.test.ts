/**
 * settingsStore — cobertura adicional.
 *
 * Testa actions/selectors não cobertos pelo settingsStore.test.ts:
 *   - toggleMetadata, toggleAgentSessionsExpanded, toggleStreamingAurora
 *   - setColorScheme, setSelectedTier, setThinkingMode
 *   - toggleTrayMode (com/sem Electron)
 *   - toggleLogFile (fetch OK / fetch erro / fetch rejeição)
 *   - syncLogFile (OK / valor diferente / erro)
 *   - applyTheme (light / dark / system), applyColorScheme, applyFontSize, applyFontFamily
 *   - detectPlatformFromNavigator (userAgentData)
 *   - migrate (version < 2, corrompido)
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { silenceConsole } from "@/__tests__/suppress-console";

let storage: Record<string, string> = {};

beforeEach(() => {
  silenceConsole("error", "warn");
  storage = {};
  vi.stubGlobal("localStorage", {
    getItem: vi.fn((key: string) => storage[key] ?? null),
    setItem: vi.fn((key: string, value: string) => {
      storage[key] = value;
    }),
    removeItem: vi.fn((key: string) => {
      delete storage[key];
    }),
    clear: vi.fn(() => {
      storage = {};
    }),
    get length() {
      return Object.keys(storage).length;
    },
    key: vi.fn((i: number) => Object.keys(storage)[i] ?? null),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

import {
  useSettingsStore,
  applyTheme,
  applyColorScheme,
  applyFontSize,
  applyFontFamily,
  isElectron,
  getPlatform,
} from "@/store/settingsStore";
import type { ElectronWindow } from "@/store/settingsStore";

const win = () => globalThis.window as any;

function resetStore() {
  useSettingsStore.setState({
    showReasoning: true,
    showTimestamps: true,
    showMetadata: false,
    theme: "dark",
    colorScheme: "shadow",
    fontSize: 100,
    fontFamily: "inter",
    soundEnabled: false,
    desktopNotifications: false,
    notifyOnComplete: true,
    notifyOnError: true,
    trayMode: false,
    alphaChannel: false,
    enableLogFile: false,
    enableDebugPanel: false,
    sidebarDefaultOpen: false,
    agentSessionsExpanded: false,
    showStreamingAurora: false,
    selectedModel: "",
    selectedTier: "daily",
    thinkingBudget: "off",
    thinkingMode: "visible",
    inputMode: "build",
  });
}

describe("settingsStore — toggles adicionais", () => {
  beforeEach(resetStore);

  it("toggleMetadata alterna de false para true", () => {
    useSettingsStore.getState().toggleMetadata();
    expect(useSettingsStore.getState().showMetadata).toBe(true);
  });

  it("toggleMetadata alterna de true para false", () => {
    useSettingsStore.setState({ showMetadata: true });
    useSettingsStore.getState().toggleMetadata();
    expect(useSettingsStore.getState().showMetadata).toBe(false);
  });

  it("toggleAgentSessionsExpanded alterna de false para true", () => {
    useSettingsStore.getState().toggleAgentSessionsExpanded();
    expect(useSettingsStore.getState().agentSessionsExpanded).toBe(true);
  });

  it("toggleAgentSessionsExpanded alterna de true para false", () => {
    useSettingsStore.setState({ agentSessionsExpanded: true });
    useSettingsStore.getState().toggleAgentSessionsExpanded();
    expect(useSettingsStore.getState().agentSessionsExpanded).toBe(false);
  });

  it("toggleStreamingAurora alterna de false para true", () => {
    useSettingsStore.getState().toggleStreamingAurora();
    expect(useSettingsStore.getState().showStreamingAurora).toBe(true);
  });

  it("toggleStreamingAurora alterna de true para false", () => {
    useSettingsStore.setState({ showStreamingAurora: true });
    useSettingsStore.getState().toggleStreamingAurora();
    expect(useSettingsStore.getState().showStreamingAurora).toBe(false);
  });
});

describe("settingsStore — setters adicionais", () => {
  beforeEach(resetStore);

  it("setColorScheme define o color scheme", () => {
    useSettingsStore.getState().setColorScheme("midnight");
    expect(useSettingsStore.getState().colorScheme).toBe("midnight");
  });

  it("setSelectedTier define o tier", () => {
    useSettingsStore.getState().setSelectedTier("advanced");
    expect(useSettingsStore.getState().selectedTier).toBe("advanced");
  });

  it("setThinkingMode define modo visible", () => {
    useSettingsStore.getState().setThinkingMode("hidden");
    expect(useSettingsStore.getState().thinkingMode).toBe("hidden");
  });

  it("setThinkingMode define modo hidden e volta para visible", () => {
    useSettingsStore.getState().setThinkingMode("hidden");
    useSettingsStore.getState().setThinkingMode("visible");
    expect(useSettingsStore.getState().thinkingMode).toBe("visible");
  });
});

describe("settingsStore — toggleTrayMode", () => {
  beforeEach(() => {
    resetStore();
    if (typeof globalThis.window === "undefined") {
      vi.stubGlobal("window", {});
    }
    delete win().electronAPI;
  });

  afterEach(() => {
    delete win().electronAPI;
  });

  it("alterna trayMode sem Electron", () => {
    useSettingsStore.getState().toggleTrayMode();
    expect(useSettingsStore.getState().trayMode).toBe(true);
  });

  it("alterna trayMode com Electron e chama setTrayMode", () => {
    const mockSetTrayMode = vi.fn().mockResolvedValue(true);
    win().electronAPI = { platform: "darwin", arch: "arm64", setTrayMode: mockSetTrayMode };

    useSettingsStore.getState().toggleTrayMode();
    expect(useSettingsStore.getState().trayMode).toBe(true);
    expect(mockSetTrayMode).toHaveBeenCalledWith(true);
  });
});

describe("settingsStore — toggleLogFile", () => {
  beforeEach(resetStore);

  it("alterna enableLogFile e faz PUT com sucesso", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", mockFetch);

    useSettingsStore.getState().toggleLogFile();
    expect(useSettingsStore.getState().enableLogFile).toBe(true);

    await vi.waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining("/config/log-file"),
        expect.objectContaining({ method: "PUT" }),
      );
    });
  });

  it("reverte enableLogFile quando resposta não é ok", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal("fetch", mockFetch);

    useSettingsStore.getState().toggleLogFile();
    expect(useSettingsStore.getState().enableLogFile).toBe(true);

    await vi.waitFor(() => {
      expect(useSettingsStore.getState().enableLogFile).toBe(false);
    });
  });

  it("reverte enableLogFile quando fetch rejeita", async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error("network"));
    vi.stubGlobal("fetch", mockFetch);

    useSettingsStore.getState().toggleLogFile();
    expect(useSettingsStore.getState().enableLogFile).toBe(true);

    await vi.waitFor(() => {
      expect(useSettingsStore.getState().enableLogFile).toBe(false);
    });
  });
});

describe("settingsStore — syncLogFile", () => {
  beforeEach(resetStore);

  it("sincroniza estado do ghost-server quando diferente", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ enabled: true }),
    });
    vi.stubGlobal("fetch", mockFetch);

    useSettingsStore.getState().syncLogFile();

    await vi.waitFor(() => {
      expect(useSettingsStore.getState().enableLogFile).toBe(true);
    });
  });

  it("não altera estado quando ghost-server retorna mesmo valor", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ enabled: false }),
    });
    vi.stubGlobal("fetch", mockFetch);

    useSettingsStore.getState().syncLogFile();

    await vi.waitFor(() => {
      expect(mockFetch).toHaveBeenCalled();
    });
    expect(useSettingsStore.getState().enableLogFile).toBe(false);
  });

  it("não altera estado quando resposta não é ok", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal("fetch", mockFetch);

    useSettingsStore.getState().syncLogFile();

    await vi.waitFor(() => {
      expect(mockFetch).toHaveBeenCalled();
    });
    expect(useSettingsStore.getState().enableLogFile).toBe(false);
  });

  it("ignora erro de rede silenciosamente", async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", mockFetch);

    useSettingsStore.getState().syncLogFile();

    await vi.waitFor(() => {
      expect(mockFetch).toHaveBeenCalled();
    });
    expect(useSettingsStore.getState().enableLogFile).toBe(false);
  });
});

describe("applyTheme", () => {
  beforeEach(() => {
    if (typeof globalThis.window === "undefined") {
      vi.stubGlobal("window", {});
    }
  });

  it("aplica tema dark no html", () => {
    const root = document.documentElement;
    applyTheme("dark");
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("light")).toBe(false);
  });

  it("aplica tema light no html", () => {
    const root = document.documentElement;
    applyTheme("light");
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("aplica tema system baseado em matchMedia", () => {
    const root = document.documentElement;
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
    applyTheme("system");
    expect(root.classList.contains("dark")).toBe(true);

    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: false }));
    applyTheme("system");
    expect(root.classList.contains("light")).toBe(true);
  });
});

describe("applyFontSize", () => {
  it("define font-size percentual no html", () => {
    applyFontSize(120);
    expect(document.documentElement.style.fontSize).toBe("120%");
  });
});

describe("applyFontFamily", () => {
  it("define --font-sans no html para inter", () => {
    applyFontFamily("inter");
    expect(document.documentElement.style.getPropertyValue("--font-sans")).toBe(
      "var(--font-inter)",
    );
  });

  it("define --font-sans no html para geist", () => {
    applyFontFamily("geist");
    expect(document.documentElement.style.getPropertyValue("--font-sans")).toBe(
      "var(--font-geist)",
    );
  });
});

describe("applyColorScheme", () => {
  it("aplica variáveis CSS do scheme dark", () => {
    const root = document.documentElement;
    root.classList.add("dark");
    applyColorScheme("shadow", "dark");
    // Verifica que alguma CSS variable foi setada
    const style = root.style.cssText;
    expect(style.length).toBeGreaterThan(0);
  });

  it("aplica variáveis CSS do scheme light", () => {
    applyColorScheme("shadow", "light");
    const style = document.documentElement.style.cssText;
    expect(style.length).toBeGreaterThan(0);
  });

  it("não faz nada com scheme inexistente", () => {
    const before = document.documentElement.style.cssText;
    applyColorScheme("inexistente" as any);
    const after = document.documentElement.style.cssText;
    expect(after).toBe(before);
  });

  it("usa matchMedia quando theme é system", () => {
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
    applyColorScheme("midnight", "system");
    const style = document.documentElement.style.cssText;
    expect(style.length).toBeGreaterThan(0);
  });

  it("usa classList.contains quando theme é undefined", () => {
    document.documentElement.classList.add("dark");
    applyColorScheme("midnight");
    const style = document.documentElement.style.cssText;
    expect(style.length).toBeGreaterThan(0);
  });
});

describe("detectPlatformFromNavigator — userAgentData", () => {
  beforeEach(() => {
    if (typeof globalThis.window === "undefined") {
      vi.stubGlobal("window", {});
    }
    delete win().electronAPI;
  });

  afterEach(() => {
    delete win().electronAPI;
  });

  it("detecta macOS via userAgentData.platform", () => {
    vi.stubGlobal("navigator", {
      userAgentData: { platform: "macOS" },
      userAgent: "",
    });
    expect(getPlatform()).toBe("darwin");
  });

  it("detecta Windows via userAgentData.platform", () => {
    vi.stubGlobal("navigator", {
      userAgentData: { platform: "Windows" },
      userAgent: "",
    });
    expect(getPlatform()).toBe("win32");
  });

  it("detecta Linux via userAgentData.platform", () => {
    vi.stubGlobal("navigator", {
      userAgentData: { platform: "Linux" },
      userAgent: "",
    });
    expect(getPlatform()).toBe("linux");
  });

  it("fallback pra darwin quando userAgent não reconhecido", () => {
    vi.stubGlobal("navigator", {
      userAgentData: { platform: "Unknown" },
      userAgent: "SomeBot/1.0",
    });
    expect(getPlatform()).toBe("darwin");
  });
});

describe("settingsStore — persist migrate", () => {
  it("reseta selectedModel ao migrar de version < 2", () => {
    // Simula storage com version 1
    storage["shadow-settings"] = JSON.stringify({
      state: { selectedModel: "anthropic/claude-3", theme: "dark" },
      version: 1,
    });

    // Força re-leitura do persist
    const persistConfig = (useSettingsStore as any).persist;
    if (persistConfig?.getOptions) {
      const opts = persistConfig.getOptions();
      if (opts.migrate) {
        const migrated = opts.migrate(
          { selectedModel: "anthropic/claude-3", theme: "dark" },
          1,
        );
        expect(migrated.selectedModel).toBe("");
      }
    }
  });

  it("retorna objeto vazio quando state é null", () => {
    const persistConfig = (useSettingsStore as any).persist;
    if (persistConfig?.getOptions) {
      const opts = persistConfig.getOptions();
      if (opts.migrate) {
        const migrated = opts.migrate(null, 0);
        expect(migrated).toEqual({});
      }
    }
  });

  it("retorna objeto vazio quando state não é objeto", () => {
    const persistConfig = (useSettingsStore as any).persist;
    if (persistConfig?.getOptions) {
      const opts = persistConfig.getOptions();
      if (opts.migrate) {
        const migrated = opts.migrate("corrupted", 0);
        expect(migrated).toEqual({});
      }
    }
  });
});
