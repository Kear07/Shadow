/**
 * Spacing tests — verifies that the expanded ToolStepRow content
 * and the ChildSessionView message list have the correct spacing.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

// ── ToolStepRow spacing ─────────────────────────────────────────────

import { ToolStepRow } from "@/design-system/components/ToolStepRow";

describe("ToolStepRow — espaçamento do conteúdo expandido", () => {
  afterEach(cleanup);

  it("deve ter pr-2 no conteúdo expandido pra não colar na borda direita", () => {
    const { container } = render(
      <ToolStepRow statusIcon={<span>ok</span>} label="Step" expanded>
        <div>Content</div>
      </ToolStepRow>,
    );
    const contentWrapper = container.querySelector(".pl-6.pr-2");
    expect(contentWrapper).toBeInTheDocument();
  });

  it("deve ter pl-6 e pr-2 simultaneamente", () => {
    const { container } = render(
      <ToolStepRow statusIcon={<span>ok</span>} label="Step" expanded>
        <div>Content</div>
      </ToolStepRow>,
    );
    const contentWrapper = container.querySelector(".collapsible-inner > div");
    expect(contentWrapper).toBeInTheDocument();
    expect(contentWrapper?.className).toContain("pl-6");
    expect(contentWrapper?.className).toContain("pr-2");
  });

  it("deve ter pb-2.5 e pt-0.5 no conteúdo expandido", () => {
    const { container } = render(
      <ToolStepRow statusIcon={<span>ok</span>} label="Step" expanded>
        <div>Content</div>
      </ToolStepRow>,
    );
    const contentWrapper = container.querySelector(".collapsible-inner > div");
    expect(contentWrapper?.className).toContain("pb-2.5");
    expect(contentWrapper?.className).toContain("pt-0.5");
  });
});

// ── ChildSessionView spacing ────────────────────────────────────────

vi.mock("../MessageBubble", () => ({
  MessageBubble: (props: Record<string, unknown>) => (
    <div data-testid={`msg-${props.messageId}`} />
  ),
  AvatarLightbox: ({ alt }: { alt: string }) => <img alt={alt} />,
}));

import type { ChatMessage } from "@shadow/shared";
import { ChildSessionView } from "../chat-panel/ChildSessionView";

function makeMsg(id: string, role: ChatMessage["role"] = "assistant"): ChatMessage {
  return { id, role, content: `content-${id}`, timestamp: "2025-01-01T00:00:00Z" };
}

describe("ChildSessionView — espaçamento entre mensagens", () => {
  afterEach(cleanup);

  it("deve ter space-y-4 no container que envolve as mensagens", () => {
    const msgs = [makeMsg("m1"), makeMsg("m2", "user")];
    const { container } = render(
      <ChildSessionView
        viewingChildSessionId="child-1"
        childViewMessages={msgs}
        childViewLoading={false}
        onDeleteMessage={vi.fn()}
      />,
    );
    const chatArea = container.querySelector(".animate-chat-area-enter");
    expect(chatArea).toBeInTheDocument();
    expect(chatArea?.className).toContain("space-y-4");
  });

  it("NÃO deve ter space-y no wrapper externo (seria ineficaz com filho único)", () => {
    const msgs = [makeMsg("m1")];
    const { container } = render(
      <ChildSessionView
        viewingChildSessionId="child-1"
        childViewMessages={msgs}
        childViewLoading={false}
        onDeleteMessage={vi.fn()}
      />,
    );
    const outerWrapper = container.firstElementChild;
    expect(outerWrapper?.className).not.toMatch(/space-y/);
  });
});
