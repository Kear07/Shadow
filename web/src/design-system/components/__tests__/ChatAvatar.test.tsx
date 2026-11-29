/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

import { ChatAvatar } from "../ChatAvatar";

beforeEach(() => cleanup());

describe("ChatAvatar", () => {
  it("renderiza ícone User para variant 'user' sem src", () => {
    render(<ChatAvatar variant="user" />);
    expect(screen.getByTestId("icon-user")).toBeInTheDocument();
  });

  it("renderiza foto do user quando src fornecido", () => {
    render(<ChatAvatar variant="user" src="https://img.com/user.jpg" name="Lucas" />);
    expect(screen.queryByTestId("icon-user")).not.toBeInTheDocument();
    const img = screen.getByRole("img");
    expect(img).toHaveAttribute("src", "https://img.com/user.jpg");
    expect(img).toHaveAttribute("referrerPolicy", "no-referrer");
  });

  it("renderiza ícone Bot para variant 'assistant' sem src nem image", () => {
    render(<ChatAvatar variant="assistant" />);
    expect(screen.getByTestId("icon-bot")).toBeInTheDocument();
  });

  it("não renderiza Bot quando assistant tem src", () => {
    render(<ChatAvatar variant="assistant" src="https://img.com/agent.png" name="Agent" />);
    expect(screen.queryByTestId("icon-bot")).not.toBeInTheDocument();
    const img = screen.getByRole("img");
    expect(img).toHaveAttribute("src", "https://img.com/agent.png");
    expect(img).toHaveAttribute("alt", "Agent");
  });

  it("usa 'Agent' como alt quando assistant tem src mas não tem name", () => {
    render(<ChatAvatar variant="assistant" src="https://img.com/agent.png" />);
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Agent");
  });

  it("renderiza image slot customizado para assistant (prioridade sobre src)", () => {
    render(
      <ChatAvatar
        variant="assistant"
        src="https://img.com/agent.png"
        image={<span data-testid="custom-image">Custom</span>}
      />,
    );
    expect(screen.getByTestId("custom-image")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("wraps in AvatarInfoPopover when agentInfo provided (assistant)", () => {
    const { container } = render(
      <ChatAvatar
        variant="assistant"
        agentInfo={{ name: "Bot", role: "Helper" }}
      />,
    );
    // AvatarInfoPopover wraps in a div with inline-flex
    expect(container.querySelector(".inline-flex")).toBeInTheDocument();
  });

  it("does NOT wrap in AvatarInfoPopover for user variant even with agentInfo", () => {
    const { container } = render(
      <ChatAvatar
        variant="user"
        agentInfo={{ name: "Bot", role: "Helper" }}
      />,
    );
    // User should get Tooltip or bare circle, not AvatarInfoPopover
    expect(container.querySelector(".rounded-full")).toBeInTheDocument();
  });

  it("wraps circle in Tooltip container when name is provided (no agentInfo)", () => {
    const { container } = render(<ChatAvatar variant="user" name="Lucas" />);
    expect(container.querySelector(".relative.inline-flex")).toBeInTheDocument();
  });

  it("renders circle directly when name is not provided", () => {
    const { container } = render(<ChatAvatar variant="user" />);
    expect(container.querySelector(".relative.inline-flex")).not.toBeInTheDocument();
    expect(container.querySelector(".rounded-full")).toBeInTheDocument();
  });

  it("não aplica background quando tem imagem (user)", () => {
    const { container } = render(<ChatAvatar variant="user" src="/photo.jpg" />);
    const circle = container.querySelector(".rounded-full");
    expect(circle!.className).not.toContain("bg-primary");
  });

  it("não aplica background quando tem imagem (assistant)", () => {
    const { container } = render(<ChatAvatar variant="assistant" src="/agent.png" />);
    const circle = container.querySelector(".rounded-full");
    expect(circle!.className).not.toContain("bg-muted");
  });

  it("aplica bg-primary/15 para user sem imagem", () => {
    const { container } = render(<ChatAvatar variant="user" />);
    const circle = container.querySelector(".rounded-full");
    expect(circle!.className).toContain("bg-primary/15");
  });

  it("aplica bg-muted para assistant sem imagem", () => {
    const { container } = render(<ChatAvatar variant="assistant" />);
    const circle = container.querySelector(".rounded-full");
    expect(circle!.className).toContain("bg-muted");
  });

  it("não tem ring (sem borda)", () => {
    const { container } = render(<ChatAvatar variant="user" />);
    const circle = container.querySelector(".rounded-full");
    expect(circle!.className).not.toContain("ring-");
  });

  it("tamanho h-8 w-8", () => {
    const { container } = render(<ChatAvatar variant="assistant" />);
    const circle = container.querySelector(".rounded-full");
    expect(circle!.className).toContain("h-8");
    expect(circle!.className).toContain("w-8");
  });

  it("aceita className customizado", () => {
    const { container } = render(<ChatAvatar variant="user" className="extra" />);
    const circle = container.querySelector(".rounded-full");
    expect(circle!.className).toContain("extra");
  });
});
