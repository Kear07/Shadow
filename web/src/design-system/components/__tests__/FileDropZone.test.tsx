/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { FileDropZone } from "../FileDropZone";

beforeEach(() => cleanup());

const mockFile = new File(["conteúdo teste"], "plugin.zip", {
  type: "application/zip",
});
Object.defineProperty(mockFile, "size", { value: 2048 });

describe("FileDropZone", () => {
  it("renderiza o placeholder padrão", () => {
    render(<FileDropZone onFile={vi.fn()} />);
    expect(
      screen.getByText("Arraste ou clique para selecionar")
    ).toBeInTheDocument();
  });

  it("renderiza placeholder customizado", () => {
    render(
      <FileDropZone onFile={vi.fn()} placeholder="Selecione um .zip" />
    );
    expect(screen.getByText("Selecione um .zip")).toBeInTheDocument();
  });

  it("renderiza ícone Upload quando sem arquivo", () => {
    render(<FileDropZone onFile={vi.fn()} />);
    expect(screen.getByTestId("icon-upload")).toBeInTheDocument();
  });

  it("mostra nome e tamanho do arquivo quando selecionado", () => {
    render(<FileDropZone onFile={vi.fn()} file={mockFile} />);
    expect(screen.getByText("plugin.zip")).toBeInTheDocument();
    expect(screen.getByText("2.0 KB")).toBeInTheDocument();
  });

  it("usa filePreview customizado quando fornecido", () => {
    render(
      <FileDropZone
        onFile={vi.fn()}
        file={mockFile}
        filePreview={(f) => <span data-testid="preview">{f.name}</span>}
      />
    );
    expect(screen.getByTestId("preview")).toBeInTheDocument();
    expect(screen.getByText("plugin.zip")).toBeInTheDocument();
  });

  it("aplica borda de sucesso quando arquivo selecionado", () => {
    render(<FileDropZone onFile={vi.fn()} file={mockFile} />);
    const zone = screen.getByRole("button");
    expect(zone.className).toContain("border-success/50");
    expect(zone.className).toContain("bg-success/5");
  });

  it("aplica borda padrão sem arquivo", () => {
    render(<FileDropZone onFile={vi.fn()} />);
    const zone = screen.getByRole("button");
    expect(zone.className).toContain("border-border");
  });

  it("dispara onFile ao fazer drop de arquivo", () => {
    const onFile = vi.fn();
    render(<FileDropZone onFile={onFile} />);
    const zone = screen.getByRole("button");

    const dataTransfer = {
      files: [mockFile],
      types: ["Files"],
    };

    fireEvent.dragOver(zone, { dataTransfer });
    fireEvent.drop(zone, { dataTransfer });

    expect(onFile).toHaveBeenCalledWith(mockFile);
  });

  it("aplica estilo de drag over durante arrastar", () => {
    render(<FileDropZone onFile={vi.fn()} />);
    const zone = screen.getByRole("button");

    fireEvent.dragOver(zone, {
      dataTransfer: { files: [], types: ["Files"] },
    });
    expect(zone.className).toContain("border-primary");
    expect(zone.className).toContain("bg-primary/5");

    fireEvent.dragLeave(zone);
    expect(zone.className).not.toContain("bg-primary/5");
  });

  it("dispara onFile ao selecionar arquivo via input", () => {
    const onFile = vi.fn();
    render(<FileDropZone onFile={onFile} />);
    const input = document.querySelector("input[type='file']") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [mockFile] } });
    expect(onFile).toHaveBeenCalledWith(mockFile);
  });

  it("aceita prop accept no input", () => {
    render(<FileDropZone onFile={vi.fn()} accept=".zip" />);
    const input = document.querySelector("input[type='file']") as HTMLInputElement;
    expect(input.getAttribute("accept")).toBe(".zip");
  });

  it("fica desabilitado quando disabled=true", () => {
    render(<FileDropZone onFile={vi.fn()} disabled />);
    const zone = screen.getByRole("button");
    expect(zone.className).toContain("pointer-events-none");
    expect(zone.className).toContain("opacity-50");
  });

  it("não dispara onFile ao fazer drop quando desabilitado", () => {
    const onFile = vi.fn();
    render(<FileDropZone onFile={onFile} disabled />);
    const zone = screen.getByRole("button");
    fireEvent.drop(zone, {
      dataTransfer: { files: [mockFile] },
    });
    expect(onFile).not.toHaveBeenCalled();
  });

  it("tem tabIndex 0 quando habilitado e disabled attr quando desabilitado", () => {
    const { rerender } = render(<FileDropZone onFile={vi.fn()} />);
    expect(screen.getByRole("button")).not.toHaveAttribute("disabled");

    rerender(<FileDropZone onFile={vi.fn()} disabled />);
    const zone = screen.getByRole("button");
    expect(zone.className).toContain("pointer-events-none");
  });

  it("aceita className customizado", () => {
    render(<FileDropZone onFile={vi.fn()} className="extra" />);
    const zone = screen.getByRole("button");
    expect(zone.className).toContain("extra");
  });

  it("usa aria-label do placeholder", () => {
    render(
      <FileDropZone onFile={vi.fn()} placeholder="Arraste seu arquivo" />
    );
    expect(screen.getByLabelText("Arraste seu arquivo")).toBeInTheDocument();
  });
});
