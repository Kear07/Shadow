/**
 * ReleasesPanel — testes complementares de cobertura.
 *
 * Cenários NÃO cobertos no teste principal:
 * - Expandir release notes (toggle expand/collapse)
 * - Download handler abre URL no S3
 * - Empty state quando filtro não retorna releases
 * - Retry ao clicar "Tentar novamente" refaz fetch
 * - handleToggleExpand com notesCache undefined faz fetch de notes
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

const mockElectronAPI = vi.hoisted(() => ({
  fetchReleases: vi.fn(),
  fetchReleaseNotesForVersion: vi.fn(),
  platform: "darwin",
  arch: "arm64",
}));

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

vi.mock("@/components/MarkdownLazy", () => ({
  MarkdownLazy: ({ content }: { content: string }) => <div data-testid="markdown">{content}</div>,
}));

Object.defineProperty(window, "electronAPI", {
  value: mockElectronAPI,
  writable: true,
  configurable: true,
});

import { ReleasesPanel } from "../ReleasesPanel";

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

const RELEASES_DATA = {
  latest: "2.5.0",
  versions: [
    {
      version: "2.5.0",
      date: "2026-03-01",
      isAlpha: false,
      files: {
        "mac-arm64": { dmg: "releases/2.5.0/app-arm64.dmg", zip: "releases/2.5.0/app-arm64.zip" },
      },
    },
    {
      version: "2.5.1-alpha.1",
      date: "2026-03-05",
      isAlpha: true,
      files: {
        "mac-arm64": { dmg: "alpha/2.5.1-alpha.1/app-arm64.dmg" },
      },
    },
  ],
};

describe("ReleasesPanel — cobertura complementar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockElectronAPI.fetchReleases.mockResolvedValue(RELEASES_DATA);
    mockElectronAPI.fetchReleaseNotesForVersion.mockResolvedValue("# Changelog\n- Fix bug");
  });

  afterEach(cleanup);

  it("expandir release carrega e exibe notes", async () => {
    render(
      <ReleasesPanel open onClose={vi.fn()} currentVersion="2.4.0" isAlphaChannel={false} />,
    );
    await flushPromises();

    // Clicar no chevron do primeiro release pra expandir
    const expandBtns = screen.getAllByLabelText("Expandir");
    fireEvent.click(expandBtns[0]);
    await flushPromises();

    expect(mockElectronAPI.fetchReleaseNotesForVersion).toHaveBeenCalledWith("2.5.0");
    expect(screen.getByTestId("markdown")).toBeInTheDocument();
    expect(screen.getByTestId("markdown").textContent).toContain("Changelog");
  });

  it("recolher release esconde notes", async () => {
    render(
      <ReleasesPanel open onClose={vi.fn()} currentVersion="2.4.0" isAlphaChannel={false} />,
    );
    await flushPromises();

    // Expandir
    const expandBtns = screen.getAllByLabelText("Expandir");
    fireEvent.click(expandBtns[0]);
    await flushPromises();

    // Recolher
    const collapseBtns = screen.getAllByLabelText("Recolher");
    fireEvent.click(collapseBtns[0]);
    await flushPromises();

    expect(screen.queryByTestId("markdown")).not.toBeInTheDocument();
  });

  it("download handler abre URL no GitHub", async () => {
    const mockWindowOpen = vi.spyOn(window, "open").mockImplementation(() => null);

    render(
      <ReleasesPanel open onClose={vi.fn()} currentVersion="2.4.0" isAlphaChannel={false} />,
    );
    await flushPromises();

    const downloadBtns = screen.getAllByText("Download");
    fireEvent.click(downloadBtns[0]);

    expect(mockWindowOpen).toHaveBeenCalledWith(
      expect.stringContaining("github.com/Kear07/shadow"),
      "_blank",
    );

    mockWindowOpen.mockRestore();
  });

  it("retry ao clicar 'Tentar novamente' refaz fetchReleases", async () => {
    mockElectronAPI.fetchReleases
      .mockRejectedValueOnce(new Error("fail"))
      .mockResolvedValueOnce(RELEASES_DATA);

    render(
      <ReleasesPanel open onClose={vi.fn()} currentVersion="2.4.0" isAlphaChannel={false} />,
    );
    await flushPromises();

    expect(screen.getByText("Falha ao buscar releases")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Tentar novamente"));
    await flushPromises();

    expect(mockElectronAPI.fetchReleases).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText("v2.5.0").length).toBeGreaterThanOrEqual(1);
  });

  it("release notes fetch failure mostra fallback 'Changelog não disponível'", async () => {
    mockElectronAPI.fetchReleaseNotesForVersion.mockRejectedValueOnce(new Error("not found"));

    render(
      <ReleasesPanel open onClose={vi.fn()} currentVersion="2.4.0" isAlphaChannel={false} />,
    );
    await flushPromises();

    const expandBtns = screen.getAllByLabelText("Expandir");
    fireEvent.click(expandBtns[0]);
    await flushPromises();

    expect(screen.getByText("Changelog não disponível para esta versão")).toBeInTheDocument();
  });
});
