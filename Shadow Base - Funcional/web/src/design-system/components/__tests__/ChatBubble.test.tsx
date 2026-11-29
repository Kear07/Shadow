/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { ChatBubble } from "../ChatBubble";

beforeEach(() => cleanup());

describe("ChatBubble", () => {
  it("renderiza conteúdo children", () => {
    render(<ChatBubble variant="assistant">Olá mundo</ChatBubble>);
    expect(screen.getByText("Olá mundo")).toBeInTheDocument();
  });

  it("aplica classe 'bubble' para variant assistant", () => {
    const { container } = render(<ChatBubble variant="assistant">Msg</ChatBubble>);
    expect(container.firstElementChild!.className).toContain("bubble");
  });

  it("aplica classe 'bubble-user' para variant user", () => {
    const { container } = render(<ChatBubble variant="user">Msg</ChatBubble>);
    expect(container.firstElementChild!.className).toContain("bubble-user");
  });

  // ── isLastInGroup (rounded corners) ──

  it("aplica rounded-bl-sm para assistant quando isLastInGroup=true (padrão)", () => {
    const { container } = render(<ChatBubble variant="assistant">Msg</ChatBubble>);
    expect(container.firstElementChild!.className).toContain("rounded-bl-sm");
  });

  it("aplica rounded-br-sm para user quando isLastInGroup=true (padrão)", () => {
    const { container } = render(<ChatBubble variant="user">Msg</ChatBubble>);
    expect(container.firstElementChild!.className).toContain("rounded-br-sm");
  });

  it("NÃO aplica rounded-bl-sm para assistant quando isLastInGroup=false", () => {
    const { container } = render(<ChatBubble variant="assistant" isLastInGroup={false}>Msg</ChatBubble>);
    expect(container.firstElementChild!.className).not.toContain("rounded-bl-sm");
    expect(container.firstElementChild!.className).toContain("rounded-xl");
  });

  it("NÃO aplica rounded-br-sm para user quando isLastInGroup=false", () => {
    const { container } = render(<ChatBubble variant="user" isLastInGroup={false}>Msg</ChatBubble>);
    expect(container.firstElementChild!.className).not.toContain("rounded-br-sm");
    expect(container.firstElementChild!.className).toContain("rounded-xl");
  });

  // ── base classes ──

  it("aplica classes base compartilhadas", () => {
    const { container } = render(<ChatBubble variant="assistant">Msg</ChatBubble>);
    const el = container.firstElementChild!;
    expect(el.className).toContain("px-3");
    expect(el.className).toContain("py-2");
    expect(el.className).toContain("text-sm");
    expect(el.className).toContain("rounded-xl");
    expect(el.className).toContain("select-text");
    expect(el.className).toContain("relative");
  });

  // ── events ──

  it("chama onDoubleClick quando duplo-clicado", () => {
    const handler = vi.fn();
    render(
      <ChatBubble variant="user" onDoubleClick={handler}>
        Msg
      </ChatBubble>,
    );
    fireEvent.doubleClick(screen.getByText("Msg"));
    expect(handler).toHaveBeenCalledOnce();
  });

  it("chama onTouchEnd no touch", () => {
    const handler = vi.fn();
    render(
      <ChatBubble variant="user" onTouchEnd={handler}>
        Msg
      </ChatBubble>,
    );
    fireEvent.touchEnd(screen.getByText("Msg"));
    expect(handler).toHaveBeenCalledOnce();
  });

  it("aceita className customizado", () => {
    const { container } = render(
      <ChatBubble variant="assistant" className="extra">
        Msg
      </ChatBubble>,
    );
    expect(container.firstElementChild!.className).toContain("extra");
  });

  it("renderiza children complexos (ReactNode)", () => {
    render(
      <ChatBubble variant="assistant">
        <span data-testid="inner">Texto rico</span>
      </ChatBubble>,
    );
    expect(screen.getByTestId("inner")).toBeInTheDocument();
  });
});
