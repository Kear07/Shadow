/** @vitest-environment happy-dom */
import { describe, it, expect, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { ChatInputShell } from "../ChatInputShell";
import { createRef } from "react";

beforeEach(() => cleanup());

describe("ChatInputShell", () => {
  it("renderiza children", () => {
    render(<ChatInputShell>Input area</ChatInputShell>);
    expect(screen.getByText("Input area")).toBeInTheDocument();
  });

  it("renderiza replyPreview quando fornecido", () => {
    render(
      <ChatInputShell replyPreview={<div data-testid="reply">Reply</div>}>
        Input
      </ChatInputShell>,
    );
    expect(screen.getByTestId("reply")).toBeInTheDocument();
  });

  it("não renderiza wrapper de replyPreview quando ausente", () => {
    const { container } = render(<ChatInputShell>Input</ChatInputShell>);
    const wrappers = container.querySelectorAll(".mb-1\\.5");
    expect(wrappers.length).toBe(0);
  });

  it("renderiza filePreview quando fornecido", () => {
    render(
      <ChatInputShell filePreview={<div data-testid="file">File</div>}>
        Input
      </ChatInputShell>,
    );
    expect(screen.getByTestId("file")).toBeInTheDocument();
  });

  it("renderiza selectors quando fornecido", () => {
    render(
      <ChatInputShell selectors={<div data-testid="sel">MCP</div>}>
        Input
      </ChatInputShell>,
    );
    expect(screen.getByTestId("sel")).toBeInTheDocument();
  });

  it("aplica classe input-processing-glow quando processing=true", () => {
    const { container } = render(
      <ChatInputShell processing>Input</ChatInputShell>,
    );
    const bubble = container.querySelector(".bubble-input");
    expect(bubble!.className).toContain("input-processing-glow");
  });

  it("não aplica processing-glow quando processing=false (default)", () => {
    const { container } = render(<ChatInputShell>Input</ChatInputShell>);
    const bubble = container.querySelector(".bubble-input");
    expect(bubble!.className).not.toContain("input-processing-glow");
  });

  it("aplica classe chat-input-elevated quando elevated=true", () => {
    const { container } = render(
      <ChatInputShell elevated>Input</ChatInputShell>,
    );
    const bubble = container.querySelector(".bubble-input");
    expect(bubble!.className).toContain("chat-input-elevated");
  });

  it("não aplica elevated quando elevated=false (default)", () => {
    const { container } = render(<ChatInputShell>Input</ChatInputShell>);
    const bubble = container.querySelector(".bubble-input");
    expect(bubble!.className).not.toContain("chat-input-elevated");
  });

  it("aceita className customizado", () => {
    const { container } = render(
      <ChatInputShell className="extra">Input</ChatInputShell>,
    );
    expect(container.firstElementChild!.className).toContain("extra");
  });

  it("encaminha ref para o div raiz", () => {
    const ref = createRef<HTMLDivElement>();
    render(<ChatInputShell ref={ref}>Input</ChatInputShell>);
    expect(ref.current).toBeTruthy();
    expect(ref.current!.tagName).toBe("DIV");
  });

  it("aplica classes base de padding no container", () => {
    const { container } = render(<ChatInputShell>Input</ChatInputShell>);
    const el = container.firstElementChild!;
    expect(el.className).toContain("px-2.5");
    expect(el.className).toContain("pb-2.5");
  });

  it("renderiza todos os slots na ordem correta", () => {
    const { container } = render(
      <ChatInputShell
        replyPreview={<div data-testid="reply">R</div>}
        filePreview={<div data-testid="file">F</div>}
        selectors={<div data-testid="sel">S</div>}
      >
        <div data-testid="input">I</div>
      </ChatInputShell>,
    );
    const root = container.firstElementChild!;
    const html = root.innerHTML;
    const replyPos = html.indexOf("reply");
    const filePos = html.indexOf("file");
    const selPos = html.indexOf("sel");
    const inputPos = html.indexOf("input");
    // replyPreview -> filePreview -> selectors -> input
    expect(replyPos).toBeLessThan(filePos);
    expect(filePos).toBeLessThan(selPos);
    expect(selPos).toBeLessThan(inputPos);
  });
});
