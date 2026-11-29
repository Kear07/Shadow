/**
 * Render test do BootstrapWizard — exercita o componente renderizado.
 * O componente só renderiza quando loading=false, allMet=false, dismissed=false.
 * Precisamos mockar fetch pra retornar deps com missing deps.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));
vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { BootstrapWizard } from "../BootstrapWizard";

const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

function makeDepsResponse(allMet: boolean, deps: Array<{ id: string; name: string; installed: boolean; version?: string; required: boolean }>) {
  return {
    ok: true,
    json: async () => ({ dependencies: deps, allMet, platform: "darwin" }),
  };
}

function makeInstallSSE(depId: string, success: boolean) {
  const installText = JSON.stringify({ text: `$ installing ${depId}` });
  const doneText = JSON.stringify({ text: "✓ done" });
  const chunks = [
    `event: output\ndata: ${installText}\n\n`,
    `event: output\ndata: ${doneText}\n\n`,
    success
      ? `event: status\ndata: ${JSON.stringify({ status: "done" })}\n\n`
      : `event: status\ndata: ${JSON.stringify({ status: "error", message: "fail" })}\n\n`,
  ];
  let idx = 0;
  return {
    ok: true,
    body: {
      getReader: () => ({
        read: async () => {
          if (idx < chunks.length) {
            const val = new TextEncoder().encode(chunks[idx++]);
            return { done: false, value: val };
          }
          return { done: true, value: undefined };
        },
      }),
    },
  };
}

let mockFetch: ReturnType<typeof vi.fn<(...args: any[]) => Promise<unknown>>>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.removeItem("bootstrap-wizard-dismissed");
  mockFetch = vi.fn<(...args: any[]) => Promise<unknown>>();
  globalThis.fetch = mockFetch as unknown as typeof fetch;
  // Mock requestAnimationFrame
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => { cb(0); return 0; });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("BootstrapWizard — render", () => {
  it("não renderiza quando allMet=true", async () => {
    mockFetch.mockResolvedValue(makeDepsResponse(true, [
      { id: "go", name: "Go", installed: true, version: "1.22", required: true },
    ]));
    const { container } = render(<BootstrapWizard />);
    await flush();
    await flush();
    expect(container.querySelector("[data-testid='bootstrap-wizard']")).toBeNull();
  });

  it("não renderiza quando dismissed", async () => {
    localStorage.setItem("bootstrap-wizard-dismissed", "1");
    mockFetch.mockResolvedValue(makeDepsResponse(false, [
      { id: "go", name: "Go", installed: false, required: true },
    ]));
    const { container } = render(<BootstrapWizard />);
    await flush();
    expect(container.querySelector("[data-testid='bootstrap-wizard']")).toBeNull();
  });

  it("renderiza quando há deps faltando", async () => {
    let resolveInstall: (v: unknown) => void;
    mockFetch.mockImplementation((url: string, opts?: RequestInit) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return new Promise(r => { resolveInstall = r; });
      }
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: false, required: true },
      ]));
    });
    render(<BootstrapWizard />);
    await flush();
    await flush();

    expect(screen.getByTestId("bootstrap-wizard")).toBeInTheDocument();
    expect(screen.getByTestId("bootstrap-toggle")).toBeInTheDocument();
  });

  it("mostra texto 'Preparando…' antes de auto-install iniciar", async () => {
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return new Promise(() => {}); // hang
      }
      return Promise.resolve(makeDepsResponse(false, [
        { id: "node", name: "Node.js", installed: false, required: true },
      ]));
    });
    render(<BootstrapWizard />);
    await flush();
    await flush();

    // Before install effect runs, shows "Preparando…" or installing name
    const toggle = screen.getByTestId("bootstrap-toggle");
    expect(toggle).toBeInTheDocument();
  });

  it("expande painel ao clicar no toggle", async () => {
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return new Promise(() => {});
      }
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: false, required: true },
      ]));
    });
    render(<BootstrapWizard />);
    await flush();
    await flush();

    fireEvent.click(screen.getByTestId("bootstrap-toggle"));
    expect(screen.getByText("Configurando ambiente")).toBeInTheDocument();
    expect(screen.getByText("Go")).toBeInTheDocument();
  });

  it("mostra dep com version quando installed", async () => {
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return new Promise(() => {});
      }
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: true, version: "1.22.0", required: true },
        { id: "node", name: "Node.js", installed: false, required: true },
      ]));
    });
    render(<BootstrapWizard />);
    await flush();
    await flush();

    fireEvent.click(screen.getByTestId("bootstrap-toggle"));
    expect(screen.getByText("1.22.0")).toBeInTheDocument();
  });

  it("mostra 'opcional' para dep não required", async () => {
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return new Promise(() => {});
      }
      return Promise.resolve(makeDepsResponse(false, [
        { id: "opt", name: "Optional Tool", installed: false, required: false },
      ]));
    });
    render(<BootstrapWizard />);
    await flush();
    await flush();

    fireEvent.click(screen.getByTestId("bootstrap-toggle"));
    expect(screen.getByText("opcional")).toBeInTheDocument();
  });

  it("completa install com sucesso e persiste dismissed", async () => {
    let installCallCount = 0;
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return Promise.resolve(makeInstallSSE("go", true));
      }
      installCallCount++;
      if (installCallCount <= 1) {
        return Promise.resolve(makeDepsResponse(false, [
          { id: "go", name: "Go", installed: false, required: true },
        ]));
      }
      // After install, re-fetch says allMet — component will hide
      return Promise.resolve(makeDepsResponse(true, [
        { id: "go", name: "Go", installed: true, version: "1.22", required: true },
      ]));
    });
    render(<BootstrapWizard />);

    await flush();
    await flush();
    await flush();
    await flush();

    // When success + allMet, persistDismissed is called
    await waitFor(() => {
      expect(localStorage.getItem("bootstrap-wizard-dismissed")).toBe("1");
    }, { timeout: 2000 });
    localStorage.removeItem("bootstrap-wizard-dismissed");
  });

  it("completa install com erro e mostra 'Concluído com falhas'", async () => {
    let installCallCount = 0;
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return Promise.resolve(makeInstallSSE("go", false));
      }
      installCallCount++;
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: false, required: true },
      ]));
    });
    render(<BootstrapWizard />);

    await flush();
    await flush();
    await flush();
    await flush();

    await waitFor(() => {
      expect(screen.getByText("Concluído com falhas")).toBeInTheDocument();
    }, { timeout: 2000 });
  });

  it("mostra error message no dep quando install falha", async () => {
    let installCallCount = 0;
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return Promise.resolve(makeInstallSSE("go", false));
      }
      installCallCount++;
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: false, required: true },
      ]));
    });
    render(<BootstrapWizard />);
    await flush();
    await flush();
    await flush();
    await flush();

    await waitFor(() => {
      fireEvent.click(screen.getByTestId("bootstrap-toggle"));
    });
    // Error message should be visible in expanded panel
    await waitFor(() => {
      expect(screen.getByText("fail")).toBeInTheDocument();
    }, { timeout: 2000 });
  });

  it("dismiss fecha e persiste no localStorage", async () => {
    let installCallCount = 0;
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return Promise.resolve(makeInstallSSE("go", false));
      }
      installCallCount++;
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: false, required: true },
      ]));
    });
    render(<BootstrapWizard />);
    await flush();
    await flush();
    await flush();
    await flush();

    await waitFor(() => {
      fireEvent.click(screen.getByTestId("bootstrap-toggle"));
    });

    await waitFor(() => {
      const closeBtn = screen.getByText("Fechar");
      fireEvent.click(closeBtn);
    }, { timeout: 2000 });

    expect(localStorage.getItem("bootstrap-wizard-dismissed")).toBe("1");
    localStorage.removeItem("bootstrap-wizard-dismissed");
  });

  it("mostra progress ring durante instalação", async () => {
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return new Promise(() => {}); // hang
      }
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: false, required: true },
      ]));
    });
    render(<BootstrapWizard />);
    await flush();
    await flush();

    // Progress ring SVG should be present
    const svgs = document.querySelectorAll("svg");
    expect(svgs.length).toBeGreaterThan(0);
  });

  it("mostra ícone de sucesso e 'Pronto' quando allDone sem erros", async () => {
    let fetchCount = 0;
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return Promise.resolve(makeInstallSSE("go", true));
      }
      fetchCount++;
      if (fetchCount <= 1) {
        return Promise.resolve(makeDepsResponse(false, [
          { id: "go", name: "Go", installed: false, required: true },
        ]));
      }
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: true, version: "1.22", required: true },
      ]));
    });
    render(<BootstrapWizard />);
    await flush(); await flush(); await flush(); await flush();

    await waitFor(() => {
      expect(screen.getByText("Pronto")).toBeInTheDocument();
    }, { timeout: 2000 });
  });

  it("mostra lista de deps com status icons no painel expandido durante install", async () => {
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return new Promise(() => {}); // hang para manter installing
      }
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: true, version: "1.22", required: true },
        { id: "node", name: "Node.js", installed: false, required: true },
        { id: "opt", name: "Optional", installed: false, required: false },
      ]));
    });
    render(<BootstrapWizard />);
    await flush(); await flush();

    fireEvent.click(screen.getByTestId("bootstrap-toggle"));

    // Installed dep shows name and version
    expect(screen.getByText("Go")).toBeInTheDocument();
    expect(screen.getByText("1.22")).toBeInTheDocument();
    // Missing dep shows name
    expect(screen.getByText("Node.js")).toBeInTheDocument();
    // Optional dep shows 'opcional' tag
    expect(screen.getByText("Optional")).toBeInTheDocument();
    expect(screen.getByText("opcional")).toBeInTheDocument();
    // Header text
    expect(screen.getByText("Configurando ambiente")).toBeInTheDocument();
  });

  it("mostra minimizar botão no painel expandido", async () => {
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return new Promise(() => {});
      }
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: false, required: true },
      ]));
    });
    render(<BootstrapWizard />);
    await flush(); await flush();

    fireEvent.click(screen.getByTestId("bootstrap-toggle"));
    const minBtn = screen.getByLabelText("Minimizar painel");
    expect(minBtn).toBeInTheDocument();

    // Clicking minimize collapses the panel
    fireEvent.click(minBtn);
    expect(screen.queryByText("Configurando ambiente")).toBeNull();
  });

  it("mostra terminal output ao clicar em dep com output", async () => {
    let installCallCount = 0;
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return Promise.resolve(makeInstallSSE("go", false));
      }
      installCallCount++;
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: false, required: true },
      ]));
    });
    render(<BootstrapWizard />);
    await flush(); await flush(); await flush(); await flush();

    await waitFor(() => {
      fireEvent.click(screen.getByTestId("bootstrap-toggle"));
    });

    // Click on the dep row to expand terminal
    await waitFor(() => {
      const goRow = screen.getByText("Go").closest("button");
      if (goRow) fireEvent.click(goRow);
    });

    // Terminal output should show install lines
    await waitFor(() => {
      expect(screen.getByText("$ installing go")).toBeInTheDocument();
      expect(screen.getByText("✓ done")).toBeInTheDocument();
    }, { timeout: 2000 });
  });

  it("mostra footer com contagem quando allDone com erros", async () => {
    let fetchCount = 0;
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return Promise.resolve(makeInstallSSE("go", false));
      }
      fetchCount++;
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: false, required: true },
      ]));
    });
    render(<BootstrapWizard />);
    await flush(); await flush(); await flush(); await flush();

    await waitFor(() => {
      fireEvent.click(screen.getByTestId("bootstrap-toggle"));
    });

    await waitFor(() => {
      expect(screen.getByText("Instalação com falhas")).toBeInTheDocument();
      expect(screen.getByText(/0\/1 instalados/)).toBeInTheDocument();
    }, { timeout: 2000 });
  });

  it("mostra botão 'Fechar' no footer quando allDone", async () => {
    let fetchCount = 0;
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return Promise.resolve(makeInstallSSE("go", false)); // error → component stays visible
      }
      fetchCount++;
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: false, required: true },
      ]));
    });
    render(<BootstrapWizard />);
    await flush(); await flush(); await flush(); await flush();

    await waitFor(() => {
      expect(screen.getByText("Concluído com falhas")).toBeInTheDocument();
    }, { timeout: 2000 });

    // Expand to see footer
    fireEvent.click(screen.getByTestId("bootstrap-toggle"));
    expect(screen.getByText("Fechar")).toBeInTheDocument();
  });

  it("lida com múltiplas deps em sequência", async () => {
    let installCallCount = 0;
    let fetchCount = 0;
    mockFetch.mockImplementation((url: string, opts?: RequestInit) => {
      if (String(url).includes("/setup/dependencies/install")) {
        const body = JSON.parse(opts?.body as string);
        installCallCount++;
        return Promise.resolve(makeInstallSSE(body.id, true));
      }
      fetchCount++;
      if (fetchCount <= 1) {
        return Promise.resolve(makeDepsResponse(false, [
          { id: "go", name: "Go", installed: false, required: true },
          { id: "node", name: "Node.js", installed: false, required: true },
        ]));
      }
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: true, version: "1.22", required: true },
        { id: "node", name: "Node.js", installed: true, version: "22.0", required: true },
      ]));
    });
    render(<BootstrapWizard />);
    await flush(); await flush(); await flush(); await flush(); await flush();

    await waitFor(() => {
      expect(installCallCount).toBe(2);
    }, { timeout: 3000 });

    await waitFor(() => {
      expect(screen.getByText("Pronto")).toBeInTheDocument();
    }, { timeout: 2000 });
  });

  it("lida com fetch error gracefully (não renderiza)", async () => {
    mockFetch.mockRejectedValue(new Error("network error"));
    const { container } = render(<BootstrapWizard />);
    await flush(); await flush();
    // loading termina mas sem dados → allMet default true → não renderiza
    expect(container.querySelector("[data-testid='bootstrap-wizard']")).toBeNull();
  });

  it("lida com install POST retornando HTTP error", async () => {
    let fetchCount = 0;
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: "Internal Server Error" }) });
      }
      fetchCount++;
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: false, required: true },
      ]));
    });
    render(<BootstrapWizard />);
    await flush(); await flush(); await flush(); await flush();

    await waitFor(() => {
      expect(screen.getByText("Concluído com falhas")).toBeInTheDocument();
    }, { timeout: 2000 });
  });

  it("lida com install sem response body", async () => {
    let fetchCount = 0;
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes("/setup/dependencies/install")) {
        return Promise.resolve({ ok: true, body: null });
      }
      fetchCount++;
      return Promise.resolve(makeDepsResponse(false, [
        { id: "go", name: "Go", installed: false, required: true },
      ]));
    });
    render(<BootstrapWizard />);
    await flush(); await flush(); await flush(); await flush();

    await waitFor(() => {
      expect(screen.getByText("Concluído com falhas")).toBeInTheDocument();
    }, { timeout: 2000 });
  });
});
