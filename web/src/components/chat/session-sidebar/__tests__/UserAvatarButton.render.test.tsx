/**
 * @vitest-environment happy-dom
 *
 * Testes de render para UserAvatarButton — cobre:
 *   - Não renderiza quando perfil é null
 *   - Renderiza iniciais do nome
 *   - Click abre dropdown com info do usuário e da máquina
 *   - Click fora fecha dropdown
 *   - Escape fecha dropdown
 *   - Aria-label e aria-expanded corretos
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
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

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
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

});
