/**
 * RequirementsTab — testes complementares de cobertura.
 *
 * Cenários NÃO cobertos no teste principal:
 * - Plataforma linux → "Linux"
 * - Plataforma windows → "Windows"
 * - Dep com status error: exibe "Tentar novamente" na row
 * - SSE output com evento "output" e "status" (done/error)
 * - Expandir/recolher terminal output
 * - HTTP error com body JSON
 * - Pluralização "requisitos pendentes" (plural)
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

import { RequirementsTab } from "../RequirementsTab";

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

const MULTI_MISSING = {
  dependencies: [
    { id: "node", name: "Node.js", description: "JS runtime", installed: false, required: true, installable: true },
    { id: "go", name: "Go", description: "Go lang", installed: false, required: true, installable: true },
    { id: "git", name: "Git", description: "Version control", installed: true, version: "2.40.0", required: true },
  ],
  allMet: false,
  platform: "linux",
};

describe("RequirementsTab — cobertura complementar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
  });

  afterEach(cleanup);

  it("plataforma linux exibe 'Linux'", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ ...MULTI_MISSING, platform: "linux" }),
    });
    render(<RequirementsTab />);
    await flushPromises();
    expect(screen.getByText(/Linux/)).toBeInTheDocument();
  });

  it("plataforma windows exibe 'Windows'", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ ...MULTI_MISSING, platform: "windows" }),
    });
    render(<RequirementsTab />);
    await flushPromises();
    expect(screen.getByText(/Windows/)).toBeInTheDocument();
  });

  it("pluralização: 2 requisitos pendentes", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(MULTI_MISSING),
    });
    render(<RequirementsTab />);
    await flushPromises();
    expect(screen.getByText(/2 requisitos pendentes/)).toBeInTheDocument();
  });

  it("instalar dep com SSE output event mostra texto no terminal", async () => {
    const sseBody = [
      "event: output\n",
      'data: {"text":"$ brew install node"}\n',
      "\n",
      "event: output\n",
      'data: {"text":"✓ Installed"}\n',
      "\n",
      "event: status\n",
      'data: {"status":"done"}\n',
      "\n",
    ].join("");

    const encoder = new TextEncoder();
    const encoded = encoder.encode(sseBody);

    const readerDone = false;
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(MULTI_MISSING),
      })
      .mockResolvedValueOnce({
        ok: true,
        body: {
          getReader: () => ({
            read: vi.fn()
              .mockResolvedValueOnce({ done: false, value: encoded })
              .mockResolvedValueOnce({ done: true, value: undefined }),
          }),
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          dependencies: [
            { id: "node", name: "Node.js", description: "JS runtime", installed: true, version: "20.0.0", required: true },
            { id: "go", name: "Go", description: "Go lang", installed: false, required: true, installable: true },
            { id: "git", name: "Git", description: "Version control", installed: true, version: "2.40.0", required: true },
          ],
          allMet: false,
          platform: "linux",
        }),
      });

    render(<RequirementsTab />);
    await flushPromises();

    // Click instalar no primeiro dep não instalado
    const installBtns = screen.getAllByText("Instalar");
    fireEvent.click(installBtns[0]);

    await flushPromises();
    // Aguardar processamento SSE
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });

    // Terminal deve estar expandido com output
    expect(screen.getByText("$ brew install node")).toBeInTheDocument();
    expect(screen.getByText("✓ Installed")).toBeInTheDocument();
  });

  it("instalar dep com HTTP error mostra erro na row", async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(MULTI_MISSING),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: () => Promise.resolve({ error: "Install failed" }),
      });

    render(<RequirementsTab />);
    await flushPromises();

    const installBtns = screen.getAllByText("Instalar");
    fireEvent.click(installBtns[0]);

    await flushPromises();
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });

    // Deve mostrar "Tentar novamente" na row do dep com erro
    expect(screen.getByText("Tentar novamente")).toBeInTheDocument();
  });
});
