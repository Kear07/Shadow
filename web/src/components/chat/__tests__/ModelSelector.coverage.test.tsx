/**
 * ModelSelector — testes complementares de cobertura.
 *
 * Cenários NÃO cobertos no teste principal:
 * - handleSelectModel quando updateSessionModel falha (toast de erro)
 * - handleSelectModel sem sessão ativa (seta default)
 * - Selecionar o modelo já ativo fecha dropdown sem ação
 * - Filtro de busca mostra "Nenhum modelo encontrado"
 * - Collapse/expand de seções do provider
 * - Dot indicador de modelo selecionado em seção collapsed
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";

const mockSettingsStore: Record<string, unknown> = {
  selectedModel: "github-copilot/claude-sonnet-4.6",
  setSelectedModel: vi.fn(),
};

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockSettingsStore),
}));

const mockChatStore: Record<string, unknown> = {
  activeSessionId: null as string | null,
  sessionsMap: new Map(),
  updateSessionModel: vi.fn().mockResolvedValue(true),
  providerReady: true,
};

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockChatStore),
}));

const mockAddToast = vi.fn();
vi.mock("@/store/toastStore", () => ({
  useToastStore: {
    getState: () => ({ addToast: mockAddToast }),
  },
}));

vi.mock("@/store/providerStore", () => ({
  getActiveBridge: () => null,
}));

vi.mock("@/lib/constants", () => ({
  getAvailableModels: () => [
    { id: "github-copilot/claude-sonnet-4.6", label: "Claude Sonnet 4.6", description: "Equilíbrio", thinking: false },
    { id: "github-copilot/claude-opus-4.6", label: "Claude Opus 4.6", description: "Mais capaz", thinking: true },
    { id: "anthropic/claude-sonnet-3.5", label: "Claude 3.5 Sonnet", description: "LLMaaS", thinking: false },
  ],
}));

vi.mock("@/hooks/useEscapeKey", () => ({
  useEscapeKey: () => {},
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  DropdownBackdrop: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="dropdown-backdrop" role="button" tabIndex={0} onClick={onClose} onKeyDown={() => {}} />
  ),
}));

vi.mock("@/components/icons/BedrockIcon", () => ({
  BedrockIcon: (props: { className?: string }) => <svg data-testid="bedrock-icon" className={props.className} />,
}));

import { ModelSelector } from "../ModelSelector";

beforeEach(() => {
  mockChatStore.activeSessionId = null;
  mockChatStore.sessionsMap = new Map();
  mockSettingsStore.selectedModel = "github-copilot/claude-sonnet-4.6";
  mockSettingsStore.setSelectedModel = vi.fn();
  (mockChatStore.updateSessionModel as ReturnType<typeof vi.fn>).mockResolvedValue(true);
  mockAddToast.mockClear();
});

afterEach(cleanup);

describe("ModelSelector — cobertura complementar", () => {
  it("deve mostrar toast de erro quando updateSessionModel falha", async () => {
    mockChatStore.activeSessionId = "sess-1";
    const map = new Map();
    map.set("sess-1", { id: "sess-1", providerID: "github-copilot", modelID: "claude-sonnet-4.6" });
    mockChatStore.sessionsMap = map;
    (mockChatStore.updateSessionModel as ReturnType<typeof vi.fn>).mockResolvedValue(false);

    render(<ModelSelector />);

    // Abre dropdown
    fireEvent.click(screen.getByTitle("Selecionar modelo"));

    // Seleciona modelo diferente
    fireEvent.click(screen.getByText("Claude Opus 4.6"));

    await act(async () => {});

    expect(mockAddToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Falha ao trocar modelo da sessão",
        type: "error",
      }),
    );
  });

  it("deve setar default model quando não há sessão ativa", async () => {
    mockChatStore.activeSessionId = null;

    render(<ModelSelector />);

    fireEvent.click(screen.getByTitle("Selecionar modelo"));
    fireEvent.click(screen.getByText("Claude Opus 4.6"));

    await act(async () => {});

    expect(mockSettingsStore.setSelectedModel).toHaveBeenCalledWith(
      "github-copilot/claude-opus-4.6",
    );
  });

  it("deve fechar dropdown ao selecionar modelo já ativo", async () => {
    render(<ModelSelector />);

    fireEvent.click(screen.getByTitle("Selecionar modelo"));
    expect(screen.getByTestId("model-dropdown")).toBeInTheDocument();

    // Seleciona o mesmo modelo que já está ativo (aparece 2x: chip + dropdown)
    const matches = screen.getAllByText("Claude Sonnet 4.6");
    fireEvent.click(matches[matches.length - 1]); // último é o do dropdown

    await act(async () => {});

    expect(screen.queryByTestId("model-dropdown")).not.toBeInTheDocument();
    expect(mockSettingsStore.setSelectedModel).not.toHaveBeenCalled();
  });

  it("deve mostrar 'Nenhum modelo encontrado' ao buscar algo inexistente", () => {
    render(<ModelSelector />);

    fireEvent.click(screen.getByTitle("Selecionar modelo"));

    const searchInput = screen.getByLabelText("Buscar modelo");
    fireEvent.change(searchInput, { target: { value: "xyzinexistente" } });

    expect(screen.getByText("Nenhum modelo encontrado")).toBeInTheDocument();
  });

  it("deve colapsar/expandir seção do provider ao clicar no header", () => {
    render(<ModelSelector />);

    fireEvent.click(screen.getByTitle("Selecionar modelo"));

    // Ambos providers visíveis — Claude Sonnet 4.6 aparece 2x (chip + dropdown)
    expect(screen.getAllByText("Claude Sonnet 4.6").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Claude 3.5 Sonnet")).toBeInTheDocument();

    // Colapsa GitHub Copilot
    fireEvent.click(screen.getByText("GitHub Copilot"));

    // Modelos do GH Copilot no dropdown sumiram, só resta o chip
    expect(screen.getAllByText("Claude Sonnet 4.6").length).toBe(1);
    // Mas LLMaaS ainda está
    expect(screen.getByText("Claude 3.5 Sonnet")).toBeInTheDocument();

    // Re-expande
    fireEvent.click(screen.getByText("GitHub Copilot"));
    expect(screen.getAllByText("Claude Sonnet 4.6").length).toBeGreaterThanOrEqual(2);
  });

  it("deve fechar dropdown ao clicar no backdrop", () => {
    render(<ModelSelector />);

    fireEvent.click(screen.getByTitle("Selecionar modelo"));
    expect(screen.getByTestId("model-dropdown")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("dropdown-backdrop"));

    expect(screen.queryByTestId("model-dropdown")).not.toBeInTheDocument();
  });
});
