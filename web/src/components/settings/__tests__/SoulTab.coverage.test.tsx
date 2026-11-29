/**
 * SoulTab — testes complementares de cobertura.
 *
 * Cenários NÃO cobertos no teste principal:
 * - Remover traço chama removeTrait
 * - Expandir/recolher dados armazenados de traço (eye toggle)
 * - Adicionar preferência com sucesso
 * - Remover preferência
 * - Expandir dados armazenados de preferência
 * - Alterar customPrompt chama setCustomPrompt
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

const mockSoulState = vi.hoisted(() => ({
  traits: [
    {
      id: "trait-1",
      category: "personality" as const,
      label: "Prestativo",
      value: "Sempre ajuda",
      confidence: 95,
      source: "user" as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ],
  preferences: [
    { id: "pref-1", key: "linguagem", value: "TypeScript", category: "behavior" as const },
  ],
  agentName: "Shadow",
  customPrompt: "",
  autoEvolve: true,
  addTrait: vi.fn(),
  removeTrait: vi.fn(),
  addPreference: vi.fn(),
  removePreference: vi.fn(),
  setAgentName: vi.fn(),
  setCustomPrompt: vi.fn(),
  setAutoEvolve: vi.fn(),
  resetToDefaults: vi.fn(),
}));

vi.mock("@/store/soulStore", () => ({
  useSoulStore: () => mockSoulState,
}));

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { SoulTab } from "../SoulTab";

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

describe("SoulTab — cobertura complementar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSoulState.customPrompt = "";
  });

  afterEach(cleanup);

  it("click em remover traço chama removeTrait com id correto", async () => {
    render(<SoulTab />);
    await flushPromises();

    fireEvent.click(screen.getByLabelText("Remover traço"));
    expect(mockSoulState.removeTrait).toHaveBeenCalledWith("trait-1");
  });

  it("expandir dados armazenados do traço (eye toggle)", async () => {
    render(<SoulTab />);
    await flushPromises();

    const eyeBtns = screen.getAllByLabelText("Ver dados armazenados");
    fireEvent.click(eyeBtns[0]);

    // Deve exibir o JSON do traço
    expect(screen.getByText("Dados no localStorage")).toBeInTheDocument();
    expect(screen.getByText(/trait-1/)).toBeInTheDocument();
  });

  it("recolher dados armazenados do traço", async () => {
    render(<SoulTab />);
    await flushPromises();

    // Expandir
    const eyeBtns = screen.getAllByLabelText("Ver dados armazenados");
    fireEvent.click(eyeBtns[0]);
    expect(screen.getByText("Dados no localStorage")).toBeInTheDocument();

    // Recolher — agora expandedId === trait-1, clicar de novo fecha
    const eyeBtns2 = screen.getAllByLabelText("Ver dados armazenados");
    fireEvent.click(eyeBtns2[0]);
    // "Dados no localStorage" deveria sumir
    const dataHeaders = screen.queryAllByText("Dados no localStorage");
    expect(dataHeaders.length).toBe(0);
  });

  it("adicionar preferência com sucesso", async () => {
    render(<SoulTab />);
    await flushPromises();

    fireEvent.click(screen.getByText("Adicionar preferência"));

    fireEvent.change(screen.getByPlaceholderText("Chave (ex: linguagem)"), {
      target: { value: "framework" },
    });
    fireEvent.change(screen.getByPlaceholderText("Valor (ex: TypeScript)"), {
      target: { value: "React" },
    });

    fireEvent.click(screen.getByText("Adicionar"));

    expect(mockSoulState.addPreference).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "framework",
        value: "React",
        category: "behavior",
      }),
    );
  });

  it("remover preferência chama removePreference", async () => {
    render(<SoulTab />);
    await flushPromises();

    fireEvent.click(screen.getByLabelText("Remover preferência"));
    expect(mockSoulState.removePreference).toHaveBeenCalledWith("pref-1");
  });

  it("alterar customPrompt chama setCustomPrompt", async () => {
    render(<SoulTab />);
    await flushPromises();

    const textarea = screen.getByPlaceholderText(
      "Instruções adicionais para o system prompt (opcional)",
    );
    fireEvent.change(textarea, { target: { value: "Seja conciso" } });

    expect(mockSoulState.setCustomPrompt).toHaveBeenCalledWith("Seja conciso");
  });

  it("botão Adicionar traço desabilitado quando campos vazios", async () => {
    render(<SoulTab />);
    await flushPromises();

    fireEvent.click(screen.getByText("Adicionar traço"));

    const addBtn = screen.getByText("Adicionar");
    expect(addBtn).toBeDisabled();
  });
});
