
// @vitest-environment happy-dom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, cleanup } from "@testing-library/react";
import { MentionChipView } from "../MentionChipView";
import type { Node } from "@tiptap/pm/model";

// ─── Mocks ──────────────────────────────────────────────────────────

vi.mock("@tiptap/react", () => ({
  NodeViewWrapper: ({ children, ...props }: any) => (
    <span data-testid="node-view-wrapper" {...props}>
      {children}
    </span>
  ),
}));

const mockAgents: any[] = [];
const mockSkills: any[] = [];

vi.mock("@/store/agentStore", () => ({
  useAgentStore: vi.fn((selector: any) => selector({ agents: mockAgents })),
}));

vi.mock("@/store/skillsStore", () => ({
  useSkillsStore: vi.fn((selector: any) => selector({ skills: mockSkills })),
}));

vi.mock("@/lib/agentAvatars", () => ({
  getAgentAvatarFromAgent: vi.fn((agent: any) => agent.avatar || null),
}));

// ─── Helpers ────────────────────────────────────────────────────────

const mockNode = (kind: string, label: string, id: string) =>
  ({ attrs: { kind, label, id } }) as unknown as Node;

const renderChip = (kind: string, label: string, id: string = label) =>
  render(<MentionChipView {...{ node: mockNode(kind, label, id) } as any} />);

/** Clean portaled tooltip elements from document.body between tests */
function cleanupPortals() {
  document.body.querySelectorAll(".fixed.z-\\[9999\\]").forEach((el) => el.remove());
}

const stubRect = (el: Element) => {
  (el as HTMLElement).getBoundingClientRect = () => ({
    top: 100, left: 200, width: 80, height: 24,
    bottom: 124, right: 280, x: 200, y: 100,
    toJSON: () => {},
  } as DOMRect);
};

function triggerTooltip(container: HTMLElement) {
  const chip = container.querySelector(".inline-flex")!;
  stubRect(chip);
  act(() => {
    chip.dispatchEvent(new Event("mouseenter"));
    vi.advanceTimersByTime(300);
  });
}

// ─── Setup / Teardown ───────────────────────────────────────────────

beforeEach(() => {
  vi.useFakeTimers();
  mockAgents.length = 0;
  mockSkills.length = 0;
});

afterEach(() => {
  cleanup();
  cleanupPortals();
  vi.useRealTimers();
});

// ─── Chip Rendering ─────────────────────────────────────────────────

describe("MentionChipView", () => {
  describe("chip rendering", () => {
    it("renders the label text", () => {
      renderChip("agent", "Shadow");
      expect(screen.getByText("Shadow")).toBeTruthy();
    });

    it("renders inside a NodeViewWrapper", () => {
      renderChip("agent", "Test Agent");
      expect(screen.getByTestId("node-view-wrapper")).toBeTruthy();
    });

    it("falls back to id when label is empty", () => {
      render(
        <MentionChipView {...{ node: { attrs: { kind: "agent", label: "", id: "fallback-id" } } as unknown as Node } as any} />,
      );
      expect(screen.getByText("fallback-id")).toBeTruthy();
    });

    it("defaults to agent kind when kind attr is missing", () => {
      render(
        <MentionChipView {...{ node: { attrs: { kind: "", label: "NoKind", id: "x" } } as unknown as Node } as any} />,
      );
      // agent prefix is "@"
      const prefixes = screen.getAllByText("@");
      expect(prefixes.length).toBeGreaterThanOrEqual(1);
    });
  });

  // ─── Prefix Characters ─────────────────────────────────────────────

  describe("prefix characters", () => {
    const cases: [string, string][] = [
      ["agent", "@"],
      ["tool", "@"],
      ["skill", "/"],
      ["mcp", "/"],
      ["file", "/"],
      ["folder", "/"],
    ];

    it.each(cases)("renders '%s' prefix as '%s'", (kind, expectedPrefix) => {
      const { container } = renderChip(kind, `test-${kind}`);
      const prefixSpan = container.querySelector(".opacity-50");
      expect(prefixSpan?.textContent).toBe(expectedPrefix);
    });
  });

  // ─── Kind-specific Styling ──────────────────────────────────────────

  describe("kind-specific styling", () => {
    it("applies agent colors (bg-primary/12 text-primary)", () => {
      const { container } = renderChip("agent", "Agent");
      const chip = container.querySelector(".bg-primary\\/12");
      expect(chip).toBeTruthy();
    });

    it("applies skill colors (bg-purple/12 text-purple)", () => {
      const { container } = renderChip("skill", "MySkill");
      const chip = container.querySelector(".bg-purple\\/12");
      expect(chip).toBeTruthy();
    });

    it("applies file colors (bg-warning/10 text-warning)", () => {
      const { container } = renderChip("file", "readme.md");
      const chip = container.querySelector(".bg-warning\\/10");
      expect(chip).toBeTruthy();
    });

    it("falls back to agent colors for unknown kind", () => {
      const { container } = renderChip("unknown-kind", "Test");
      const chip = container.querySelector(".bg-primary\\/12");
      expect(chip).toBeTruthy();
    });
  });

  // ─── Tooltip via DOM Events ─────────────────────────────────────────

  describe("tooltip (mouseenter/mouseleave)", () => {
    it("does NOT show tooltip initially", () => {
      renderChip("tool", "my-tool", "my-tool");
      // KIND_LABEL for tool is "Tool" — should not appear without hover
      const tooltips = document.body.querySelectorAll(".fixed");
      expect(tooltips.length).toBe(0);
    });

    it("shows tooltip after mouseenter + 300ms delay", () => {
      const { container } = renderChip("tool", "my-tool", "my-tool");
      const chip = container.querySelector(".inline-flex")!;
      stubRect(chip);

      act(() => {
        chip.dispatchEvent(new Event("mouseenter"));
      });

      // Before timer fires — no tooltip
      expect(document.body.querySelectorAll(".fixed").length).toBe(0);

      act(() => {
        vi.advanceTimersByTime(300);
      });

      // After 300ms — tooltip portaled to body
      const tooltip = document.body.querySelector(".fixed");
      expect(tooltip).toBeTruthy();
      expect(tooltip!.textContent).toContain("my-tool");
      expect(tooltip!.textContent).toContain("Tool");
    });

    it("hides tooltip on mouseleave", () => {
      const { container } = renderChip("tool", "some-tool", "some-tool");
      const chip = container.querySelector(".inline-flex")!;
      stubRect(chip);

      act(() => {
        chip.dispatchEvent(new Event("mouseenter"));
        vi.advanceTimersByTime(300);
      });

      expect(document.body.querySelector(".fixed")).toBeTruthy();

      act(() => {
        chip.dispatchEvent(new Event("mouseleave"));
      });

      expect(document.body.querySelector(".fixed")).toBeNull();
    });

    it("cancels tooltip if mouseleave fires before 300ms delay", () => {
      const { container } = renderChip("file", "index.ts", "index.ts");
      const chip = container.querySelector(".inline-flex")!;
      stubRect(chip);

      act(() => {
        chip.dispatchEvent(new Event("mouseenter"));
        vi.advanceTimersByTime(100);
        chip.dispatchEvent(new Event("mouseleave"));
        vi.advanceTimersByTime(300);
      });

      expect(document.body.querySelector(".fixed")).toBeNull();
    });
  });

  // ─── Agent Tooltip Content ──────────────────────────────────────────

  describe("agent tooltip content", () => {
    it("shows agent name and role", () => {
      mockAgents.push({
        id: "agent-1",
        name: "Shadow",
        role: "Especializado no App",
        emoji: "",
        avatar: "",
        skillSlugs: [],
        tone: "",
        createdAt: 0,
      });

      const { container } = renderChip("agent", "Shadow", "agent:agent-1");
      triggerTooltip(container);

      const tooltip = document.body.querySelector(".fixed")!;
      expect(tooltip.textContent).toContain("Shadow");
      expect(tooltip.textContent).toContain("Especializado no App");
    });

    it("shows avatar image when agent has avatar", () => {
      mockAgents.push({
        id: "a2",
        name: "Avatar Agent",
        role: "Tester",
        avatar: "/images/agents/test.png",
        emoji: "",
        skillSlugs: [],
        tone: "",
        createdAt: 0,
      });

      const { container } = renderChip("agent", "Avatar Agent", "agent:a2");
      triggerTooltip(container);

      const img = document.body.querySelector(".fixed img");
      expect(img).toBeTruthy();
      expect(img?.getAttribute("src")).toBe("/images/agents/test.png");
    });

    it("shows emoji when agent has emoji but no avatar", () => {
      mockAgents.push({
        id: "a3",
        name: "Emoji Agent",
        role: "",
        avatar: "",
        emoji: "🤖",
        skillSlugs: [],
        tone: "",
        createdAt: 0,
      });

      const { container } = renderChip("agent", "Emoji Agent", "agent:a3");
      triggerTooltip(container);

      const tooltip = document.body.querySelector(".fixed")!;
      expect(tooltip.textContent).toContain("🤖");
    });

    it("shows skill names from agent skillSlugs", () => {
      mockAgents.push({
        id: "a4",
        name: "Skilled Agent",
        role: "",
        emoji: "",
        avatar: "",
        skillSlugs: ["debugging", "refactoring"],
        tone: "",
        createdAt: 0,
      });
      mockSkills.push(
        { slug: "debugging", name: "Debugging", description: "", enabled: true },
        { slug: "refactoring", name: "Refactoring", description: "", enabled: true },
      );

      const { container } = renderChip("agent", "Skilled Agent", "agent:a4");
      triggerTooltip(container);

      const tooltip = document.body.querySelector(".fixed")!;
      expect(tooltip.textContent).toContain("Debugging");
      expect(tooltip.textContent).toContain("Refactoring");
    });

    it("shows +N when agent has more than 4 skills", () => {
      mockAgents.push({
        id: "a5",
        name: "Many Skills",
        role: "",
        emoji: "",
        avatar: "",
        skillSlugs: ["s1", "s2", "s3", "s4", "s5", "s6"],
        tone: "",
        createdAt: 0,
      });
      for (let i = 1; i <= 6; i++) {
        mockSkills.push({
          slug: `s${i}`,
          name: `Skill ${i}`,
          description: "",
          enabled: true,
        });
      }

      const { container } = renderChip("agent", "Many Skills", "agent:a5");
      triggerTooltip(container);

      const tooltip = document.body.querySelector(".fixed")!;
      expect(tooltip.textContent).toContain("+2");
      expect(tooltip.textContent).toContain("Skill 1");
      expect(tooltip.textContent).toContain("Skill 4");
      expect(tooltip.textContent).not.toContain("Skill 5");
    });

    it("shows tone in footer", () => {
      mockAgents.push({
        id: "a6",
        name: "Tonal Agent",
        role: "",
        emoji: "",
        avatar: "",
        skillSlugs: [],
        tone: "sarcastic",
        createdAt: 0,
      });

      const { container } = renderChip("agent", "Tonal Agent", "agent:a6");
      triggerTooltip(container);

      const tooltip = document.body.querySelector(".fixed")!;
      expect(tooltip.textContent).toContain("Agent");
      expect(tooltip.textContent).toContain("· sarcastic");
    });

    it("shows fallback info when agent is not found in store", () => {
      // mockAgents is empty — agent not found
      const { container } = renderChip("agent", "Unknown", "agent:ghost");
      triggerTooltip(container);

      // Fallback: useAgentInfo returns { name: id } where id = "agent:ghost"
      const tooltip = document.body.querySelector(".fixed")!;
      expect(tooltip.textContent).toContain("agent:ghost");
      expect(tooltip.textContent).toContain("Agent");
    });

    it("does not render skills section when agent has no skills", () => {
      mockAgents.push({
        id: "no-skills",
        name: "No Skills Agent",
        role: "Solo",
        emoji: "",
        avatar: "",
        skillSlugs: [],
        tone: "",
        createdAt: 0,
      });

      const { container } = renderChip("agent", "No Skills Agent", "agent:no-skills");
      triggerTooltip(container);

      const tooltip = document.body.querySelector(".fixed")!;
      // "Skills" label should NOT appear when skillNames is empty
      const sparkles = tooltip.querySelectorAll("[data-testid='icon-sparkles']");
      expect(sparkles.length).toBe(0);
    });
  });

  // ─── Skill Tooltip Content ──────────────────────────────────────────

  describe("skill tooltip content", () => {
    it("shows skill name, description, and slug", () => {
      mockSkills.push({
        slug: "web-perf",
        name: "Web Performance",
        description: "Optimize website performance",
        enabled: true,
      });

      const { container } = renderChip("skill", "Web Performance", "skill:web-perf");
      triggerTooltip(container);

      const tooltip = document.body.querySelector(".fixed")!;
      expect(tooltip.textContent).toContain("Web Performance");
      expect(tooltip.textContent).toContain("Optimize website performance");
      expect(tooltip.textContent).toContain("web-perf");
      expect(tooltip.textContent).toContain("Skill");
    });

    it("shows sparkles icon in skill tooltip", () => {
      mockSkills.push({
        slug: "icon-test",
        name: "Icon Test",
        description: "Has icon",
        enabled: true,
      });

      const { container } = renderChip("skill", "Icon Test", "skill:icon-test");
      triggerTooltip(container);

      const tooltip = document.body.querySelector(".fixed")!;
      expect(tooltip.querySelector("[data-testid='icon-sparkles']")).toBeTruthy();
    });

    it("shows fallback when skill is not found in store", () => {
      // mockSkills is empty
      const { container } = renderChip("skill", "missing-skill", "skill:missing-skill");
      triggerTooltip(container);

      // Fallback: name = slug = "missing-skill"
      const tooltip = document.body.querySelector(".fixed")!;
      expect(tooltip.textContent).toContain("missing-skill");
      expect(tooltip.textContent).toContain("Skill");
    });

    it("omits description paragraph when skill has no description", () => {
      mockSkills.push({
        slug: "no-desc",
        name: "No Description",
        description: "",
        enabled: true,
      });

      const { container } = renderChip("skill", "No Description", "skill:no-desc");
      triggerTooltip(container);

      const tooltip = document.body.querySelector(".fixed")!;
      const paragraphs = tooltip.querySelectorAll("p");
      expect(paragraphs.length).toBe(0);
    });
  });

  // ─── Generic Tooltip (mcp/tool/file/folder) ─────────────────────────

  describe("generic tooltip (non-agent, non-skill)", () => {
    it("shows label and kind label for mcp kind", () => {
      const { container } = renderChip("mcp", "filesystem", "filesystem");
      triggerTooltip(container);

      const tooltip = document.body.querySelector(".fixed")!;
      expect(tooltip.textContent).toContain("filesystem");
      expect(tooltip.textContent).toContain("MCP Server");
    });

    it("shows label and kind label for folder kind", () => {
      const { container } = renderChip("folder", "src/components", "src/components");
      triggerTooltip(container);

      const tooltip = document.body.querySelector(".fixed")!;
      expect(tooltip.textContent).toContain("src/components");
      expect(tooltip.textContent).toContain("Pasta");
    });

    it("shows label and kind label for file kind", () => {
      const { container } = renderChip("file", "package.json", "package.json");
      triggerTooltip(container);

      const tooltip = document.body.querySelector(".fixed")!;
      expect(tooltip.textContent).toContain("package.json");
      expect(tooltip.textContent).toContain("Arquivo");
    });

    it("shows label and kind label for tool kind", () => {
      const { container } = renderChip("tool", "bash", "bash");
      triggerTooltip(container);

      const tooltip = document.body.querySelector(".fixed")!;
      expect(tooltip.textContent).toContain("bash");
      expect(tooltip.textContent).toContain("Tool");
    });
  });

  // ─── Cleanup ────────────────────────────────────────────────────────

  describe("cleanup", () => {
    it("removes DOM event listeners on unmount", () => {
      const { container, unmount } = renderChip("agent", "Agent", "a1");
      const chip = container.querySelector(".inline-flex")!;
      const removeSpy = vi.spyOn(chip, "removeEventListener");

      unmount();

      const removedEvents = removeSpy.mock.calls.map((c) => c[0]);
      expect(removedEvents).toContain("mouseenter");
      expect(removedEvents).toContain("mouseleave");
    });

    it("clears pending timer on unmount (no tooltip leaks)", () => {
      const { container, unmount } = renderChip("tool", "timer-test", "timer-test");
      const chip = container.querySelector(".inline-flex")!;
      stubRect(chip);

      act(() => {
        chip.dispatchEvent(new Event("mouseenter"));
        // Timer is pending (300ms not elapsed)
      });

      // Unmount should clear the timer
      unmount();
      cleanupPortals();

      act(() => {
        vi.advanceTimersByTime(500);
      });

      // No tooltip element should appear after unmount
      expect(document.body.querySelector(".fixed")).toBeNull();
    });
  });
});
