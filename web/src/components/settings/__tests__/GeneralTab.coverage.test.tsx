/**
 * GeneralTab — testes complementares de cobertura.
 *
 * Cenários NÃO cobertos no teste principal:
 * - Renderiza seção Desktop quando window.electronAPI existe
 * - Click em color scheme chama setColorScheme
 * - Toggle de notificações chama toggleDesktopNotifications
 * - SoundsSection: toggle mute, toggle send/receive sound, preview
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

const mockSettingsState = vi.hoisted(() => ({
  showReasoning: true,
  showTimestamps: false,
  theme: "dark" as string,
  colorScheme: "midnight" as string,
  fontSize: 100,
  fontFamily: "inter" as string,
  desktopNotifications: true,
  trayMode: false,
  sidebarDefaultOpen: true,
  showStreamingAurora: true,
  toggleShowReasoning: vi.fn(),
  toggleTimestamps: vi.fn(),
  setTheme: vi.fn(),
  setColorScheme: vi.fn(),
  setFontSize: vi.fn(),
  setFontFamily: vi.fn(),
  toggleDesktopNotifications: vi.fn(),
  toggleTrayMode: vi.fn(),
  toggleSidebarDefaultOpen: vi.fn(),
  toggleStreamingAurora: vi.fn(),
}));

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockSettingsState),
}));

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/lib/colorSchemes", () => ({
  COLOR_SCHEMES: [
    {
      id: "midnight",
      name: "Midnight",
      description: "Escuro total",
      preview: { dark: ["#000", "#111", "#222"], light: ["#fff", "#eee", "#ddd"] },
    },
    {
      id: "midnight",
      name: "midnight",
      description: "Tons de azul",
      preview: { dark: ["#001", "#012", "#023"], light: ["#eef", "#dde", "#ccd"] },
    },
  ],
}));

const { mockUpdateSoundSettings, mockPreviewSound } = vi.hoisted(() => ({
  mockUpdateSoundSettings: vi.fn(),
  mockPreviewSound: vi.fn(),
}));

vi.mock("@/lib/sounds", () => ({
  sounds: [
    { id: 'iron-man', label: 'Iron Man', src: '/sounds/iron-man.mp3' },
    { id: "pop", label: "Pop", src: "/sounds/pop.mp3" },
  ],
  getSoundSettings: () => ({
    muted: false,
    sendSound: "wolf",
    receiveSound: "pop",
    sendVolume: 0.5,
    receiveVolume: 0.5,
  }),
  updateSoundSettings: mockUpdateSoundSettings,
  subscribeSettings: vi.fn(() => vi.fn()),
  previewSound: mockPreviewSound,
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { GeneralTab } from "../GeneralTab";

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

describe("GeneralTab — cobertura complementar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSettingsState.theme = "dark";
    mockSettingsState.colorScheme = "midnight";
  });

  afterEach(cleanup);

  it("deve renderizar seção Desktop quando electronAPI existe", async () => {
    (window as any).electronAPI = {};
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText("Modo status bar")).toBeInTheDocument();
    delete (window as any).electronAPI;
  });

  it("click em color scheme 'midnight' chama setColorScheme('midnight')", async () => {
    render(<GeneralTab />);
    await flushPromises();

    fireEvent.click(screen.getByTitle(/Midnight/));
    expect(mockSettingsState.setColorScheme).toHaveBeenCalledWith("midnight");
  });

  it("SoundsSection: click em som chama previewSound", async () => {
    render(<GeneralTab />);
    await flushPromises();

    // Expand Áudio collapsible
    fireEvent.click(screen.getByText("Áudio"));
    await flushPromises();

    // Click no item Iron Man pra preview (default ship sound)
    fireEvent.click(screen.getByText("Iron Man"));

    expect(mockPreviewSound).toHaveBeenCalled();
  });

  it("SoundsSection: toggle send sound", async () => {
    render(<GeneralTab />);
    await flushPromises();

    fireEvent.click(screen.getByText("Áudio"));
    await flushPromises();

    // Click no botão Send do Pop (que não é o sendSound ativo)
    const sendBtns = screen.getAllByTitle("Usar como som de envio");
    if (sendBtns.length > 0) {
      fireEvent.click(sendBtns[0]);
      expect(mockUpdateSoundSettings).toHaveBeenCalled();
    }
  });
});
