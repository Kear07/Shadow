/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, cleanup, fireEvent, act } from "@testing-library/react";
import { AvatarInfoPopover } from "../AvatarInfoPopover";
import type { AgentInfo } from "../AvatarInfoPopover";

// Mock skillsStore — returns name from slug
vi.mock("@/store/skillsStore", () => ({
  useSkillsStore: (sel: (s: { skills: Array<{ slug: string; name: string }> }) => unknown) =>
    sel({
      skills: [
        { slug: "debugging", name: "Debug" },
        { slug: "testing", name: "Testes" },
        { slug: "refactoring", name: "Refactoring" },
        { slug: "pr-nitro", name: "PR Nitro" },
        { slug: "ui-ux", name: "UI/UX Pro Max" },
        { slug: "s6", name: "Skill 6" },
        { slug: "s7", name: "Skill 7" },
        { slug: "s8", name: "Skill 8" },
        { slug: "s9", name: "Skill 9" },
      ],
    }),
}));

beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); vi.useRealTimers(); });

/** Helper: hover trigger and advance timers to show popover */
async function hoverAndShow(trigger: HTMLElement) {
  vi.useFakeTimers();
  fireEvent.mouseEnter(trigger);
  await act(() => vi.advanceTimersByTime(350));
}

const fullAgent: AgentInfo = {
  name: "Shadow",
  role: "Especializado no App HubAi Nitro",
  avatar: "/images/agents/nitro.png",
  emoji: "🚀",
  skills: ["debugging", "testing", "refactoring", "pr-nitro", "ui-ux"],
  tone: "equilibrado",
  behavior: "Desenvolver e dar manutenção no app HubAi Nitro. Focado em performance e qualidade.",
  memoryPolicy: "full",
  createdAt: 1711929600000, // 2024-04-01
  lastInteraction: Date.now() - 120_000, // 2min ago
};

describe("AvatarInfoPopover — renderização", () => {
  it("renderiza children (trigger)", () => {
    const { getByText } = render(
      <AvatarInfoPopover agent={fullAgent}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    expect(getByText("Avatar")).toBeInTheDocument();
  });

  it("não mostra popover por padrão", () => {
    const { queryByText } = render(
      <AvatarInfoPopover agent={fullAgent}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    expect(queryByText("Shadow")).not.toBeInTheDocument();
  });

  it("aceita className customizado", () => {
    const { container } = render(
      <AvatarInfoPopover agent={fullAgent} className="my-custom">
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    expect(container.innerHTML).toContain("my-custom");
  });
});

describe("AvatarInfoPopover — hover open/close", () => {
  it("mostra popover no hover após delay", async () => {
    vi.useFakeTimers();
    const { getByText, queryByText } = render(
      <AvatarInfoPopover agent={fullAgent} delay={100}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    const trigger = getByText("Avatar").parentElement!;

    fireEvent.mouseEnter(trigger);
    expect(queryByText("Shadow")).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTime(150));
    expect(queryByText("Shadow")).toBeInTheDocument();
  });

  it("esconde popover no mouse leave", async () => {
    const { getByText, queryByText } = render(
      <AvatarInfoPopover agent={fullAgent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    const trigger = getByText("Avatar").parentElement!;

    await hoverAndShow(trigger);
    expect(queryByText("Shadow")).toBeInTheDocument();

    fireEvent.mouseLeave(trigger);
    await act(() => vi.advanceTimersByTime(200));
    expect(queryByText("Shadow")).not.toBeInTheDocument();
  });

  it("cancela show se mouse sai antes do delay", async () => {
    vi.useFakeTimers();
    const { getByText, queryByText } = render(
      <AvatarInfoPopover agent={fullAgent} delay={300}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    const trigger = getByText("Avatar").parentElement!;

    fireEvent.mouseEnter(trigger);
    await act(() => vi.advanceTimersByTime(100));
    fireEvent.mouseLeave(trigger);
    await act(() => vi.advanceTimersByTime(500));

    expect(queryByText("Shadow")).not.toBeInTheDocument();
  });
});

describe("AvatarInfoPopover — header", () => {
  it("mostra avatar img quando tem URL", async () => {
    const { getByText } = render(
      <AvatarInfoPopover agent={fullAgent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    const imgs = document.body.querySelectorAll("img[alt='Shadow']");
    expect(imgs.length).toBeGreaterThan(0);
  });

  it("mostra emoji quando sem avatar URL", async () => {
    const agent: AgentInfo = { name: "Bot", emoji: "🎯", role: "Helper" };
    const { getByText } = render(
      <AvatarInfoPopover agent={agent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("🎯");
  });

  it("mostra fallback 'AI' quando sem avatar e sem emoji", async () => {
    const agent: AgentInfo = { name: "Bot" };
    const { getByText } = render(
      <AvatarInfoPopover agent={agent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("AI");
  });

  it("mostra nome do agente", async () => {
    const { getByText, queryByText } = render(
      <AvatarInfoPopover agent={fullAgent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(queryByText("Shadow")).toBeInTheDocument();
  });

  it("mostra role do agente", async () => {
    const { getByText, queryByText } = render(
      <AvatarInfoPopover agent={fullAgent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(queryByText("Especializado no App HubAi Nitro")).toBeInTheDocument();
  });

  it("não mostra role quando undefined", async () => {
    const agent: AgentInfo = { name: "Bot" };
    const { getByText } = render(
      <AvatarInfoPopover agent={agent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("Bot");
    expect(document.body.textContent).not.toContain("undefined");
  });

  it("mostra tempo relativo de última interação", async () => {
    const { getByText } = render(
      <AvatarInfoPopover agent={fullAgent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("2min");
  });
});

describe("AvatarInfoPopover — behavior summary", () => {
  it("mostra resumo do behavior truncado entre aspas", async () => {
    const { getByText } = render(
      <AvatarInfoPopover agent={fullAgent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("Desenvolver e dar manutenção");
  });

  it("não mostra behavior quando undefined", async () => {
    const agent: AgentInfo = { name: "Bot" };
    const { getByText } = render(
      <AvatarInfoPopover agent={agent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    // No italic quote block
    const italics = document.body.querySelectorAll("p.italic, [class*='italic']");
    expect(italics.length).toBe(0);
  });

  it("trunca behavior longo com reticências", async () => {
    const agent: AgentInfo = {
      name: "Bot",
      behavior: "A".repeat(200),
    };
    const { getByText } = render(
      <AvatarInfoPopover agent={agent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("…");
  });
});

describe("AvatarInfoPopover — metadata", () => {
  it("mostra tom do agente", async () => {
    const { getByText } = render(
      <AvatarInfoPopover agent={fullAgent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("Tom");
    expect(document.body.textContent).toContain("Equilibrado");
  });

  it("mostra política de memória", async () => {
    const { getByText } = render(
      <AvatarInfoPopover agent={fullAgent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("Memória");
    expect(document.body.textContent).toContain("Completa");
  });

  it("mostra 'Recente' com cor warning para memoryPolicy=recent", async () => {
    const agent: AgentInfo = { ...fullAgent, memoryPolicy: "recent" };
    const { getByText } = render(
      <AvatarInfoPopover agent={agent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("Recente");
  });

  it("mostra 'Desativada' para memoryPolicy=none", async () => {
    const agent: AgentInfo = { ...fullAgent, memoryPolicy: "none" };
    const { getByText } = render(
      <AvatarInfoPopover agent={agent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("Desativada");
  });

  it("mostra data de criação formatada", async () => {
    const { getByText } = render(
      <AvatarInfoPopover agent={fullAgent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("Criado em");
    // Date formatting varies by locale/env — just check it rendered something
    expect(document.body.textContent).toContain("2024");
  });

  it("não mostra metadata section quando sem tone/memory/createdAt", async () => {
    const agent: AgentInfo = { name: "Bot" };
    const { getByText } = render(
      <AvatarInfoPopover agent={agent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).not.toContain("Tom");
    expect(document.body.textContent).not.toContain("Memória");
    expect(document.body.textContent).not.toContain("Criado em");
  });
});

describe("AvatarInfoPopover — skills", () => {
  it("mostra skills resolvidas por nome (não slug)", async () => {
    const { getByText } = render(
      <AvatarInfoPopover agent={fullAgent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("Debug");
    expect(document.body.textContent).toContain("Testes");
    expect(document.body.textContent).toContain("PR Nitro");
    expect(document.body.textContent).toContain("UI/UX Pro Max");
  });

  it("mostra contagem de skills no header da seção", async () => {
    const { getByText } = render(
      <AvatarInfoPopover agent={fullAgent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("Skills (5)");
  });

  it("mostra no máximo 8 skills + badge com contagem restante", async () => {
    const agent: AgentInfo = {
      ...fullAgent,
      skills: ["debugging", "testing", "refactoring", "pr-nitro", "ui-ux", "s6", "s7", "s8", "s9"],
    };
    const { getByText } = render(
      <AvatarInfoPopover agent={agent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("Skills (9)");
    expect(document.body.textContent).toContain("+1");
  });

  it("não mostra skills section quando array vazio", async () => {
    const agent: AgentInfo = { name: "Bot", skills: [] };
    const { getByText } = render(
      <AvatarInfoPopover agent={agent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).not.toContain("Skills");
  });

  it("não mostra skills section quando undefined", async () => {
    const agent: AgentInfo = { name: "Bot" };
    const { getByText } = render(
      <AvatarInfoPopover agent={agent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).not.toContain("Skills");
  });

  it("usa slug como fallback quando skill não encontrada no store", async () => {
    const agent: AgentInfo = { name: "Bot", skills: ["slug-desconhecido"] };
    const { getByText } = render(
      <AvatarInfoPopover agent={agent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("slug-desconhecido");
  });
});

describe("AvatarInfoPopover — formatRelative", () => {
  it("mostra 'agora' para interação < 1min", async () => {
    const agent: AgentInfo = { name: "Bot", lastInteraction: Date.now() - 30_000 };
    const { getByText } = render(
      <AvatarInfoPopover agent={agent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("agora");
  });

  it("mostra horas para interação entre 1h e 24h", async () => {
    const agent: AgentInfo = { name: "Bot", lastInteraction: Date.now() - 3_600_000 * 3 };
    const { getByText } = render(
      <AvatarInfoPopover agent={agent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("3h");
  });

  it("mostra dias para interação entre 1d e 30d", async () => {
    const agent: AgentInfo = { name: "Bot", lastInteraction: Date.now() - 86_400_000 * 5 };
    const { getByText } = render(
      <AvatarInfoPopover agent={agent} delay={0}>
        <button>Avatar</button>
      </AvatarInfoPopover>,
    );
    await hoverAndShow(getByText("Avatar").parentElement!);

    expect(document.body.textContent).toContain("5d");
  });
});
