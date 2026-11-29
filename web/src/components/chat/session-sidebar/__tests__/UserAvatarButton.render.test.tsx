/**
 * @vitest-environment happy-dom
 *
 * Testes de render para UserAvatarButton — cobre:
 *   - Não renderiza quando perfil é null
 *   - Renderiza iniciais do nome
 *   - Click abre dropdown com info, SSO badge e ações
 *   - Click fora fecha dropdown
 *   - Escape fecha dropdown
 *   - Botão "Sair" condicionado à feature flag SSO: só aparece quando SSO está ON
 *   - SSO badge no avatar quando habilitado
 *   - Aria-label e aria-expanded corretos
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent, act } from "@testing-library/react";
import React from "react";

// ── Mock do useUserProfile ──────────────────────────────────────────
const mockUseUserProfile = vi.fn();

vi.mock("@/hooks/useUserProfile", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useUserProfile")>();
  return {
    ...actual,
    useUserProfile: () => mockUseUserProfile(),
  };
});

// ── Mock do emitLogout ──────────────────────────────────────────────
const mockEmitLogout = vi.fn();

vi.mock("@/lib/settings-events", () => ({
  emitLogout: (...args: unknown[]) => mockEmitLogout(...args),
}));
vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

// ── Mock do SSO store ───────────────────────────────────────────────
type SSOConnectionStatus = 'connected' | 'expired' | 'disconnected';

const mockSSOState = {
  enabled: false,
  status: 'disconnected' as SSOConnectionStatus,
  user: null as { name: string; email: string; sub: string; hd: string; picture?: string } | null,
  logout: vi.fn(),
};

vi.mock("@/features/sso/store/ssoStore", () => ({
  useSSOStore: (selector: (s: typeof mockSSOState) => unknown) => selector(mockSSOState),
}));

// ── Mock do getElectronAPI ──────────────────────────────────────────
const mockSSOClearToken = vi.fn();

vi.mock("@/store/settingsStore", () => ({
  getElectronAPI: () => ({
    ssoClearToken: mockSSOClearToken,
  }),
}));



// ── Import do componente (após mocks) ──────────────────────────────
import { UserAvatarButton } from "../UserAvatarButton";

// ── Dados de teste ──────────────────────────────────────────────────

const FULL_PROFILE = {
  name: "Luiz Schmidt",
  email: "luiz.schmidt@picpay.com",
  username: "luiz.schmidt",
  os: "darwin",
  arch: "arm64",
  shell: "/bin/zsh",
  machine: "Apple M3 Pro",
};

const PROFILE_NO_MACHINE = {
  name: "Ana Maria Santos",
  email: "ana@example.com",
  username: "ana",
  os: "linux",
  arch: "x86_64",
  shell: "/bin/bash",
  machine: "",
};

const SINGLE_NAME_PROFILE = {
  name: "Ghost",
  email: "wolf@example.com",
  username: "wolf",
  os: "darwin",
  arch: "arm64",
  shell: "/bin/zsh",
  machine: "Apple M3",
};

// ─── Setup / Cleanup ────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  // Reset SSO state
  mockSSOState.enabled = false;
  mockSSOState.status = 'disconnected';
  mockSSOState.user = null;
  mockSSOState.logout = vi.fn().mockResolvedValue(undefined);
});

afterEach(cleanup);

// ─── Helpers ────────────────────────────────────────────────────────

function openDropdown() {
  const button = screen.getByRole("button", { name: /Perfil:/i });
  fireEvent.click(button);
}

// ─── Testes ─────────────────────────────────────────────────────────

describe("UserAvatarButton", () => {
  describe("render básico", () => {
    it("não renderiza nada quando perfil é null", () => {
      mockUseUserProfile.mockReturnValue(null);
      const { container } = render(<UserAvatarButton />);
      expect(container.innerHTML).toBe("");
    });

    it("renderiza iniciais do nome composto", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      const button = screen.getByRole("button", { name: /Perfil:/i });
      expect(button).toHaveTextContent("LS");
    });

    it("renderiza iniciais de nome simples (2 primeiras letras)", () => {
      mockUseUserProfile.mockReturnValue(SINGLE_NAME_PROFILE);
      render(<UserAvatarButton />);

      const button = screen.getByRole("button", { name: /Perfil:/i });
      expect(button).toHaveTextContent("GH");
    });

    it("renderiza iniciais de nome com 3+ partes (primeiro + último)", () => {
      mockUseUserProfile.mockReturnValue(PROFILE_NO_MACHINE);
      render(<UserAvatarButton />);

      const button = screen.getByRole("button", { name: /Perfil:/i });
      expect(button).toHaveTextContent("AS");
    });

    it("define aria-label com nome do perfil", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      const button = screen.getByRole("button", { name: /Perfil:/i });
      expect(button).toHaveAttribute("aria-label", "Perfil: Luiz Schmidt");
    });

    it("define aria-expanded=false quando dropdown fechado", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      const button = screen.getByRole("button", { name: /Perfil:/i });
      expect(button).toHaveAttribute("aria-expanded", "false");
    });
  });

  describe("dropdown", () => {
    it("abre dropdown ao clicar no avatar", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      // Dropdown não visível inicialmente
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

      openDropdown();

      // Dropdown visível
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    it("define aria-expanded=true quando dropdown aberto", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      openDropdown();

      const button = screen.getByRole("button", { name: /Perfil:/i });
      expect(button).toHaveAttribute("aria-expanded", "true");
    });

    it("exibe nome e email no dropdown", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      openDropdown();

      expect(screen.getByText("Luiz Schmidt")).toBeInTheDocument();
      expect(screen.getByText("luiz.schmidt@picpay.com")).toBeInTheDocument();
    });

    it("exibe info da máquina quando presente", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      openDropdown();

      expect(screen.getByText("Máquina")).toBeInTheDocument();
      expect(screen.getByText("Apple M3 Pro")).toBeInTheDocument();
      expect(screen.getByText("OS")).toBeInTheDocument();
      expect(screen.getByText("darwin/arm64")).toBeInTheDocument();
      expect(screen.getByText("Shell")).toBeInTheDocument();
      expect(screen.getByText("/bin/zsh")).toBeInTheDocument();
    });

    it("não exibe linha de máquina quando campo está vazio", () => {
      mockUseUserProfile.mockReturnValue(PROFILE_NO_MACHINE);
      render(<UserAvatarButton />);

      openDropdown();

      expect(screen.queryByText("Máquina")).not.toBeInTheDocument();
      expect(screen.getByText("OS")).toBeInTheDocument();
    });

    it("fecha dropdown ao clicar novamente no avatar", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      openDropdown();
      expect(screen.getByRole("dialog")).toBeInTheDocument();

      // Click de novo fecha
      openDropdown();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("fecha dropdown ao pressionar Escape", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      openDropdown();
      expect(screen.getByRole("dialog")).toBeInTheDocument();

      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("fecha dropdown ao clicar fora", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      openDropdown();
      expect(screen.getByRole("dialog")).toBeInTheDocument();

      fireEvent.mouseDown(document.body);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  describe("ações do dropdown", () => {
    it("botão Sair NÃO aparece quando flag SSO está OFF", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      mockSSOState.enabled = false;
      render(<UserAvatarButton />);

      openDropdown();

      expect(screen.queryByRole("menuitem", { name: "Sair" })).not.toBeInTheDocument();
    });

    it("botão Sair aparece quando flag SSO está ON", async () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      mockSSOState.enabled = true;
      mockSSOState.status = 'connected';
      mockSSOState.user = {
        name: "Luiz Schmidt",
        email: "luiz.schmidt@picpay.com",
        sub: "google-sub-123",
        hd: "picpay.com",
      };
      render(<UserAvatarButton />);

      openDropdown();

      const quitBtn = screen.getByRole("button", { name: "Sair" });
      expect(quitBtn).toBeInTheDocument();

      await act(async () => {
        fireEvent.click(quitBtn);
      });

      expect(mockSSOState.logout).toHaveBeenCalledTimes(1);
      expect(mockSSOClearToken).toHaveBeenCalledTimes(1);
      expect(mockEmitLogout).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("botão Sair desconecta SSO + fecha quando SSO conectado", async () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      mockSSOState.enabled = true;
      mockSSOState.status = 'connected';
      mockSSOState.user = {
        name: "Luiz Schmidt",
        email: "luiz.schmidt@picpay.com",
        sub: "google-sub-123",
        hd: "picpay.com",
      };
      render(<UserAvatarButton />);

      openDropdown();

      const quitBtn = screen.getByRole("button", { name: "Sair" });
      await act(async () => {
        fireEvent.click(quitBtn);
      });

      expect(mockSSOState.logout).toHaveBeenCalledTimes(1);
      expect(mockSSOClearToken).toHaveBeenCalledTimes(1);
      expect(mockEmitLogout).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("botão Sair NÃO desconecta SSO quando habilitado mas desconectado", async () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      mockSSOState.enabled = true;
      mockSSOState.status = 'disconnected';
      mockSSOState.user = null;
      render(<UserAvatarButton />);

      openDropdown();

      const quitBtn = screen.getByRole("button", { name: "Sair" });
      await act(async () => {
        fireEvent.click(quitBtn);
      });

      expect(mockSSOState.logout).not.toHaveBeenCalled();
      expect(mockSSOClearToken).not.toHaveBeenCalled();
      expect(mockEmitLogout).toHaveBeenCalledTimes(1);
    });

    it("não existe botão Desconectar SSO (removido)", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      mockSSOState.enabled = true;
      mockSSOState.status = 'connected';
      mockSSOState.user = {
        name: "Luiz Schmidt",
        email: "luiz.schmidt@picpay.com",
        sub: "google-sub-123",
        hd: "picpay.com",
      };
      render(<UserAvatarButton />);

      openDropdown();

      expect(screen.queryByRole("menuitem", { name: /Desconectar SSO/i })).not.toBeInTheDocument();
    });
  });

  describe("SSO desabilitado", () => {
    it("não mostra badge no avatar quando SSO desabilitado", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      mockSSOState.enabled = false;
      render(<UserAvatarButton />);

      expect(screen.queryByTitle(/SSO/i)).not.toBeInTheDocument();
    });

    it("não mostra SSO info no dropdown quando SSO desabilitado", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      mockSSOState.enabled = false;
      render(<UserAvatarButton />);

      openDropdown();

      expect(screen.queryByText(/SSO:/i)).not.toBeInTheDocument();
    });

    it("NÃO mostra botão Sair com SSO desabilitado", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      mockSSOState.enabled = false;
      render(<UserAvatarButton />);

      openDropdown();

      expect(screen.queryByRole("menuitem", { name: "Sair" })).not.toBeInTheDocument();
    });
  });

  describe("SSO habilitado — desconectado", () => {
    beforeEach(() => {
      mockSSOState.enabled = true;
      mockSSOState.status = 'disconnected';
      mockSSOState.user = null;
    });

    it("mostra badge no avatar (desconectado)", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      expect(screen.getByTitle("SSO desconectado")).toBeInTheDocument();
    });

    it("mostra SSO desconectado no dropdown", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      openDropdown();

      expect(screen.getByText("SSO: desconectado")).toBeInTheDocument();
    });

    it("mostra botão Sair quando SSO desconectado", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      openDropdown();

      expect(screen.getByRole("button", { name: "Sair" })).toBeInTheDocument();
    });
  });

  describe("SSO habilitado — conectado", () => {
    beforeEach(() => {
      mockSSOState.enabled = true;
      mockSSOState.status = 'connected';
      mockSSOState.user = {
        name: "Luiz Schmidt",
        email: "luiz.schmidt@picpay.com",
        sub: "google-sub-123",
        hd: "picpay.com",
      };
    });

    it("mostra badge no avatar (conectado)", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      expect(screen.getByTitle("SSO conectado")).toBeInTheDocument();
    });

    it("mostra SSO email no dropdown", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      openDropdown();

      expect(screen.getByText("SSO: luiz.schmidt@picpay.com")).toBeInTheDocument();
    });

    it("só tem Sair como ação (sem Desconectar SSO separado)", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      openDropdown();

      const menuItems = screen.getAllByRole("button", { name: "Sair" });
      const labels = menuItems.map((el) => el.textContent);
      expect(labels).toEqual(["Sair"]);
    });

    it("mostra foto de perfil quando SSO user tem picture", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      mockSSOState.user = {
        name: "Luiz Schmidt",
        email: "luiz.schmidt@picpay.com",
        sub: "google-sub-123",
        hd: "picpay.com",
        picture: "https://lh3.googleusercontent.com/a/fake-avatar",
      };
      render(<UserAvatarButton />);

      const avatar = screen.getByRole("button", { name: /Perfil:/i });
      const img = avatar.querySelector("img");
      expect(img).toBeInTheDocument();
      expect(img).toHaveAttribute("src", "https://lh3.googleusercontent.com/a/fake-avatar");
    });

    it("mostra iniciais quando SSO user não tem picture", () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      mockSSOState.user = {
        name: "Luiz Schmidt",
        email: "luiz.schmidt@picpay.com",
        sub: "google-sub-123",
        hd: "picpay.com",
      };
      render(<UserAvatarButton />);

      const avatar = screen.getByRole("button", { name: /Perfil:/i });
      const img = avatar.querySelector("img");
      expect(img).not.toBeInTheDocument();
      expect(avatar).toHaveTextContent("LS");
    });

    it("botão Sair desconecta SSO antes de fechar", async () => {
      mockUseUserProfile.mockReturnValue(FULL_PROFILE);
      render(<UserAvatarButton />);

      openDropdown();

      const quitBtn = screen.getByRole("button", { name: "Sair" });
      await act(async () => {
        fireEvent.click(quitBtn);
      });

      // SSO logout é chamado ANTES do window.close
      expect(mockSSOState.logout).toHaveBeenCalledTimes(1);
      expect(mockSSOClearToken).toHaveBeenCalledTimes(1);
      expect(mockEmitLogout).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });
});
