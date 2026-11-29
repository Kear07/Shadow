/** @vitest-environment happy-dom */
import { describe, it, expect, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { ChatInputBar } from "../ChatInputBar";

beforeEach(() => cleanup());

describe("ChatInputBar", () => {
  it("renderiza children (slot central)", () => {
    render(<ChatInputBar>Editor aqui</ChatInputBar>);
    expect(screen.getByText("Editor aqui")).toBeInTheDocument();
  });

  it("renderiza leading slot quando fornecido", () => {
    render(
      <ChatInputBar leading={<span data-testid="lead">L</span>}>
        Editor
      </ChatInputBar>,
    );
    expect(screen.getByTestId("lead")).toBeInTheDocument();
  });

  it("renderiza trailing slot quando fornecido", () => {
    render(
      <ChatInputBar trailing={<button data-testid="trail">Send</button>}>
        Editor
      </ChatInputBar>,
    );
    expect(screen.getByTestId("trail")).toBeInTheDocument();
  });

  it("não renderiza wrapper de trailing quando trailing é undefined", () => {
    const { container } = render(<ChatInputBar>Editor</ChatInputBar>);
    const flexRow = container.querySelector(".flex.items-end.gap-2");
    // children do flex-row: children slot (flex-1) — sem trailing div
    const childDivs = flexRow?.querySelectorAll(":scope > div");
    expect(childDivs?.length).toBe(1); // só o flex-1 wrapper
  });

  it("aplica borda superior quando divided=true", () => {
    const { container } = render(<ChatInputBar divided>Editor</ChatInputBar>);
    const el = container.firstElementChild!;
    expect(el.className).toContain("border-t");
    expect(el.className).toContain("border-border/40");
  });

  it("não aplica borda quando divided=false (default)", () => {
    const { container } = render(<ChatInputBar>Editor</ChatInputBar>);
    expect(container.firstElementChild!.className).not.toContain("border-t");
  });

  it("aplica classes base de padding", () => {
    const { container } = render(<ChatInputBar>Editor</ChatInputBar>);
    const el = container.firstElementChild!;
    expect(el.className).toContain("px-3");
    expect(el.className).toContain("py-2");
  });

  it("aceita className customizado", () => {
    const { container } = render(
      <ChatInputBar className="extra">Editor</ChatInputBar>,
    );
    expect(container.firstElementChild!.className).toContain("extra");
  });

  it("renderiza todos os 3 slots juntos", () => {
    render(
      <ChatInputBar
        leading={<span data-testid="lead">L</span>}
        trailing={<span data-testid="trail">T</span>}
      >
        <span data-testid="center">Editor</span>
      </ChatInputBar>,
    );
    expect(screen.getByTestId("lead")).toBeInTheDocument();
    expect(screen.getByTestId("center")).toBeInTheDocument();
    expect(screen.getByTestId("trail")).toBeInTheDocument();
  });
});
