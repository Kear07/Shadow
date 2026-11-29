import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { SetupWizard } from "../SetupWizard";

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

const mockFetch = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.fetch = mockFetch;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SetupWizard", () => {
  it("deve renderizar no step 'connecting' inicialmente", () => {
    mockFetch.mockResolvedValue({ ok: false });
    render(<SetupWizard />);
    expect(screen.getByText(/Conectando ao Shadow/i)).toBeDefined();
  });

  it("deve exibir steps no painel esquerdo", () => {
    mockFetch.mockResolvedValue({ ok: false });
    render(<SetupWizard />);
    expect(screen.getByText("Provider")).toBeDefined();
    expect(screen.getByText("API Key")).toBeDefined();
    expect(screen.getByText("Pronto")).toBeDefined();
  });

  it("deve pular pra 'done' quando já está autenticado", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true }) // /healthz
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ anthropic: { authenticated: true } }),
      }); // /provider/auth

    const onComplete = vi.fn();
    render(<SetupWizard onComplete={onComplete} />);

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledOnce();
    }, { timeout: 3000 });
  });

  it("deve ir pra 'choose-provider' quando server está saudável mas não autenticado", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true }) // /healthz
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ anthropic: { authenticated: false } }),
      }); // /provider/auth

    render(<SetupWizard />);

    await waitFor(() => {
      expect(screen.getByText("Conectar provider de IA")).toBeDefined();
    }, { timeout: 3000 });
  });

  it("deve exibir opção Anthropic no choose-provider", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({}),
      });

    render(<SetupWizard />);

    await waitFor(() => {
      expect(screen.getByText("Anthropic")).toBeDefined();
    }, { timeout: 3000 });
  });

  it("deve ir pra auth-anthropic ao clicar em Anthropic", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({}),
      });

    render(<SetupWizard />);

    await waitFor(() => {
      expect(screen.getByText("Anthropic")).toBeDefined();
    }, { timeout: 3000 });

    fireEvent.click(screen.getByText("Anthropic"));

    await waitFor(() => {
      expect(screen.getByText("API key — Anthropic")).toBeDefined();
    });
  });

  it("deve ter botão Voltar na tela de anthropic", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({}),
      });

    render(<SetupWizard />);

    await waitFor(() => {
      expect(screen.getByText("Anthropic")).toBeDefined();
    }, { timeout: 3000 });

    fireEvent.click(screen.getByText("Anthropic"));

    await waitFor(() => {
      expect(screen.getByText("Voltar")).toBeDefined();
    });
  });
});
