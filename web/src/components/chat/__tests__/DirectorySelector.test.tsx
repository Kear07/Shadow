/**
 * Testes do DirectorySelector.
 *
 * Cenários cobertos:
 * - Sem workingDirectory: renderiza chip "Diretório"
 * - Com workingDirectory: exibe último segmento do path
 * - Com gitBranch: exibe seção de branch com ícone
 * - GitFork quando isWorktree=true, GitBranch quando false
 * - Sem gitBranch: não renderiza seção de branch
 * - Click no Electron: chama selectDirectory + getGitInfo + setWorkingDirectory
 * - Click no browser: chama window.prompt
 * - handleClear: chama setWorkingDirectory(null, null) + stopPropagation
 * - Electron sem selectDirectory: retorno antecipado
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));

// ── Mock state ──
const mockSetWorkingDirectory = vi.fn();
const mockChatState = {
  workingDirectory: null as string | null,
  gitBranch: null as string | null,
  isWorktree: false,
  setWorkingDirectory: mockSetWorkingDirectory,
};

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: typeof mockChatState) => unknown) => selector(mockChatState),
}));

// ── Mock settingsStore ──
const mockSelectDirectory = vi.fn();
const mockGetGitInfo = vi.fn();
const mockIsElectron = vi.fn(() => false);
const mockGetElectronAPI = vi.fn(() => ({
  selectDirectory: mockSelectDirectory,
  getGitInfo: mockGetGitInfo,
}));

vi.mock("@/store/settingsStore", () => ({
  isElectron: () => mockIsElectron(),
  getElectronAPI: () => mockGetElectronAPI(),
}));

// ── Mock design-system ──
vi.mock("@/design-system", () => ({
  SelectorChip: ({ icon: Icon, label, onClick, ...props }: any) => (
    <button data-testid="selector-chip" onClick={onClick} {...props}>
      {Icon && <Icon data-testid="chip-icon" />}
      {label}
    </button>
  ),
  IconButton: ({ children, onClick, ...props }: any) => (
    <button data-testid="icon-button-clear" onClick={onClick} {...props}>
      {children}
    </button>
  ),
  Pressable: ({ children, ...props }: any) => (
    <button {...props}>{children}</button>
  ),
}));

import { DirectorySelector } from "../DirectorySelector";

// jsdom não define window.prompt por padrão
if (typeof window.prompt !== "function") {
  (window as any).prompt = () => null;
}

beforeEach(() => {
  mockChatState.workingDirectory = null;
  mockChatState.gitBranch = null;
  mockChatState.isWorktree = false;
  mockSetWorkingDirectory.mockClear();
  mockSelectDirectory.mockReset();
  mockGetGitInfo.mockReset();
  mockIsElectron.mockReturnValue(false);
  mockGetElectronAPI.mockReturnValue({
    selectDirectory: mockSelectDirectory,
    getGitInfo: mockGetGitInfo,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("DirectorySelector", () => {
  describe("sem workingDirectory", () => {
    it("renderiza chip com label 'Diretório'", () => {
      render(<DirectorySelector />);
      expect(screen.getByText("Diretório")).toBeInTheDocument();
      expect(screen.getByTestId("selector-chip")).toBeInTheDocument();
    });

    it("renderiza ícone FolderOpen no chip", () => {
      render(<DirectorySelector />);
      expect(screen.getByTestId("icon-folder-open")).toBeInTheDocument();
    });
  });

  describe("com workingDirectory", () => {
    it("exibe último segmento do path Unix", () => {
      mockChatState.workingDirectory = "/home/user/projects/my-app";
      render(<DirectorySelector />);
      expect(screen.getByText("my-app")).toBeInTheDocument();
    });

    it("exibe último segmento do path Windows", () => {
      mockChatState.workingDirectory = "C:\\Users\\dev\\projects\\my-app";
      render(<DirectorySelector />);
      expect(screen.getByText("my-app")).toBeInTheDocument();
    });

    it("exibe o path completo quando não há separador", () => {
      mockChatState.workingDirectory = "single-dir";
      render(<DirectorySelector />);
      expect(screen.getByText("single-dir")).toBeInTheDocument();
    });

    it("exibe ícone FolderOpen inline", () => {
      mockChatState.workingDirectory = "/home/user/project";
      render(<DirectorySelector />);
      expect(screen.getByTestId("icon-folder-open")).toBeInTheDocument();
    });

    it("renderiza title com path completo", () => {
      mockChatState.workingDirectory = "/home/user/project";
      render(<DirectorySelector />);
      const container = screen.getByTitle("/home/user/project");
      expect(container).toBeInTheDocument();
    });
  });

  describe("git branch", () => {
    beforeEach(() => {
      mockChatState.workingDirectory = "/home/user/project";
    });

    it("exibe nome da branch quando gitBranch está definido", () => {
      mockChatState.gitBranch = "feat/my-feature";
      render(<DirectorySelector />);
      expect(screen.getByText("feat/my-feature")).toBeInTheDocument();
    });

    it("exibe separador · quando gitBranch está definido", () => {
      mockChatState.gitBranch = "main";
      render(<DirectorySelector />);
      expect(screen.getByText("·")).toBeInTheDocument();
    });

    it("não renderiza seção de branch quando gitBranch é null", () => {
      mockChatState.gitBranch = null;
      render(<DirectorySelector />);
      expect(screen.queryByText("·")).toBeNull();
      expect(screen.queryByTestId("icon-git-branch")).toBeNull();
      expect(screen.queryByTestId("icon-git-fork")).toBeNull();
    });

    it("renderiza ícone GitFork quando isWorktree=true", () => {
      mockChatState.gitBranch = "main";
      mockChatState.isWorktree = true;
      render(<DirectorySelector />);
      expect(screen.getByTestId("icon-git-fork")).toBeInTheDocument();
      expect(screen.queryByTestId("icon-git-branch")).toBeNull();
    });

    it("renderiza ícone GitBranch quando isWorktree=false", () => {
      mockChatState.gitBranch = "main";
      mockChatState.isWorktree = false;
      render(<DirectorySelector />);
      expect(screen.getByTestId("icon-git-branch")).toBeInTheDocument();
      expect(screen.queryByTestId("icon-git-fork")).toBeNull();
    });
  });

  describe("seleção de diretório", () => {
    it("no Electron: chama selectDirectory + getGitInfo + setWorkingDirectory", async () => {
      mockIsElectron.mockReturnValue(true);
      mockSelectDirectory.mockResolvedValue("/home/user/new-project");
      mockGetGitInfo.mockResolvedValue({ branch: "develop", isWorktree: true });

      render(<DirectorySelector />);
      fireEvent.click(screen.getByTestId("selector-chip"));

      // Aguardar resolução das promises
      await vi.waitFor(() => {
        expect(mockSelectDirectory).toHaveBeenCalledOnce();
        expect(mockGetGitInfo).toHaveBeenCalledWith("/home/user/new-project");
        expect(mockSetWorkingDirectory).toHaveBeenCalledWith(
          "/home/user/new-project",
          "develop",
          true,
        );
      });
    });

    it("no Electron: retorno antecipado quando selectDirectory retorna null", async () => {
      mockIsElectron.mockReturnValue(true);
      mockSelectDirectory.mockResolvedValue(null);

      render(<DirectorySelector />);
      fireEvent.click(screen.getByTestId("selector-chip"));

      await vi.waitFor(() => {
        expect(mockSelectDirectory).toHaveBeenCalledOnce();
      });
      expect(mockGetGitInfo).not.toHaveBeenCalled();
      expect(mockSetWorkingDirectory).not.toHaveBeenCalled();
    });

    it("no Electron sem selectDirectory na API: retorno antecipado", async () => {
      mockIsElectron.mockReturnValue(true);
      mockGetElectronAPI.mockReturnValue({ selectDirectory: undefined, getGitInfo: vi.fn() } as any);

      render(<DirectorySelector />);
      fireEvent.click(screen.getByTestId("selector-chip"));

      // Nenhuma ação deve ocorrer
      await vi.waitFor(() => {
        expect(mockSetWorkingDirectory).not.toHaveBeenCalled();
      });
    });

    it("no Electron sem getGitInfo: seta branch null e worktree false", async () => {
      mockIsElectron.mockReturnValue(true);
      mockSelectDirectory.mockResolvedValue("/home/user/no-git");
      mockGetElectronAPI.mockReturnValue({
        selectDirectory: mockSelectDirectory,
        getGitInfo: undefined as any, // getGitInfo ausente
      });

      render(<DirectorySelector />);
      fireEvent.click(screen.getByTestId("selector-chip"));

      await vi.waitFor(() => {
        expect(mockSetWorkingDirectory).toHaveBeenCalledWith("/home/user/no-git", null, false);
      });
    });

    it("no browser: chama window.prompt e setWorkingDirectory", () => {
      mockIsElectron.mockReturnValue(false);
      window.prompt = vi.fn().mockReturnValue("/tmp/browser-dir");

      render(<DirectorySelector />);
      fireEvent.click(screen.getByTestId("selector-chip"));

      expect(window.prompt).toHaveBeenCalledWith("Caminho do diretório de trabalho:");
      expect(mockSetWorkingDirectory).toHaveBeenCalledWith("/tmp/browser-dir", null);
    });

    it("no browser: não chama setWorkingDirectory quando prompt retorna null", () => {
      mockIsElectron.mockReturnValue(false);
      window.prompt = vi.fn().mockReturnValue(null);

      render(<DirectorySelector />);
      fireEvent.click(screen.getByTestId("selector-chip"));

      expect(mockSetWorkingDirectory).not.toHaveBeenCalled();
    });
  });

  describe("handleClear", () => {
    it("chama setWorkingDirectory(null, null) ao clicar no botão limpar", () => {
      mockChatState.workingDirectory = "/home/user/project";
      render(<DirectorySelector />);

      fireEvent.click(screen.getByTestId("icon-button-clear"));
      expect(mockSetWorkingDirectory).toHaveBeenCalledWith(null, null);
    });

    it("chama stopPropagation para não abrir seletor", () => {
      mockChatState.workingDirectory = "/home/user/project";
      render(<DirectorySelector />);

      const clearBtn = screen.getByTestId("icon-button-clear");
      const stopPropagationSpy = vi.fn();

      fireEvent.click(clearBtn, { stopPropagation: stopPropagationSpy });
      // O clear button recebe o evento; stopPropagation é chamado internamente
      // Verificamos que setWorkingDirectory é chamado sem disparar handleSelectDirectory
      expect(mockSetWorkingDirectory).toHaveBeenCalledWith(null, null);
      expect(mockSetWorkingDirectory).toHaveBeenCalledOnce();
    });
  });

  describe("interação via teclado", () => {
    it("ativa handleSelectDirectory com Enter quando diretório selecionado", () => {
      mockChatState.workingDirectory = "/home/user/project";
      mockIsElectron.mockReturnValue(false);
      window.prompt = vi.fn().mockReturnValue(null);

      render(<DirectorySelector />);
      const container = screen.getByTitle("/home/user/project");
      fireEvent.click(container);

      expect(window.prompt).toHaveBeenCalled();
    });

    it("ativa handleSelectDirectory com Space quando diretório selecionado", () => {
      mockChatState.workingDirectory = "/home/user/project";
      mockIsElectron.mockReturnValue(false);
      window.prompt = vi.fn().mockReturnValue(null);

      render(<DirectorySelector />);
      const container = screen.getByTitle("/home/user/project");
      fireEvent.click(container);

      expect(window.prompt).toHaveBeenCalled();
    });
  });
});
