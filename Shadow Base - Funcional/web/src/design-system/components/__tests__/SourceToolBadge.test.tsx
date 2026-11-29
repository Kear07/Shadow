/** @vitest-environment happy-dom */
import { describe, it, expect, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, cleanup } from "@testing-library/react";
import {
  SourceToolBadge,
  SourceToolDot,
  getSourceToolConfig,
} from "../SourceToolBadge";

describe("getSourceToolConfig", () => {
  beforeEach(() => cleanup());

  it("retorna null para tool undefined", () => {
    expect(getSourceToolConfig()).toBeNull();
  });

  it("retorna null para string vazia", () => {
    expect(getSourceToolConfig("")).toBeNull();
  });

  it("retorna config de ghost", () => {
    const config = getSourceToolConfig("ghost");
    expect(config).not.toBeNull();
    expect(config!.label).toBe("Shadow");
    expect(config!.abbr).toBe("shd");
  });

  it("retorna config de claude", () => {
    const config = getSourceToolConfig("claude");
    expect(config!.label).toBe("Claude");
    expect(config!.abbr).toBe("cld");
  });

  it("retorna config de cursor", () => {
    const config = getSourceToolConfig("cursor");
    expect(config!.label).toBe("Cursor");
  });

  it("retorna config de agents", () => {
    const config = getSourceToolConfig("agents");
    expect(config!.label).toBe("Agents");
  });

  it("retorna config de openai", () => {
    const config = getSourceToolConfig("openai");
    expect(config!.label).toBe("OpenAI");
  });

  it("retorna config de copilot", () => {
    const config = getSourceToolConfig("copilot");
    expect(config!.label).toBe("Copilot");
  });

  it("retorna config de windsurf", () => {
    const config = getSourceToolConfig("windsurf");
    expect(config!.label).toBe("Windsurf");
  });

  it("retorna config other para valor desconhecido", () => {
    const config = getSourceToolConfig("desconhecido");
    expect(config!.label).toBe("");
    expect(config!.abbr).toBe("");
  });
});

describe("SourceToolBadge", () => {
  beforeEach(() => cleanup());

  it("retorna null quando tool é undefined", () => {
    const { container } = render(<SourceToolBadge />);
    expect(container.innerHTML).toBe("");
  });

  it("renderiza label do tool", () => {
    render(<SourceToolBadge tool="ghost" />);
    expect(screen.getByText("Shadow")).toBeInTheDocument();
  });

  it("aplica classes de cor do tool", () => {
    render(<SourceToolBadge tool="ghost" />);
    const badge = screen.getByText("Shadow");
    expect(badge.className).toContain("bg-blue-500/10");
    expect(badge.className).toContain("text-blue-400");
  });

  it("aplica className adicional", () => {
    render(<SourceToolBadge tool="ghost" className="ml-2" />);
    const badge = screen.getByText("Shadow");
    expect(badge.className).toContain("ml-2");
  });

  it("renderiza como span", () => {
    render(<SourceToolBadge tool="claude" />);
    expect(screen.getByText("Claude").tagName).toBe("SPAN");
  });

  it("renderiza label vazio para tool desconhecido", () => {
    const { container } = render(<SourceToolBadge tool="xyz" />);
    // 'other' has empty label; component renders span without text
    expect(container.querySelector('span')).not.toBeNull();
  });

  it("aplica classes base de tipografia e padding", () => {
    render(<SourceToolBadge tool="ghost" />);
    const badge = screen.getByText("Shadow");
    expect(badge.className).toContain("text-xs");
    expect(badge.className).toContain("font-medium");
    expect(badge.className).toContain("rounded");
  });
});

describe("SourceToolDot", () => {
  beforeEach(() => cleanup());

  it("retorna null quando tool é undefined", () => {
    const { container } = render(<SourceToolDot />);
    expect(container.innerHTML).toBe("");
  });

  it("renderiza dot colorido", () => {
    const { container } = render(<SourceToolDot tool="ghost" />);
    const dot = container.querySelector("span span")!;
    expect(dot.className).toContain("rounded-full");
    expect(dot.className).toContain("bg-blue-400");
  });

  it("aplica title com o label do tool", () => {
    const { container } = render(<SourceToolDot tool="claude" />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper).toHaveAttribute("title", "Claude");
  });

  it("não mostra abreviação por padrão", () => {
    render(<SourceToolDot tool="ghost" />);
    expect(screen.queryByText("shd")).toBeNull();
  });

  it("mostra abreviação quando showAbbr=true", () => {
    render(<SourceToolDot tool="ghost" showAbbr />);
    expect(screen.getByText("shd")).toBeInTheDocument();
  });

  it("abreviação tem classes de cor do tool", () => {
    render(<SourceToolDot tool="ghost" showAbbr />);
    const abbr = screen.getByText("shd");
    expect(abbr.className).toContain("text-blue-400");
  });

  it("aplica className adicional", () => {
    const { container } = render(<SourceToolDot tool="ghost" className="mx-1" />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("mx-1");
  });

  it("dot tem dimensões h-1.5 w-1.5", () => {
    const { container } = render(<SourceToolDot tool="ghost" />);
    const dot = container.querySelector("span span")!;
    expect(dot.className).toContain("h-1.5");
    expect(dot.className).toContain("w-1.5");
  });
});
