/**
 * Testes de renderização do AgentCreationForm — seção "Todos os avatares" (AVATAR_POOL).
 * Cobre as 27 linhas novas do diff do avatar picker expandido.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import React from "react";

// ─── Hoisted mock state ──────────────────────────────────────

const mockChatState = vi.hoisted(() => ({
  setViewingAgent: vi.fn(),
  setCreatingAgent: vi.fn(),
}));

const mockAgentState = vi.hoisted(() => ({
  editingAgentId: null as string | null,
  agents: [] as unknown[],
  setEditingAgent: vi.fn(),
  createAgent: vi.fn(),
  updateAgent: vi.fn(),
  pendingAgentDescription: "",
  pendingPreset: null as string | null,
  pendingGeneration: false,
  pendingDuplicateAgent: null as unknown,
  setPendingAgentDescription: vi.fn(),
  setPendingPreset: vi.fn(),
  setPendingGeneration: vi.fn(),
  setPendingDuplicateAgent: vi.fn(),
}));

const mockSkillsState = vi.hoisted(() => ({
  skills: [] as unknown[],
  loading: false,
  fetchSkills: vi.fn(),
}));

const mockSettingsState = vi.hoisted(() => ({
  selectedModel: "openai/gpt-4",
}));

// ─── Mocks ───────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/store/chatStore", () => ({
  useChatStore: Object.assign(
    (selector: (s: typeof mockChatState) => unknown) => selector(mockChatState),
    {
      getState: vi.fn(() => mockChatState),
      setState: vi.fn(),
      subscribe: vi.fn(() => vi.fn()),
    },
  ),
}));

vi.mock("@/store/agentStore", () => ({
  useAgentStore: Object.assign(
    (selector: (s: typeof mockAgentState) => unknown) => selector(mockAgentState),
    {
      getState: vi.fn(() => mockAgentState),
      setState: vi.fn(),
      subscribe: vi.fn(() => vi.fn()),
    },
  ),
}));

vi.mock("@/store/skillsStore", () => ({
  useSkillsStore: (selector?: (s: typeof mockSkillsState) => unknown) =>
    selector ? selector(mockSkillsState) : mockSkillsState,
}));

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: Object.assign(
    (selector: (s: typeof mockSettingsState) => unknown) => selector(mockSettingsState),
    {
      getState: vi.fn(() => mockSettingsState),
      setState: vi.fn(),
      subscribe: vi.fn(() => vi.fn()),
    },
  ),
}));

vi.mock("@/lib/agentCreator", () => ({
  generateAgentFromDescription: vi.fn(),
}));

vi.mock("@/lib/agentPresets", () => ({
  getAgentPreset: vi.fn(),
  fetchAgentPresets: vi.fn(() => Promise.resolve([])),
}));

// Import AFTER mocks
const { AgentCreationForm } = await import("../AgentCreationForm");
const { AVATAR_POOL, AGENT_AVATARS } = await import("@/lib/agentAvatars");

// ─── Helpers ─────────────────────────────────────────────────

/** Abre o avatar picker clicando no botão do avatar */
function openAvatarPicker() {
  const avatarBtn = screen.getByTitle("Trocar avatar");
  fireEvent.click(avatarBtn);
}

// ─── Tests ───────────────────────────────────────────────────

describe("AgentCreationForm — seção avatar pool", () => {
  beforeEach(() => {
    mockAgentState.editingAgentId = null;
    mockAgentState.agents = [];
    mockAgentState.pendingAgentDescription = "";
    mockAgentState.pendingPreset = null;
    mockAgentState.pendingGeneration = false;
    mockAgentState.pendingDuplicateAgent = null;
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("deve renderizar o formulário com data-testid correto", () => {
    render(<AgentCreationForm />);
    expect(screen.getByTestId("agent-creation-form")).toBeTruthy();
  });

  it("deve abrir o avatar picker ao clicar no avatar", () => {
    render(<AgentCreationForm />);

    // Picker fechado — seção "Todos os avatares" não visível
    expect(screen.queryByText("Todos os avatares")).toBeNull();

    openAvatarPicker();

    expect(screen.getByText("Todos os avatares")).toBeTruthy();
  });

  it('deve exibir a seção "Roles" e "Todos os avatares" no picker aberto', () => {
    render(<AgentCreationForm />);
    openAvatarPicker();

    expect(screen.getByText("Roles")).toBeTruthy();
    expect(screen.getByText("Todos os avatares")).toBeTruthy();
  });

  it("deve renderizar os 18 avatares de roles no picker", () => {
    render(<AgentCreationForm />);
    openAvatarPicker();

    const roleEntries = Object.entries(AGENT_AVATARS);
    for (const [roleName] of roleEntries) {
      expect(screen.getByTitle(roleName)).toBeTruthy();
    }
  });

  it("deve renderizar avatares do AVATAR_POOL no picker (excluindo duplicatas de Roles)", () => {
    render(<AgentCreationForm />);
    openAvatarPicker();

    // The picker is now a Popover DS — find its container via the "Todos os avatares" heading
    const heading = screen.getByText("Todos os avatares");
    // Walk up to find the popover container (PopoverContent renders a positioned div)
    const pickerContainer = heading.closest("[data-popover-content]") ?? heading.closest("[role='dialog']") ?? heading.parentElement!.parentElement!;
    expect(pickerContainer).toBeTruthy();

    // Deterministic: roles + pool deduplicated
    const rolePaths = new Set(Object.values(AGENT_AVATARS));
    const poolOnly = AVATAR_POOL.filter((p: string) => !rolePaths.has(p));
    const allButtons = pickerContainer.querySelectorAll("button");
    const roleCount = Object.keys(AGENT_AVATARS).length;
    expect(allButtons.length).toBe(roleCount + poolOnly.length);
  });

  it("deve renderizar o total correto de botões de avatar (roles + pool sem duplicatas)", () => {
    render(<AgentCreationForm />);
    openAvatarPicker();

    const heading = screen.getByText("Todos os avatares");
    const pickerContainer = heading.closest("[data-popover-content]") ?? heading.closest("[role='dialog']") ?? heading.parentElement!.parentElement!;
    expect(pickerContainer).toBeTruthy();

    const rolePaths = new Set(Object.values(AGENT_AVATARS));
    const poolOnly = AVATAR_POOL.filter((p: string) => !rolePaths.has(p));
    const expectedTotal = Object.keys(AGENT_AVATARS).length + poolOnly.length;
    const allButtons = pickerContainer.querySelectorAll("button");
    expect(allButtons.length).toBe(expectedTotal);
  });

  it("deve fechar o picker ao clicar em um avatar do pool", () => {
    render(<AgentCreationForm />);
    openAvatarPicker();

    // Confirma picker aberto
    expect(screen.getByText("Todos os avatares")).toBeTruthy();

    // Pegar o primeiro avatar do pool pelo title
    const firstPoolAvatar = AVATAR_POOL[0];
    const expectedLabel = firstPoolAvatar.split("/").pop()!.replace(".png", "").replaceAll('-', " ");
    const poolBtn = screen.getByTitle(expectedLabel);
    fireEvent.click(poolBtn);

    // Picker deve ter fechado
    expect(screen.queryByText("Todos os avatares")).toBeNull();
  });

  it("deve atualizar o avatar exibido ao selecionar um do pool", () => {
    render(<AgentCreationForm />);

    // Avatar inicial
    const avatarImg = screen.getByTitle("Trocar avatar").querySelector("img")!;
    const initialSrc = avatarImg.getAttribute("src");

    openAvatarPicker();

    // Clicar no último avatar do pool (diferente do default)
    const lastPoolAvatar = AVATAR_POOL[AVATAR_POOL.length - 1];
    const label = lastPoolAvatar.split("/").pop()!.replace(".png", "").replaceAll('-', " ");
    const poolBtn = screen.getByTitle(label);
    fireEvent.click(poolBtn);

    // Agora o avatar exibido deve ser o selecionado
    const updatedSrc = avatarImg.getAttribute("src");
    expect(updatedSrc).toBe(lastPoolAvatar);
    // Deve ser diferente do default (a menos que coincida, mas yoga-instructor ≠ general-assistant)
    expect(updatedSrc).not.toBe(initialSrc);
  });

  it("deve fechar o picker ao clicar em um avatar de role", () => {
    render(<AgentCreationForm />);
    openAvatarPicker();

    const firstRole = Object.keys(AGENT_AVATARS)[0];
    const roleBtn = screen.getByTitle(firstRole);
    fireEvent.click(roleBtn);

    expect(screen.queryByText("Todos os avatares")).toBeNull();
  });

  it("deve reabrir o picker após fechar e clicar no avatar novamente", () => {
    render(<AgentCreationForm />);

    // Abrir → fechar via seleção
    openAvatarPicker();
    const label = AVATAR_POOL[0].split("/").pop()!.replace(".png", "").replaceAll('-', " ");
    fireEvent.click(screen.getByTitle(label));
    expect(screen.queryByText("Todos os avatares")).toBeNull();

    // Reabrir
    openAvatarPicker();
    expect(screen.getByText("Todos os avatares")).toBeTruthy();
  });

  it("deve renderizar cada avatar do pool como imagem com alt text correto", () => {
    render(<AgentCreationForm />);
    openAvatarPicker();

    // Verificar uma amostra de avatares do pool
    const samplePaths = [AVATAR_POOL[0], AVATAR_POOL[50], AVATAR_POOL[143]];
    for (const path of samplePaths) {
      const expectedAlt = path.split("/").pop()!.replace(".png", "").replaceAll('-', " ");
      const img = screen.getByAltText(expectedAlt);
      expect(img).toBeTruthy();
      expect(img.getAttribute("src")).toBe(path);
    }
  });
});
