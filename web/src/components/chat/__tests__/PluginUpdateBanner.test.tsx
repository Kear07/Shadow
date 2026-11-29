/**
 * Testes do PluginUpdateBanner — banner de notificação de update de plugins.
 *
 * Cenários cobertos:
 * - Não renderiza quando flag desabilitada
 * - Não renderiza quando não há plugins com update
 * - Renderiza banner com 1 plugin (texto singular)
 * - Renderiza banner com N plugins (texto plural + chevron)
 * - Expande/colapsa lista de plugins
 * - Lista mostra nome, versões e botão individual
 * - Botão "Depois" esconde o banner (dismiss)
 * - Botão "Atualizar tudo" chama installPlugin para cada plugin
 * - Botão individual "Atualizar" chama installPlugin para um plugin
 * - Estado "done" mostra banner verde com contagem
 * - Estado "done" auto-dismiss após 8s
 * - Botão "Dispensar" na done view esconde o banner
 * - Estado "error" mostra banner amarelo com retry
 * - Botão "Tentar novamente" chama installPlugin para plugins falhos
 * - Dismiss reseta quando novos updates aparecem (updatableKey muda)
 * - UpdatingView mostra progresso e plugins completados
 * - UpdatingView clamp do counter (não ultrapassa totalPlugins)
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, act, waitFor } from "@testing-library/react";

// ─── Mocks ──────────────────────────────────────────────────────────

const mockPluginState = {
  registry: [] as any[],
  isInstalling: false,
  installProgress: null as number | null,
  installDownloadInfo: null as any,
  installPlugin: vi.fn(),
  fetchRegistry: vi.fn(),
};

vi.mock("@/store/pluginStore", () => ({
  usePluginStore: (selector: (s: typeof mockPluginState) => unknown) =>
    selector(mockPluginState),
}));

const mockFlagsState = {
  isEnabled: vi.fn(() => true),
};

vi.mock("@/store/flagsStore", () => ({
  useFlagsStore: (selector: (s: typeof mockFlagsState) => unknown) =>
    selector(mockFlagsState),
}));

vi.mock("@/lib/flag-keys", () => ({
  FLAGS: {
    PLUGIN_UPDATE_BANNER: {
      key: "shadow_is_enable_plugin_update_banner",
      defaultValue: "true",
      description: "test",
    },
  },
}));

import { PluginUpdateBanner } from "../PluginUpdateBanner";

// ─── Helpers ────────────────────────────────────────────────────────

function makePlugin(
  id: string,
  name: string,
  installedVersion: string,
  version: string
) {
  return {
    id,
    name,
    version,
    description: "",
    downloadUrl: `https://example.com/${id}.zip`,
    installed: true,
    installedVersion,
    updateAvailable: true,
  };
}

const PLUGIN_A = makePlugin("sonarcloud", "SonarCloud", "1.2.0", "1.3.0");
const PLUGIN_B = makePlugin("tekton", "Tekton Pipelines", "2.0.1", "2.1.0");
const PLUGIN_C = makePlugin("dev-preview", "Dev Preview", "0.5.0", "0.6.0");

function setRegistry(plugins: any[]) {
  mockPluginState.registry = plugins;
}

// ─── Tests ──────────────────────────────────────────────────────────

describe("PluginUpdateBanner", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockPluginState.registry = [];
    mockPluginState.isInstalling = false;
    mockPluginState.installProgress = null;
    mockPluginState.installDownloadInfo = null;
    mockPluginState.installPlugin.mockReset();
    mockPluginState.fetchRegistry.mockReset();
    mockPluginState.installPlugin.mockResolvedValue({ id: "test" });
    mockPluginState.fetchRegistry.mockResolvedValue(undefined);
    mockFlagsState.isEnabled.mockReturnValue(true);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  // ── Visibilidade ──

  it("não renderiza quando flag está desabilitada", () => {
    mockFlagsState.isEnabled.mockReturnValue(false);
    setRegistry([PLUGIN_A]);
    const { container } = render(<PluginUpdateBanner />);
    expect(container.innerHTML).toBe("");
  });

  it("não renderiza quando não há plugins com update", () => {
    setRegistry([]);
    const { container } = render(<PluginUpdateBanner />);
    expect(container.innerHTML).toBe("");
  });

  it("não renderiza quando plugins estão instalados mas sem update", () => {
    setRegistry([{ ...PLUGIN_A, updateAvailable: false }]);
    const { container } = render(<PluginUpdateBanner />);
    expect(container.innerHTML).toBe("");
  });

  // ── Available — 1 plugin ──

  it("renderiza texto singular para 1 plugin", () => {
    setRegistry([PLUGIN_A]);
    render(<PluginUpdateBanner />);
    expect(screen.getByText(/SonarCloud.*tem atualização/)).toBeInTheDocument();
    expect(screen.getByText("Atualizar")).toBeInTheDocument();
    expect(screen.getByText("Depois")).toBeInTheDocument();
  });

  it("não mostra chevron para 1 plugin", () => {
    setRegistry([PLUGIN_A]);
    render(<PluginUpdateBanner />);
    expect(screen.queryByTestId("icon-chevron-down")).not.toBeInTheDocument();
  });

  // ── Available — N plugins ──

  it("renderiza texto plural para múltiplos plugins", () => {
    setRegistry([PLUGIN_A, PLUGIN_B, PLUGIN_C]);
    render(<PluginUpdateBanner />);
    expect(screen.getByText("3 plugins com atualização")).toBeInTheDocument();
    expect(screen.getByText("Atualizar tudo")).toBeInTheDocument();
  });

  it("mostra chevron para múltiplos plugins", () => {
    setRegistry([PLUGIN_A, PLUGIN_B]);
    render(<PluginUpdateBanner />);
    expect(screen.getByTestId("icon-chevron-down")).toBeInTheDocument();
  });

  it("mostra subtítulo de contexto", () => {
    setRegistry([PLUGIN_A]);
    render(<PluginUpdateBanner />);
    expect(screen.getByText("Atualize sem reiniciar o app")).toBeInTheDocument();
  });

  // ── Expand/Collapse ──

  it("expande lista ao clicar no título", () => {
    setRegistry([PLUGIN_A, PLUGIN_B]);
    render(<PluginUpdateBanner />);

    // Lista não visível inicialmente
    expect(screen.queryByText("1.2.0 → 1.3.0")).not.toBeInTheDocument();

    // Clicar no título
    fireEvent.click(screen.getByText("2 plugins com atualização"));

    // Lista visível
    expect(screen.getByText("SonarCloud")).toBeInTheDocument();
    expect(screen.getByText("1.2.0 → 1.3.0")).toBeInTheDocument();
    expect(screen.getByText("Tekton Pipelines")).toBeInTheDocument();
    expect(screen.getByText("2.0.1 → 2.1.0")).toBeInTheDocument();
  });

  it("colapsa lista ao clicar novamente no título", () => {
    setRegistry([PLUGIN_A, PLUGIN_B]);
    render(<PluginUpdateBanner />);

    fireEvent.click(screen.getByText("2 plugins com atualização"));
    expect(screen.getByText("1.2.0 → 1.3.0")).toBeInTheDocument();

    fireEvent.click(screen.getByText("2 plugins com atualização"));
    expect(screen.queryByText("1.2.0 → 1.3.0")).not.toBeInTheDocument();
  });

  it("mostra botões individuais de atualizar na lista expandida", () => {
    setRegistry([PLUGIN_A, PLUGIN_B]);
    render(<PluginUpdateBanner />);

    fireEvent.click(screen.getByText("2 plugins com atualização"));
    const updateButtons = screen.getAllByText("Atualizar");
    // "Atualizar tudo" + 2 individuais
    expect(updateButtons.length).toBe(2);
  });

  // ── Dismiss ──

  it("esconde banner ao clicar 'Depois'", () => {
    setRegistry([PLUGIN_A]);
    const { container } = render(<PluginUpdateBanner />);

    expect(screen.getByText(/SonarCloud.*tem atualização/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("Depois"));
    expect(container.innerHTML).toBe("");
  });

  // ── Update All ──

  it("chama installPlugin para cada plugin ao clicar 'Atualizar tudo'", async () => {
    setRegistry([PLUGIN_A, PLUGIN_B]);
    render(<PluginUpdateBanner />);

    await act(async () => {
      fireEvent.click(screen.getByText("Atualizar tudo"));
    });

    expect(mockPluginState.installPlugin).toHaveBeenCalledTimes(2);
    expect(mockPluginState.installPlugin).toHaveBeenCalledWith(
      PLUGIN_A.downloadUrl,
      PLUGIN_A.id
    );
    expect(mockPluginState.installPlugin).toHaveBeenCalledWith(
      PLUGIN_B.downloadUrl,
      PLUGIN_B.id
    );
    expect(mockPluginState.fetchRegistry).toHaveBeenCalled();
  });

  // ── Update Single ──

  it("chama installPlugin para um plugin individual", async () => {
    setRegistry([PLUGIN_A, PLUGIN_B]);
    render(<PluginUpdateBanner />);

    // Expandir lista
    fireEvent.click(screen.getByText("2 plugins com atualização"));

    // Clicar no primeiro botão individual "Atualizar"
    const updateButtons = screen.getAllByText("Atualizar");
    await act(async () => {
      fireEvent.click(updateButtons[0]);
    });

    expect(mockPluginState.installPlugin).toHaveBeenCalledTimes(1);
    expect(mockPluginState.installPlugin).toHaveBeenCalledWith(
      PLUGIN_A.downloadUrl,
      PLUGIN_A.id
    );
  });

  // ── Done View ──

  it("mostra banner verde de sucesso após atualizar", async () => {
    setRegistry([PLUGIN_A]);
    render(<PluginUpdateBanner />);

    await act(async () => {
      fireEvent.click(screen.getByText("Atualizar"));
    });

    expect(screen.getByText("1 plugin atualizado")).toBeInTheDocument();
    expect(
      screen.getByText("Tudo pronto, nenhum restart necessário")
    ).toBeInTheDocument();
    expect(screen.getByText("Dispensar")).toBeInTheDocument();
  });

  it("mostra plural na done view para múltiplos plugins", async () => {
    setRegistry([PLUGIN_A, PLUGIN_B]);
    render(<PluginUpdateBanner />);

    await act(async () => {
      fireEvent.click(screen.getByText("Atualizar tudo"));
    });

    expect(screen.getByText("2 plugins atualizados")).toBeInTheDocument();
  });

  it("auto-dismiss após 8s na done view", async () => {
    setRegistry([PLUGIN_A]);
    const { container } = render(<PluginUpdateBanner />);

    await act(async () => {
      fireEvent.click(screen.getByText("Atualizar"));
    });

    expect(screen.getByText("1 plugin atualizado")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(8000);
    });

    expect(container.innerHTML).toBe("");
  });

  it("esconde banner ao clicar 'Dispensar' na done view", async () => {
    setRegistry([PLUGIN_A]);
    const { container } = render(<PluginUpdateBanner />);

    await act(async () => {
      fireEvent.click(screen.getByText("Atualizar"));
    });

    fireEvent.click(screen.getByText("Dispensar"));
    expect(container.innerHTML).toBe("");
  });

  // ── Error View ──

  it("mostra banner de erro quando installPlugin falha", async () => {
    mockPluginState.installPlugin.mockResolvedValue(null);
    setRegistry([PLUGIN_A]);
    render(<PluginUpdateBanner />);

    await act(async () => {
      fireEvent.click(screen.getByText("Atualizar"));
    });

    expect(screen.getByText("1 plugin falhou")).toBeInTheDocument();
    expect(screen.getByText("Tentar novamente")).toBeInTheDocument();
  });

  it("mostra contagem mista quando alguns falham", async () => {
    mockPluginState.installPlugin
      .mockResolvedValueOnce({ id: "sonarcloud" }) // success
      .mockResolvedValueOnce(null); // fail
    setRegistry([PLUGIN_A, PLUGIN_B]);
    render(<PluginUpdateBanner />);

    await act(async () => {
      fireEvent.click(screen.getByText("Atualizar tudo"));
    });

    expect(screen.getByText("1 atualizado · 1 falhou")).toBeInTheDocument();
  });

  it("mostra nome e mensagem do erro", async () => {
    mockPluginState.installPlugin.mockResolvedValue(null);
    setRegistry([PLUGIN_A]);
    render(<PluginUpdateBanner />);

    await act(async () => {
      fireEvent.click(screen.getByText("Atualizar"));
    });

    expect(screen.getByText(/SonarCloud:/)).toBeInTheDocument();
    expect(screen.getByText(/Falha no download/)).toBeInTheDocument();
  });

  it("botão retry chama installPlugin para plugins falhos", async () => {
    mockPluginState.installPlugin
      .mockResolvedValueOnce(null) // first attempt fails
      .mockResolvedValueOnce({ id: "sonarcloud" }); // retry succeeds

    setRegistry([PLUGIN_A]);
    render(<PluginUpdateBanner />);

    // First attempt
    await act(async () => {
      fireEvent.click(screen.getByText("Atualizar"));
    });

    expect(screen.getByText("1 plugin falhou")).toBeInTheDocument();

    // Retry
    await act(async () => {
      fireEvent.click(screen.getByText("Tentar novamente"));
    });

    expect(mockPluginState.installPlugin).toHaveBeenCalledTimes(2);
  });

  it("esconde banner ao clicar 'Dispensar' na error view", async () => {
    mockPluginState.installPlugin.mockResolvedValue(null);
    setRegistry([PLUGIN_A]);
    const { container } = render(<PluginUpdateBanner />);

    await act(async () => {
      fireEvent.click(screen.getByText("Atualizar"));
    });

    fireEvent.click(screen.getByText("Dispensar"));
    expect(container.innerHTML).toBe("");
  });

  // ── UpdatingView ──

  it("mostra progresso durante update", async () => {
    let resolveInstall: (v: any) => void;
    mockPluginState.installPlugin.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveInstall = resolve;
        })
    );
    mockPluginState.installProgress = 50;

    setRegistry([PLUGIN_A]);
    render(<PluginUpdateBanner />);

    act(() => {
      fireEvent.click(screen.getByText("Atualizar"));
    });

    // Should show updating view
    expect(
      screen.getByText(/Atualizando 1 de 1 plugin/)
    ).toBeInTheDocument();

    // Resolve to move on
    await act(async () => {
      resolveInstall!({ id: "sonarcloud" });
    });
  });

  it("clamp do counter não ultrapassa totalPlugins", async () => {
    setRegistry([PLUGIN_A, PLUGIN_B]);
    render(<PluginUpdateBanner />);

    // Start update — installs resolve instantly
    await act(async () => {
      fireEvent.click(screen.getByText("Atualizar tudo"));
    });

    // Should show "2 plugins atualizados", not "3 de 2"
    expect(screen.getByText("2 plugins atualizados")).toBeInTheDocument();
  });

  // ── Dismiss reset ──

  it("reaparece quando novos updates são detectados após dismiss", () => {
    setRegistry([PLUGIN_A]);
    const { rerender, container } = render(<PluginUpdateBanner />);

    // Dismiss
    fireEvent.click(screen.getByText("Depois"));
    expect(container.innerHTML).toBe("");

    // New plugin with update appears (different key)
    setRegistry([PLUGIN_A, PLUGIN_B]);
    rerender(<PluginUpdateBanner />);

    expect(
      screen.getByText("2 plugins com atualização")
    ).toBeInTheDocument();
  });

  it("não reaparece quando mesmos plugins estão presentes após dismiss", () => {
    setRegistry([PLUGIN_A]);
    const { rerender, container } = render(<PluginUpdateBanner />);

    fireEvent.click(screen.getByText("Depois"));
    expect(container.innerHTML).toBe("");

    // Same plugins — no change in updatableKey
    setRegistry([PLUGIN_A]);
    rerender(<PluginUpdateBanner />);

    expect(container.innerHTML).toBe("");
  });

  // ── Disabled button during install ──

  it("desabilita botões durante instalação", () => {
    mockPluginState.isInstalling = true;
    setRegistry([PLUGIN_A, PLUGIN_B]);
    render(<PluginUpdateBanner />);

    const updateAllBtn = screen.getByText("Atualizar tudo").closest("button");
    expect(updateAllBtn).toBeDisabled();

    // Expand
    fireEvent.click(screen.getByText("2 plugins com atualização"));
    const individualBtns = screen.getAllByText("Atualizar");
    individualBtns.forEach((btn) => {
      expect(btn.closest("button")).toBeDisabled();
    });
  });

  // ── Error view — no errors available ──

  it("mostra mensagem genérica quando não há detalhes do erro", async () => {
    mockPluginState.installPlugin.mockResolvedValue(null);
    setRegistry([PLUGIN_A]);
    render(<PluginUpdateBanner />);

    await act(async () => {
      fireEvent.click(screen.getByText("Atualizar"));
    });

    expect(
      screen.getByText(/Falha no download/)
    ).toBeInTheDocument();
  });
});
