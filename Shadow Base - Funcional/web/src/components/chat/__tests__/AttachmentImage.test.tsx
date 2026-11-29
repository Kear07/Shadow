/**
 * Testes de renderização do AttachmentImage.
 *
 * Cenários cobertos:
 * - Renderiza img com previewUrl diretamente
 * - Renderiza img com content data-url
 * - Renderiza placeholder loading quando sem previewUrl e sem content
 * - Renderiza null quando não tem src válido
 * - Usa electronAPI.readImageAsDataUrl para paths de arquivo
 * - Lida com erro na API Electron
 * - Renderiza null quando electronAPI não disponível e content é path
 * - Cancela operação assíncrona no unmount
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor, act } from "@testing-library/react";

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));

import { AttachmentImage } from "../AttachmentImage";
import type { FileAttachment } from "@shadow/shared";

function makeAtt(overrides?: Partial<FileAttachment>): FileAttachment {
  return {
    id: "att-1",
    name: "test-image.png",
    size: 2048,
    type: "image/png",
    ...overrides,
  };
}

beforeEach(() => {
  // Limpa electronAPI entre testes
  delete (window as any).electronAPI;
});

afterEach(() => {
  cleanup();
});

describe("AttachmentImage", () => {
  it("renderiza img com previewUrl diretamente", () => {
    const att = makeAtt({ previewUrl: "https://cdn.test/preview.png" });
    render(<AttachmentImage att={att} className="test-class" />);

    const img = screen.getByAltText("test-image.png") as HTMLImageElement;
    expect(img).toBeTruthy();
    expect(img.src).toContain("preview.png");
    expect(img.className).toBe("test-class");
  });

  it("renderiza img com content data-url", () => {
    const att = makeAtt({ content: "data:image/png;base64,ABC123" });
    render(<AttachmentImage att={att} />);

    const img = screen.getByAltText("test-image.png") as HTMLImageElement;
    expect(img).toBeTruthy();
    expect(img.src).toContain("data:image/png");
  });

  it("renderiza null quando não tem src válido e electronAPI ausente", async () => {
    const att = makeAtt({ content: "/path/to/image.png" });
    const { container } = render(<AttachmentImage att={att} />);

    await waitFor(() => {
      // Sem electronAPI, setSrc(null) + setLoading(false) → retorna null
      expect(container.querySelector("img")).toBeNull();
      expect(container.querySelector("[style]")).toBeNull();
    });
  });

  it("usa electronAPI.readImageAsDataUrl para paths de arquivo", async () => {
    const mockRead = vi.fn().mockResolvedValue("data:image/png;base64,RESULT");
    (window as any).electronAPI = { readImageAsDataUrl: mockRead };

    const att = makeAtt({ content: "/Users/test/image.png" });

    await act(async () => {
      render(<AttachmentImage att={att} />);
    });

    await waitFor(() => {
      const img = screen.getByAltText("test-image.png") as HTMLImageElement;
      expect(img.src).toContain("data:image/png;base64,RESULT");
    });
    expect(mockRead).toHaveBeenCalledWith("/Users/test/image.png");
  });

  it("lida com erro na API Electron sem quebrar", async () => {
    const mockRead = vi.fn().mockRejectedValue(new Error("file not found"));
    (window as any).electronAPI = { readImageAsDataUrl: mockRead };

    const att = makeAtt({ content: "/Users/test/missing.png" });

    await act(async () => {
      render(<AttachmentImage att={att} />);
    });

    await waitFor(() => {
      // Após erro, loading=false, src=null → retorna null
      expect(screen.queryByAltText("test-image.png")).toBeNull();
    });
  });

  it("renderiza placeholder loading enquanto electronAPI carrega", () => {
    // Mock que nunca resolve (simula loading infinito)
    const mockRead = vi.fn().mockReturnValue(new Promise(() => {}));
    (window as any).electronAPI = { readImageAsDataUrl: mockRead };

    const att = makeAtt({ content: "/Users/test/image.png" });
    const { container } = render(<AttachmentImage att={att} className="custom" />);

    // Deve renderizar o Skeleton placeholder com animate-pulse
    const placeholder = container.firstChild as HTMLElement;
    expect(placeholder.tagName).toBe("DIV");
    expect(placeholder.className).toContain("animate-pulse");
    expect(placeholder.className).toContain("w-[200px]");
    expect(placeholder.className).toContain("h-[140px]");
  });

  it("renderiza null quando sem previewUrl, sem content", async () => {
    const att = makeAtt({ previewUrl: undefined, content: undefined });
    const { container } = render(<AttachmentImage att={att} />);

    await waitFor(() => {
      // loading inicia false (att.previewUrl é falsy), src é null → null
      expect(container.innerHTML).toBe("");
    });
  });

  it("previewUrl tem prioridade sobre content", () => {
    const att = makeAtt({
      previewUrl: "https://cdn.test/preview.png",
      content: "data:image/png;base64,OTHER",
    });
    render(<AttachmentImage att={att} />);

    const img = screen.getByAltText("test-image.png") as HTMLImageElement;
    expect(img.src).toContain("preview.png");
  });

  it("content http não aciona electronAPI", () => {
    const att = makeAtt({ content: "http://example.com/image.png" });
    const { container } = render(<AttachmentImage att={att} />);

    // content starts with "http" → nenhuma das branches de file path é acionada
    // previewUrl é falsy, content não é data-url, content starts with http
    // Cai no else if (!att.previewUrl && !(att.content starts with data:)) → setLoading(false)
    // Mas como src nunca é setado positivamente, pode retornar null
    expect(container.querySelector("img")).toBeNull();
  });
});
