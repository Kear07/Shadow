/**
 * Testes de renderização do SelectorBar.
 *
 * Cenários cobertos:
 * - Renderiza seletores completos
 * - McpSelector aparece quando isConnectorsEnabled=false
 * - McpSelector NÃO aparece quando isConnectorsEnabled=true
 * - Sempre renderiza SkillSelector e DirectorySelector
 * - Sempre renderiza ThinkingSelector e ModelSelector
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));

// Mock todos os child selectors
vi.mock("../ModelSelector", () => ({
  ModelSelector: () => <div data-testid="model-selector">ModelSelector</div>,
}));

vi.mock("../ThinkingSelector", () => ({
  ThinkingSelector: () => <div data-testid="thinking-selector">ThinkingSelector</div>,
}));

vi.mock("../McpSelector", () => ({
  McpSelector: () => <div data-testid="mcp-selector">McpSelector</div>,
}));

vi.mock("../SkillSelector", () => ({
  SkillSelector: () => <div data-testid="skill-selector">SkillSelector</div>,
}));

vi.mock("../DirectorySelector", () => ({
  DirectorySelector: () => <div data-testid="directory-selector">DirectorySelector</div>,
}));

import { SelectorBar } from "../SelectorBar";

const defaults = { isConnectorsEnabled: false, isModelTiersEnabled: false, hasTierConfig: false };

afterEach(() => {
  cleanup();
});

describe("SelectorBar", () => {
  it("renderiza seletores completos", () => {
    render(<SelectorBar {...defaults} />);
    expect(screen.getByTestId("model-selector")).toBeTruthy();
    expect(screen.getByTestId("thinking-selector")).toBeTruthy();
    expect(screen.getByTestId("skill-selector")).toBeTruthy();
    expect(screen.getByTestId("directory-selector")).toBeTruthy();
    expect(screen.getByTestId("mcp-selector")).toBeTruthy();
  });

  it("McpSelector NÃO aparece quando isConnectorsEnabled=true", () => {
    render(<SelectorBar {...defaults} isConnectorsEnabled={true} />);
    expect(screen.queryByTestId("mcp-selector")).toBeNull();
    expect(screen.getByTestId("skill-selector")).toBeTruthy();
    expect(screen.getByTestId("model-selector")).toBeTruthy();
  });

  it("McpSelector aparece quando isConnectorsEnabled=false", () => {
    render(<SelectorBar {...defaults} />);
    expect(screen.getByTestId("mcp-selector")).toBeTruthy();
  });

  it("SkillSelector e DirectorySelector sempre presentes", () => {
    render(<SelectorBar {...defaults} isConnectorsEnabled={true} />);
    expect(screen.getByTestId("skill-selector")).toBeTruthy();
    expect(screen.getByTestId("directory-selector")).toBeTruthy();
  });

  it("ThinkingSelector e ModelSelector sempre presentes", () => {
    render(<SelectorBar {...defaults} isConnectorsEnabled={true} />);
    expect(screen.getByTestId("thinking-selector")).toBeTruthy();
    expect(screen.getByTestId("model-selector")).toBeTruthy();
  });
});
