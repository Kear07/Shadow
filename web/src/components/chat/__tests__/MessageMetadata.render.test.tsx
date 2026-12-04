/** @vitest-environment happy-dom */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MessageMetadata } from "../MessageMetadata";

// Mock settingsStore
const mockShowMetadata = vi.fn(() => false);
vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: (selector: (s: { showMetadata: boolean }) => boolean) =>
    selector({ showMetadata: mockShowMetadata() }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderMeta(props: Parameters<typeof MessageMetadata>[0]) {
  return render(<MessageMetadata {...props} />);
}

describe("MessageMetadata — renderização", () => {
  it("retorna null quando metadata vazia", () => {
    mockShowMetadata.mockReturnValue(true);
    const { container } = renderMeta({ metadata: {} });
    expect(container.innerHTML).toBe("");
  });

  it("retorna null quando showMetadata=false", () => {
    mockShowMetadata.mockReturnValue(false);
    const { container } = renderMeta({
      metadata: { modelId: "claude-sonnet-4" },
    });
    expect(container.innerHTML).toBe("");
  });

  it("não renderiza botão toggle (removido)", () => {
    mockShowMetadata.mockReturnValue(true);
    renderMeta({
      messageId: "msg-1",
      metadata: { modelId: "claude-sonnet-4" },
    });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("renderiza metadados quando showMetadata=true", () => {
    mockShowMetadata.mockReturnValue(true);
    renderMeta({
      metadata: { modelId: "anthropic/claude-sonnet-4-20250514" },
    });
    expect(screen.getByText("claude-sonnet-4")).toBeInTheDocument();
  });
});

describe("MessageMetadata — modelo", () => {
  beforeEach(() => mockShowMetadata.mockReturnValue(true));

  it("exibe nome curto do modelo", () => {
    renderMeta({
      metadata: { modelId: "anthropic/claude-sonnet-4-20250514" },
    });
    expect(screen.getByText("claude-sonnet-4")).toBeInTheDocument();
  });

  it("exibe model simples sem transformação", () => {
    renderMeta({ metadata: { modelId: "gpt-4o" } });
    expect(screen.getByText("gpt-4o")).toBeInTheDocument();
  });
});

describe("MessageMetadata — tokens", () => {
  beforeEach(() => mockShowMetadata.mockReturnValue(true));

  it("formata tokens em milhar quando >= 1000", () => {
    renderMeta({
      metadata: {
        tokens: { input: 1500, output: 500, reasoning: 0, total: 2000 },
      },
    });
    expect(screen.getByText(/1,5 mil de entrada/)).toBeInTheDocument();
    expect(screen.getByText(/500/)).toBeInTheDocument();
  });

  it("exibe tokens < 1000 sem formatação de milhar", () => {
    renderMeta({
      metadata: {
        tokens: { input: 100, output: 200, reasoning: 0, total: 300 },
      },
    });
    expect(screen.getByText(/100/)).toBeInTheDocument();
    expect(screen.getByText(/200/)).toBeInTheDocument();
  });

  it("exibe input/output separadamente", () => {
    renderMeta({
      metadata: {
        tokens: {
          input: 5000,
          output: 1000,
          reasoning: 0,
          total: 6000,
          cache: { read: 4000, write: 100 },
        },
      },
    });
    expect(screen.getByText(/5 mil de entrada/)).toBeInTheDocument();
    expect(screen.getByText(/1 mil de saída/)).toBeInTheDocument();
  });

  it("não exibe tokens quando total é 0", () => {
    renderMeta({
      metadata: {
        modelId: "test-model",
        tokens: { input: 0, output: 0, reasoning: 0, total: 0 },
      },
    });
    expect(screen.getByTestId("icon-cpu")).toBeInTheDocument();
    expect(screen.queryAllByTestId("icon-zap")).toHaveLength(0);
  });
});

describe("MessageMetadata — duração", () => {
  beforeEach(() => mockShowMetadata.mockReturnValue(true));

  it("formata duração >= 1000ms em segundos", () => {
    renderMeta({ metadata: { durationMs: 2500 } });
    expect(screen.getByText("2.5s")).toBeInTheDocument();
  });

  it("formata duração < 1000ms em milissegundos", () => {
    renderMeta({ metadata: { durationMs: 450 } });
    expect(screen.getByText("450ms")).toBeInTheDocument();
  });
});

describe("MessageMetadata — custo", () => {
  beforeEach(() => mockShowMetadata.mockReturnValue(true));

  it("formata custo >= 0.01 com 2 decimais", () => {
    renderMeta({ metadata: { cost: 0.05 } });
    expect(screen.getByText("$0.05")).toBeInTheDocument();
  });

  it("formata custo < 0.01 com 3 decimais", () => {
    renderMeta({ metadata: { cost: 0.005 } });
    expect(screen.getByText("$0.005")).toBeInTheDocument();
  });

  it("formata custo < 0.001 com 4 decimais", () => {
    renderMeta({ metadata: { cost: 0.0003 } });
    expect(screen.getByText("$0.0003")).toBeInTheDocument();
  });

  it("não exibe custo quando é 0", () => {
    renderMeta({ metadata: { modelId: "m", cost: 0 } });
    expect(screen.queryAllByTestId("icon-coins")).toHaveLength(0);
  });
});

describe("MessageMetadata — custo SDK (multiplicador)", () => {
  beforeEach(() => mockShowMetadata.mockReturnValue(true));

  it("exibe multiplicador inteiro como Nx quando provider é copilot-sdk", () => {
    renderMeta({ metadata: { providerId: "copilot-sdk", cost: 30 } });
    expect(screen.getByText("30x")).toBeInTheDocument();
  });

  it("exibe multiplicador decimal como N.Nx quando provider é copilot-sdk", () => {
    renderMeta({ metadata: { providerId: "copilot-sdk", cost: 1.5 } });
    expect(screen.getByText("1.5x")).toBeInTheDocument();
  });

  it("tooltip menciona premium requests quando provider é copilot-sdk", () => {
    renderMeta({ metadata: { providerId: "copilot-sdk", cost: 10 } });
    expect(screen.getByTitle(/premium requests/)).toBeInTheDocument();
  });

  it("exibe como USD quando provider não é copilot-sdk", () => {
    renderMeta({ metadata: { providerId: "github-copilot", cost: 0.05 } });
    expect(screen.getByText("$0.05")).toBeInTheDocument();
  });
});

describe("MessageMetadata — diretório de trabalho", () => {
  beforeEach(() => mockShowMetadata.mockReturnValue(true));

  it("exibe último segmento do path", () => {
    renderMeta({
      metadata: { workingDirectory: "/Users/dev/projects/my-app" },
    });
    expect(screen.getByText("my-app")).toBeInTheDocument();
  });

  it("exibe indicador de worktree", () => {
    renderMeta({
      metadata: {
        workingDirectory: "/Users/dev/git/repo-worktrees/feat-something",
      },
    });
    expect(screen.getByTestId("icon-git-fork")).toBeInTheDocument();
  });

  it("exibe GitBranch para diretórios normais", () => {
    renderMeta({
      metadata: { workingDirectory: "/home/user/project" },
    });
    expect(screen.getByTestId("icon-git-branch")).toBeInTheDocument();
  });
});

describe("MessageMetadata — múltiplos itens", () => {
  beforeEach(() => mockShowMetadata.mockReturnValue(true));

  it("renderiza separadores · entre itens", () => {
    const { container } = renderMeta({
      metadata: {
        modelId: "gpt-4o",
        durationMs: 1500,
        cost: 0.02,
      },
    });
    const separators = container.querySelectorAll(`.${CSS.escape("text-muted-foreground/20")}`);
    expect(separators.length).toBe(2);
  });
});

describe("MessageMetadata — TTFT", () => {
  beforeEach(() => mockShowMetadata.mockReturnValue(true));

  it("renderiza TTFT quando presente", () => {
    renderMeta({ metadata: { ttftMs: 230 } });
    expect(screen.getByText("230ms")).toBeInTheDocument();
  });

  it("renderiza TTFT >= 1000ms em segundos", () => {
    renderMeta({ metadata: { ttftMs: 1500 } });
    expect(screen.getByText("1.5s")).toBeInTheDocument();
  });

  it("não renderiza TTFT quando é 0", () => {
    renderMeta({ metadata: { modelId: "m", ttftMs: 0 } });
    // Only model icon should be present, not the Zap for TTFT
    const icons = screen.getAllByTestId(/icon-/);
    expect(icons.map((i) => i.dataset.testid)).not.toContain("icon-zap");
  });

  it("tooltip contém TTFT com valor", () => {
    renderMeta({ metadata: { ttftMs: 123.7 } });
    const el = screen.getByTitle(/TTFT: 124ms/);
    expect(el).toBeInTheDocument();
  });
});

describe("MessageMetadata — inter-token latency", () => {
  beforeEach(() => mockShowMetadata.mockReturnValue(true));

  it("renderiza latência inter-token quando presente", () => {
    renderMeta({ metadata: { interTokenLatencyMs: 42.3 } });
    expect(screen.getByText("42ms/tok")).toBeInTheDocument();
  });

  it("não renderiza inter-token quando é 0", () => {
    renderMeta({ metadata: { modelId: "m", interTokenLatencyMs: 0 } });
    expect(screen.queryByText(/ms\/tok/)).not.toBeInTheDocument();
  });

  it("tooltip contém valor de latência", () => {
    renderMeta({ metadata: { interTokenLatencyMs: 15.8 } });
    const el = screen.getByTitle(/15\.8ms\/tok/);
    expect(el).toBeInTheDocument();
  });
});
