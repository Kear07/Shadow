/**
 * Testes de renderização do AttachmentGallery.
 *
 * Cenários cobertos:
 * - Retorna null quando attachments vazio
 * - Renderiza imagens via AttachmentImage para tipos image/*
 * - Renderiza badges de arquivo para tipos não-imagem
 * - Mix de imagens e arquivos renderiza ambos
 * - Alinhamento justify-end para isUser=true
 * - Alinhamento justify-start para isUser=false
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));

// Mock AttachmentImage como componente simples
vi.mock("../AttachmentImage", () => ({
  AttachmentImage: ({ att, className }: { att: { id: string; name: string }; className?: string }) => (
    <img data-testid={`attachment-img-${att.id}`} alt={att.name} className={className} />
  ),
}));

import { AttachmentGallery } from "../AttachmentGallery";
import type { FileAttachment } from "@shadow/shared";

function makeAttachment(overrides?: Partial<FileAttachment>): FileAttachment {
  return {
    id: "att-1",
    name: "file.txt",
    size: 1024,
    type: "text/plain",
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
});

describe("AttachmentGallery", () => {
  it("retorna null quando attachments vazio", () => {
    const { container } = render(<AttachmentGallery attachments={[]} isUser={false} />);
    expect(container.innerHTML).toBe("");
  });

  it("renderiza AttachmentImage para tipos image/*", () => {
    const attachments = [
      makeAttachment({ id: "img-1", name: "foto.png", type: "image/png" }),
    ];
    render(<AttachmentGallery attachments={attachments} isUser={false} />);
    expect(screen.getByTestId("attachment-img-img-1")).toBeTruthy();
  });

  it("renderiza badge de arquivo para tipos não-imagem", () => {
    const attachments = [
      makeAttachment({ id: "file-1", name: "relatorio.pdf", type: "application/pdf" }),
    ];
    render(<AttachmentGallery attachments={attachments} isUser={false} />);
    expect(screen.getByText("relatorio.pdf")).toBeTruthy();
  });

  it("renderiza mix de imagens e arquivos", () => {
    const attachments = [
      makeAttachment({ id: "img-1", name: "foto.jpg", type: "image/jpeg" }),
      makeAttachment({ id: "file-1", name: "doc.pdf", type: "application/pdf" }),
    ];
    render(<AttachmentGallery attachments={attachments} isUser={false} />);
    expect(screen.getByTestId("attachment-img-img-1")).toBeTruthy();
    expect(screen.getByText("doc.pdf")).toBeTruthy();
  });

  it("alinhamento justify-end para isUser=true", () => {
    const attachments = [makeAttachment({ id: "f-1", name: "x.txt" })];
    const { container } = render(<AttachmentGallery attachments={attachments} isUser={true} />);
    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper.className).toContain("justify-end");
  });

  it("alinhamento justify-start para isUser=false", () => {
    const attachments = [makeAttachment({ id: "f-1", name: "x.txt" })];
    const { container } = render(<AttachmentGallery attachments={attachments} isUser={false} />);
    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper.className).toContain("justify-start");
  });

  it("renderiza múltiplos attachments com keys únicas", () => {
    const attachments = [
      makeAttachment({ id: "a1", name: "a.txt" }),
      makeAttachment({ id: "a2", name: "b.txt" }),
      makeAttachment({ id: "a3", name: "c.txt" }),
    ];
    render(<AttachmentGallery attachments={attachments} isUser={false} />);
    expect(screen.getByText("a.txt")).toBeTruthy();
    expect(screen.getByText("b.txt")).toBeTruthy();
    expect(screen.getByText("c.txt")).toBeTruthy();
  });
});
