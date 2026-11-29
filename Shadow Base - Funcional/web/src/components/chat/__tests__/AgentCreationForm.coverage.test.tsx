/**
 * Testes de cobertura do AgentCreationForm — renderização, interações,
 * modos (create/edit/duplicate/preset), states de loading/error e save.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import React from "react";

// ─── Hoisted mock state ──────────────────────────────────────

const mockChatState = vi.hoisted(() => ({
  setViewingAgent: vi.fn(),
  setCreatingAgent: vi.fn(),
}));

const mockAgentState = vi.hoisted(() => ({
  editingAgentId: null as string | null,
  agents: [] as Array<{
    id: string;
    name: string;
    role?: string;
    emoji?: string;
    avatar?: string;
    behavior?: string;
    skillSlugs?: string[];
    metadata?: string;
  }>,
  setEditingAgent: vi.fn(),
  createAgent: vi.fn(),
  updateAgent: vi.fn(),
  pendingAgentDescription: "",
  pendingPreset: null as string | null,
  pendingGeneration: false,
  pendingDuplicateAgent: null as {
    name: string;
    role?: string;
    emoji?: string;
    avatar?: string;
    behavior?: string;
    skillSlugs?: string[];
    metadata?: string;
  } | null,
  setPendingAgentDescription: vi.fn(),
  setPendingPreset: vi.fn(),
  setPendingGeneration: vi.fn(),
  setPendingDuplicateAgent: vi.fn(),
}));

const mockSkillsState = vi.hoisted(() => ({
  skills: [] as Array<{ slug: string; name: string; enabled: boolean }>,
  loading: false,
  fetchSkills: vi.fn(),
}));

const mockSettingsState = vi.hoisted(() => ({
  selectedModel: "openai/gpt-4",
}));

const mockGenerateAgent = vi.hoisted(() => vi.fn());

const mockGetAgentPreset = vi.hoisted(() => vi.fn());
const mockFetchAgentPresets = vi.hoisted(() => vi.fn(() => Promise.resolve([])));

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
  generateAgentFromDescription: mockGenerateAgent,
}));

vi.mock("@/lib/agentPresets", () => ({
  getAgentPreset: mockGetAgentPreset,
  fetchAgentPresets: mockFetchAgentPresets,
}));

// Import AFTER mocks
const { AgentCreationForm } = await import("../AgentCreationForm");

// ─── Helpers ─────────────────────────────────────────────────

function resetState() {
  mockAgentState.editingAgentId = null;
  mockAgentState.agents = [];
  mockAgentState.pendingAgentDescription = "";
  mockAgentState.pendingPreset = null;
  mockAgentState.pendingGeneration = false;
  mockAgentState.pendingDuplicateAgent = null;
  mockSkillsState.skills = [];
  mockSkillsState.loading = false;
  vi.clearAllMocks();
}

function setupEditMode(overrides?: Partial<(typeof mockAgentState)["agents"][0]>) {
  const agent = {
    id: "agent-1",
    name: "Agente Teste",
    role: "Desenvolvedor Backend",
    emoji: "⚙️",
    avatar: "/images/agents/01-devops-engineer.png",
    behavior: "## Objetivo\nTestar coisas\n\n## Especialidades\nBackend",
    skillSlugs: ["debug"],
    metadata: JSON.stringify({ summary: "Resumo do agente" }),
    ...overrides,
  };
  mockAgentState.editingAgentId = agent.id;
  mockAgentState.agents = [agent];
  return agent;
}

// ─── Tests ───────────────────────────────────────────────────

describe("AgentCreationForm — renderização e modos", () => {
  beforeEach(resetState);
  afterEach(cleanup);

  it("deve renderizar o formulário no modo criação com título 'Novo Agente'", () => {
    render(<AgentCreationForm />);
    expect(screen.getByTestId("agent-creation-form")).toBeTruthy();
    expect(screen.getByText("Novo Agente")).toBeTruthy();
    expect(screen.getByText("Revise e customize antes de criar")).toBeTruthy();
  });

  it("deve exibir 'Criar Agente' no botão quando em modo criação", () => {
    render(<AgentCreationForm />);
    expect(screen.getByTestId("agent-save-btn").textContent).toContain("Criar Agente");
  });

  it("deve renderizar no modo edição com título 'Editar Agente'", () => {
    setupEditMode();
    render(<AgentCreationForm />);
    expect(screen.getByText("Editar Agente")).toBeTruthy();
    expect(screen.getByText("Altere o que precisar e salve")).toBeTruthy();
  });

  it("deve exibir 'Atualizar Agente' no botão quando em modo edição", () => {
    setupEditMode();
    render(<AgentCreationForm />);
    expect(screen.getByTestId("agent-save-btn").textContent).toContain("Atualizar Agente");
  });

  it("deve pré-preencher campos ao editar um agente existente", () => {
    setupEditMode({ name: "Meu Agente", role: "SRE" });
    render(<AgentCreationForm />);
    const nameInput = screen.getByTestId("agent-name-input") as HTMLInputElement;
    const roleInput = screen.getByTestId("agent-role-input") as HTMLInputElement;
    expect(nameInput.value).toBe("Meu Agente");
    expect(roleInput.value).toBe("SRE");
  });

  it("deve pré-preencher do agente duplicado", () => {
    mockAgentState.pendingDuplicateAgent = {
      name: "Cópia Agente",
      role: "Designer",
      emoji: "🎯",
      skillSlugs: ["debug", "refactoring"],
    };
    render(<AgentCreationForm />);
    const nameInput = screen.getByTestId("agent-name-input") as HTMLInputElement;
    const roleInput = screen.getByTestId("agent-role-input") as HTMLInputElement;
    expect(nameInput.value).toBe("Cópia Agente");
    expect(roleInput.value).toBe("Designer");
    expect(mockAgentState.setPendingDuplicateAgent).toHaveBeenCalledWith(null);
  });

  it("deve pré-preencher do preset quando getAgentPreset retorna dados", () => {
    mockAgentState.pendingPreset = "Arquiteto de Software";
    mockGetAgentPreset.mockReturnValue({
      name: "Arquiteto",
      role: "Arquiteto de Software",
      summary: "Design de sistemas",
      behavior: "## Objetivo\nArquitetar",
      sliders: {},
    });
    render(<AgentCreationForm />);
    const nameInput = screen.getByTestId("agent-name-input") as HTMLInputElement;
    expect(nameInput.value).toBe("Arquiteto");
    expect(mockAgentState.setPendingPreset).toHaveBeenCalledWith(null);
  });

  it("deve usar fallback quando preset não tem dados no getAgentPreset", async () => {
    mockAgentState.pendingPreset = "QA / Tester";
    mockGetAgentPreset.mockReturnValue(undefined);
    mockFetchAgentPresets.mockResolvedValue([]);
    render(<AgentCreationForm />);
    // O fallback faz fetchAgentPresets().then(() => applyPreset()) que é async
    await waitFor(() => {
      const nameInput = screen.getByTestId("agent-name-input") as HTMLInputElement;
      expect(nameInput.value).toBe("QA / Tester");
    });
  });

  it("deve renderizar as tabs Domínio, Personalidade e Skills", () => {
    render(<AgentCreationForm />);
    expect(screen.getByText("Domínio")).toBeTruthy();
    expect(screen.getByText("Personalidade")).toBeTruthy();
    expect(screen.getByText("Skills")).toBeTruthy();
  });
});

describe("AgentCreationForm — interações de formulário", () => {
  beforeEach(resetState);
  afterEach(cleanup);

  it("deve atualizar o nome ao digitar no input", () => {
    render(<AgentCreationForm />);
    const nameInput = screen.getByTestId("agent-name-input") as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "Novo Nome" } });
    expect(nameInput.value).toBe("Novo Nome");
  });

  it("deve truncar o nome no limite de 30 caracteres", () => {
    render(<AgentCreationForm />);
    const nameInput = screen.getByTestId("agent-name-input") as HTMLInputElement;
    const longName = "A".repeat(40);
    fireEvent.change(nameInput, { target: { value: longName } });
    expect(nameInput.value.length).toBe(30);
  });

  it("deve atualizar o role ao digitar no input de especialidade", () => {
    render(<AgentCreationForm />);
    const roleInput = screen.getByTestId("agent-role-input") as HTMLInputElement;
    fireEvent.change(roleInput, { target: { value: "SRE Expert" } });
    expect(roleInput.value).toBe("SRE Expert");
  });

  it("deve exibir contador de caracteres ao focar no nome", () => {
    render(<AgentCreationForm />);
    const nameInput = screen.getByTestId("agent-name-input");
    fireEvent.focus(nameInput);
    expect(screen.getByText("0/30")).toBeTruthy();
  });

  it("deve ocultar contador ao desfocar o nome", () => {
    render(<AgentCreationForm />);
    const nameInput = screen.getByTestId("agent-name-input");
    fireEvent.focus(nameInput);
    expect(screen.getByText("0/30")).toBeTruthy();
    fireEvent.blur(nameInput);
    expect(screen.queryByText("0/30")).toBeNull();
  });

  it("deve mostrar conteúdo de Personalidade ao clicar na tab", () => {
    render(<AgentCreationForm />);
    // Personalidade não é a tab ativa inicialmente — conteúdo não visível
    expect(screen.queryByText("Clique numa categoria para ajustar.")).toBeNull();
    const personalityTab = screen.getByText("Personalidade");
    fireEvent.click(personalityTab);
    expect(screen.getByText(/Clique numa categoria para ajustar/)).toBeTruthy();
  });

  it("deve mostrar skills ao clicar na tab Skills", () => {
    mockSkillsState.skills = [
      { slug: "debug", name: "Debug", enabled: true },
      { slug: "refactoring", name: "Refactoring", enabled: true },
    ];
    render(<AgentCreationForm />);
    // Skills tab não é ativa inicialmente
    expect(screen.queryByText("Debug")).toBeNull();
    const skillsTab = screen.getByText("Skills");
    fireEvent.click(skillsTab);
    expect(screen.getByText("Debug")).toBeTruthy();
    expect(screen.getByText("Refactoring")).toBeTruthy();
  });

  it("deve selecionar e desselecionar skills ao clicar", () => {
    mockSkillsState.skills = [
      { slug: "debug", name: "Debug", enabled: true },
    ];
    render(<AgentCreationForm />);
    // Switch to Skills tab
    const skillsTab = screen.getByText("Skills");
    fireEvent.click(skillsTab);
    // SkillsPickerSection renders SelectionCard which is a <button>
    const debugBtn = screen.getByText("Debug").closest("button")!;
    // Selecionar
    fireEvent.click(debugBtn);
    // Após selecionar, o badge na tab Skills deve mostrar "1"
    // Tabs DS renders badge inside the tab button — check the tab has changed
    const allTabs = screen.getAllByRole("tab");
    const skillsTabBtn = allTabs.find((t) => t.textContent?.includes("Skills"))!;
    expect(skillsTabBtn.textContent).toContain("1");
    // Desselecionar
    fireEvent.click(debugBtn);
    expect(skillsTabBtn.textContent).not.toMatch(/\d/);
  });

  it("deve exibir 'Nenhuma skill disponível' na tab Skills quando não há skills", () => {
    mockSkillsState.skills = [];
    render(<AgentCreationForm />);
    fireEvent.click(screen.getByText("Skills"));
    expect(screen.getByText("Nenhuma skill disponível")).toBeTruthy();
  });

  it("deve exibir 'Carregando skills...' na tab Skills quando skills estão carregando", () => {
    mockSkillsState.loading = true;
    render(<AgentCreationForm />);
    fireEvent.click(screen.getByText("Skills"));
    expect(screen.getByText("Carregando skills...")).toBeTruthy();
  });

  it("deve chamar fetchSkills se lista de skills está vazia", () => {
    mockSkillsState.skills = [];
    render(<AgentCreationForm />);
    expect(mockSkillsState.fetchSkills).toHaveBeenCalled();
  });

  it("deve esconder conteúdo de Domínio ao trocar de tab", () => {
    render(<AgentCreationForm />);
    // Domínio é a tab ativa por default — BehaviorDomainSection renderiza painéis
    const textareas = screen.getAllByRole("textbox");
    const initialCount = textareas.length;
    // Trocar pra Personalidade
    fireEvent.click(screen.getByText("Personalidade"));
    // Domínio não é mais visível — textareas do behavior section somem
    const afterTextareas = screen.getAllByRole("textbox");
    expect(afterTextareas.length).toBeLessThan(initialCount);
  });
});

describe("AgentCreationForm — botão salvar", () => {
  beforeEach(resetState);
  afterEach(cleanup);

  it("deve desabilitar botão quando nome está vazio", () => {
    render(<AgentCreationForm />);
    const saveBtn = screen.getByTestId("agent-save-btn");
    expect(saveBtn.hasAttribute("disabled") || saveBtn.getAttribute("aria-disabled") === "true" || saveBtn.className.includes("cursor-not-allowed")).toBe(true);
  });

  it("deve habilitar botão quando nome e role são preenchidos", () => {
    render(<AgentCreationForm />);
    const nameInput = screen.getByTestId("agent-name-input");
    const roleInput = screen.getByTestId("agent-role-input");
    fireEvent.change(nameInput, { target: { value: "Agente" } });
    fireEvent.change(roleInput, { target: { value: "Dev" } });
    const saveBtn = screen.getByTestId("agent-save-btn");
    expect(saveBtn.className.includes("cursor-not-allowed")).toBe(false);
  });

  it("deve chamar createAgent ao criar um agente novo", async () => {
    mockAgentState.createAgent.mockResolvedValue({ id: "new-id" });
    render(<AgentCreationForm />);
    fireEvent.change(screen.getByTestId("agent-name-input"), { target: { value: "Agente Novo" } });
    fireEvent.change(screen.getByTestId("agent-role-input"), { target: { value: "SRE" } });

    await act(async () => {
      fireEvent.click(screen.getByTestId("agent-save-btn"));
    });

    expect(mockAgentState.createAgent).toHaveBeenCalledTimes(1);
    const call = mockAgentState.createAgent.mock.calls[0][0];
    expect(call.name).toBe("Agente Novo");
    expect(call.role).toBe("SRE");
  });

  it("deve chamar updateAgent ao atualizar um agente existente", async () => {
    setupEditMode();
    mockAgentState.updateAgent.mockResolvedValue({ id: "agent-1" });
    render(<AgentCreationForm />);

    fireEvent.change(screen.getByTestId("agent-name-input"), { target: { value: "Nome Atualizado" } });

    await act(async () => {
      fireEvent.click(screen.getByTestId("agent-save-btn"));
    });

    expect(mockAgentState.updateAgent).toHaveBeenCalledTimes(1);
    expect(mockAgentState.updateAgent).toHaveBeenCalledWith("agent-1", expect.objectContaining({ name: "Nome Atualizado" }));
  });

  it("deve exibir 'Criando...' enquanto salva em modo criação", async () => {
    let resolveCreate: (v: { id: string }) => void;
    mockAgentState.createAgent.mockReturnValue(new Promise((r) => { resolveCreate = r; }));

    render(<AgentCreationForm />);
    fireEvent.change(screen.getByTestId("agent-name-input"), { target: { value: "Test" } });
    fireEvent.change(screen.getByTestId("agent-role-input"), { target: { value: "Dev" } });

    await act(async () => {
      fireEvent.click(screen.getByTestId("agent-save-btn"));
    });

    expect(screen.getByTestId("agent-save-btn").textContent).toContain("Criando...");

    await act(async () => {
      resolveCreate!({ id: "x" });
    });
  });

  it("deve exibir 'Atualizando...' enquanto salva em modo edição", async () => {
    setupEditMode();
    let resolveUpdate: (v: { id: string }) => void;
    mockAgentState.updateAgent.mockReturnValue(new Promise((r) => { resolveUpdate = r; }));

    render(<AgentCreationForm />);

    await act(async () => {
      fireEvent.click(screen.getByTestId("agent-save-btn"));
    });

    expect(screen.getByTestId("agent-save-btn").textContent).toContain("Atualizando...");

    await act(async () => {
      resolveUpdate!({ id: "agent-1" });
    });
  });

  it("deve manter o botão habilitado após erro no createAgent", async () => {
    mockAgentState.createAgent.mockRejectedValue(new Error("Falha"));
    render(<AgentCreationForm />);
    fireEvent.change(screen.getByTestId("agent-name-input"), { target: { value: "Test" } });
    fireEvent.change(screen.getByTestId("agent-role-input"), { target: { value: "Dev" } });

    await act(async () => {
      fireEvent.click(screen.getByTestId("agent-save-btn"));
    });

    // Após erro, isCreating volta a false, botão deve estar habilitável
    await waitFor(() => {
      expect(screen.getByTestId("agent-save-btn").textContent).toContain("Criar Agente");
    });
  });
});

describe("AgentCreationForm — botão voltar", () => {
  beforeEach(resetState);
  afterEach(cleanup);

  it("deve chamar setCreatingAgent(false) ao voltar no modo criação", () => {
    render(<AgentCreationForm />);
    const backBtn = screen.getByTestId("agent-form-back");
    fireEvent.click(backBtn);
    expect(mockChatState.setCreatingAgent).toHaveBeenCalledWith(false);
  });

  it("deve abrir settings na aba agents ao voltar no modo edição", async () => {
    setupEditMode();
    const { useChatStore } = await import("@/store/chatStore");
    render(<AgentCreationForm />);
    const backBtn = screen.getByTestId("agent-form-back");
    fireEvent.click(backBtn);
    expect(useChatStore.setState).toHaveBeenCalledWith(
      expect.objectContaining({
        creatingAgent: false,
        settingsOpen: true,
        settingsTab: "agents",
      }),
    );
  });
});

describe("AgentCreationForm — geração por IA", () => {
  beforeEach(resetState);
  afterEach(cleanup);

  it("deve exibir loader quando pendingGeneration é true", () => {
    mockAgentState.pendingGeneration = true;
    mockAgentState.pendingAgentDescription = "Um agente que faz deploy";
    mockGenerateAgent.mockReturnValue(new Promise(() => {})); // Never resolves
    render(<AgentCreationForm />);
    expect(screen.getByText(/Gerando agente com IA/)).toBeTruthy();
    expect(screen.queryByTestId("agent-creation-form")).toBeNull();
  });

  it("deve exibir erro de geração com botões retry e cancelar", async () => {
    mockAgentState.pendingAgentDescription = "Um agente que falha";
    mockGenerateAgent.mockRejectedValue(new Error("Server error"));

    render(<AgentCreationForm />);

    await waitFor(() => {
      expect(screen.getByText("Não foi possível gerar o agente")).toBeTruthy();
    });
    expect(screen.getByText("Server error")).toBeTruthy();
    expect(screen.getByText("Tentar novamente")).toBeTruthy();
    expect(screen.getByText("Cancelar")).toBeTruthy();
  });

  it("deve exibir mensagem específica para erro de fetch", async () => {
    mockAgentState.pendingAgentDescription = "Teste fetch fail";
    mockGenerateAgent.mockRejectedValue(new TypeError("Failed to fetch"));

    render(<AgentCreationForm />);

    await waitFor(() => {
      expect(screen.getByText(/Não foi possível conectar ao servidor/)).toBeTruthy();
    });
  });

  it("deve preencher o form após geração bem-sucedida", async () => {
    mockAgentState.pendingAgentDescription = "Um agente DevOps";
    mockGenerateAgent.mockResolvedValue({
      name: "DevOps Pro",
      role: "Engenheiro DevOps",
      emoji: "🔧",
      avatar: "",
      summary: "Especialista em CI/CD",
      behavior: "## Objetivo\nAutomação",
      sliders: {},
    });

    render(<AgentCreationForm />);

    await waitFor(() => {
      expect(screen.getByTestId("agent-creation-form")).toBeTruthy();
    });
    const nameInput = screen.getByTestId("agent-name-input") as HTMLInputElement;
    expect(nameInput.value).toBe("DevOps Pro");
  });

  it("deve retentar geração ao clicar em 'Tentar novamente'", async () => {
    mockAgentState.pendingAgentDescription = "Agente retry";
    mockGenerateAgent.mockRejectedValueOnce(new Error("Fail 1"));

    render(<AgentCreationForm />);

    await waitFor(() => {
      expect(screen.getByText("Tentar novamente")).toBeTruthy();
    });

    mockGenerateAgent.mockResolvedValueOnce({
      name: "Retry OK",
      role: "Dev",
      emoji: "🔀",
      avatar: "",
      summary: "Funcionou",
      behavior: "",
      sliders: {},
    });

    await act(async () => {
      fireEvent.click(screen.getByText("Tentar novamente"));
    });

    await waitFor(() => {
      expect(screen.getByTestId("agent-creation-form")).toBeTruthy();
    });
    expect(mockGenerateAgent).toHaveBeenCalledTimes(2);
  });

  it("deve voltar ao clicar em 'Cancelar' no erro de geração", async () => {
    mockAgentState.pendingAgentDescription = "Agente cancel";
    mockGenerateAgent.mockRejectedValue(new Error("Boom"));

    render(<AgentCreationForm />);

    await waitFor(() => {
      expect(screen.getByText("Cancelar")).toBeTruthy();
    });

    fireEvent.click(screen.getByText("Cancelar"));
    expect(mockChatState.setCreatingAgent).toHaveBeenCalledWith(false);
  });

  it("não deve exibir loader de geração no modo edição", () => {
    setupEditMode();
    mockAgentState.pendingGeneration = true;
    render(<AgentCreationForm />);
    // No modo edição, isGenerating é ignorado para render
    expect(screen.getByTestId("agent-creation-form")).toBeTruthy();
    expect(screen.queryByText(/Gerando agente com IA/)).toBeNull();
  });
});

describe("AgentCreationForm — edição com metadata e sliders", () => {
  beforeEach(resetState);
  afterEach(cleanup);

  it("deve carregar sliders do metadata ao editar", () => {
    setupEditMode({
      metadata: JSON.stringify({
        summary: "Resumo custom",
        sliders: { critical_thinking: 5, verbosity: 1 },
      }),
    });
    render(<AgentCreationForm />);
    // Switch to Personalidade tab
    fireEvent.click(screen.getByText("Personalidade"));
    // Badge "customizado" aparece quando sliders diferem do default
    expect(screen.getByText("customizado")).toBeTruthy();
  });

  it("deve carregar sliders padrão quando metadata não tem sliders", () => {
    setupEditMode({
      metadata: JSON.stringify({ summary: "Só summary" }),
    });
    render(<AgentCreationForm />);
    fireEvent.click(screen.getByText("Personalidade"));
    // Sem badge "customizado" quando tudo é padrão
    expect(screen.queryByText("customizado")).toBeNull();
  });

  it("deve carregar sliders padrão quando metadata é undefined", () => {
    setupEditMode({ metadata: undefined });
    render(<AgentCreationForm />);
    fireEvent.click(screen.getByText("Personalidade"));
    expect(screen.queryByText("customizado")).toBeNull();
  });

  it("deve exibir botão Reset quando sliders foram customizados", () => {
    setupEditMode({
      metadata: JSON.stringify({ sliders: { critical_thinking: 5 } }),
    });
    render(<AgentCreationForm />);
    fireEvent.click(screen.getByText("Personalidade"));
    expect(screen.getByText("Reset")).toBeTruthy();
  });
});

describe("AgentCreationForm — skills deduplicação e filtragem", () => {
  beforeEach(resetState);
  afterEach(cleanup);

  it("deve deduplicar skills com mesmo slug", () => {
    mockSkillsState.skills = [
      { slug: "debug", name: "Debug", enabled: true },
      { slug: "debug", name: "Debug Copy", enabled: true },
      { slug: "refactoring", name: "Refactoring", enabled: true },
    ];
    render(<AgentCreationForm />);
    fireEvent.click(screen.getByText("Skills"));
    // Deve mostrar só 2 skills (dedup por slug)
    const debugButtons = screen.getAllByText("Debug");
    expect(debugButtons).toHaveLength(1);
    expect(screen.getByText("Refactoring")).toBeTruthy();
  });

  it("deve filtrar skills desabilitadas", () => {
    mockSkillsState.skills = [
      { slug: "debug", name: "Debug", enabled: true },
      { slug: "disabled-skill", name: "Desabilitada", enabled: false },
    ];
    render(<AgentCreationForm />);
    fireEvent.click(screen.getByText("Skills"));
    expect(screen.getByText("Debug")).toBeTruthy();
    expect(screen.queryByText("Desabilitada")).toBeNull();
  });
});
