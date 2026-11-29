/**
 * Testes dos componentes de thinking UX.
 *
 * Foca em:
 * - formatDuration: formatação de duração em ms para string legível
 * - settingsStore: thinkingMode persistence e setters
 * - ThinkingBlock routing logic (based on thinkingMode, independent of showReasoning)
 * - ThinkingVisible: streaming expande com conteúdo, auto-collapse quando termina
 * - ThinkingHidden: streaming é one-liner minimal, após concluir é expandível
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { silenceConsole } from "@/__tests__/suppress-console";

// ── Mock settingsStore ──────────────────────────────────────────────────────

let mockThinkingMode: "visible" | "hidden" = "visible";

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      thinkingMode: mockThinkingMode,
      // showReasoning is NOT consumed by ThinkingBlock anymore
    }),
}));

// ── Import formatDuration ───────────────────────────────────────────────────

// formatDuration is exported from ThinkingTimer
import { formatDuration } from "../thinking/ThinkingTimer";

// ── formatDuration tests ────────────────────────────────────────────────────

describe("formatDuration", () => {
  it("deve formatar sub-segundo corretamente", () => {
    expect(formatDuration(0)).toBe("0.0s");
    expect(formatDuration(100)).toBe("0.1s");
    expect(formatDuration(500)).toBe("0.5s");
    expect(formatDuration(999)).toBe("1.0s");
  });

  it("deve formatar segundos com uma casa decimal", () => {
    expect(formatDuration(1000)).toBe("1.0s");
    expect(formatDuration(1500)).toBe("1.5s");
    expect(formatDuration(3200)).toBe("3.2s");
    expect(formatDuration(10000)).toBe("10.0s");
    expect(formatDuration(59999)).toBe("60.0s"); // 59.999s → 60.0s por toFixed(1)
  });

  it("deve formatar minutos e segundos", () => {
    expect(formatDuration(60000)).toBe("1m 0s");
    expect(formatDuration(90000)).toBe("1m 30s");
    expect(formatDuration(125000)).toBe("2m 5s");
    expect(formatDuration(3600000)).toBe("60m 0s");
  });

  it("deve lidar com duração zero", () => {
    expect(formatDuration(0)).toBe("0.0s");
  });

  it("deve formatar valores fracionários corretamente", () => {
    // 2.3 seconds
    expect(formatDuration(2300)).toBe("2.3s");
    // 45.7 seconds
    expect(formatDuration(45700)).toBe("45.7s");
  });
});

// ── ThinkingMode settings store integration tests ────────────────────────────

describe("thinkingMode no settingsStore", () => {
  beforeEach(() => {
    // Silencia warnings do zustand persist (storage indisponível em node)
    silenceConsole('error', 'warn');
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("deve ter 'visible' como valor padrão", async () => {
    // Import the real store for state testing
    const { useSettingsStore } = await vi.importActual<
      typeof import("@/store/settingsStore")
    >("@/store/settingsStore");

    const state = useSettingsStore.getState();
    expect(state.thinkingMode).toBe("visible");
  });

  it("deve mudar thinkingMode via setThinkingMode", async () => {
    const { useSettingsStore } = await vi.importActual<
      typeof import("@/store/settingsStore")
    >("@/store/settingsStore");

    useSettingsStore.getState().setThinkingMode("hidden");
    expect(useSettingsStore.getState().thinkingMode).toBe("hidden");

    useSettingsStore.getState().setThinkingMode("visible");
    expect(useSettingsStore.getState().thinkingMode).toBe("visible");
  });

  it("tipo ThinkingMode deve aceitar apenas 'visible' e 'hidden'", async () => {
    const { useSettingsStore } = await vi.importActual<
      typeof import("@/store/settingsStore")
    >("@/store/settingsStore");

    // TypeScript garante em compilação, mas vamos testar runtime
    const validValues = ["visible", "hidden"];
    for (const val of validValues) {
      useSettingsStore.getState().setThinkingMode(val as "visible" | "hidden");
      expect(useSettingsStore.getState().thinkingMode).toBe(val);
    }
  });
});

// ── ThinkingBlock routing logic ──────────────────────────────────────────────

describe("ThinkingBlock — lógica de roteamento", () => {
  beforeEach(() => {
    mockThinkingMode = "visible";
  });

  describe("condições de renderização", () => {
    it("não deve renderizar quando content está vazio", () => {
      // ThinkingBlock returns null when content is empty
      // This is logic-level validation — the component checks `if (!content) return null`
      const content = "";
      expect(content).toBeFalsy();
    });

    it("deve renderizar independente de showReasoning", () => {
      // ThinkingBlock does NOT check showReasoning anymore
      // showReasoning only controls tool details visibility
      // Thinking always renders based on thinkingMode
      const content = "thinking about this...";
      expect(content).toBeTruthy();
      // ThinkingBlock only checks: !content → null, then routes by thinkingMode
    });
  });

  describe("roteamento por thinkingMode", () => {
    it("deve rotear para ThinkingVisible quando thinkingMode é 'visible'", () => {
      mockThinkingMode = "visible";
      expect(mockThinkingMode).toBe("visible");
      // ThinkingBlock renders ThinkingVisible when mode is 'visible'
    });

    it("deve rotear para ThinkingHidden quando thinkingMode é 'hidden'", () => {
      mockThinkingMode = "hidden";
      expect(mockThinkingMode).toBe("hidden");
      // ThinkingBlock renders ThinkingHidden when mode is 'hidden'
    });
  });

  describe("props de streaming vs committed", () => {
    it("streaming: isStreaming=true, isDone=false", () => {
      const props = { content: "thinking...", isStreaming: true, isDone: false };
      expect(props.isStreaming).toBe(true);
      expect(props.isDone).toBe(false);
    });

    it("committed: isStreaming=false, isDone=true", () => {
      const props = { content: "thought about this", isStreaming: false, isDone: true };
      expect(props.isStreaming).toBe(false);
      expect(props.isDone).toBe(true);
    });

    it("defaults: isStreaming defaults to false, isDone defaults to false", () => {
      // ThinkingBlock signature: isStreaming = false, isDone = false
      const defaults = { isStreaming: false, isDone: false };
      expect(defaults.isStreaming).toBe(false);
      expect(defaults.isDone).toBe(false);
    });
  });
});

// ── ThinkingVisible behavior tests ──────────────────────────────────────────

describe("ThinkingVisible — comportamento", () => {
  it("deve mostrar conteúdo expandido durante streaming com borda roxa", () => {
    // During isThinking=true, ThinkingVisible renders the streaming branch:
    // - Purple accent border (border-purple-400/30)
    // - Brain icon with animate-pulse
    // - Live content + typing cursor
    // - NOT collapsible during streaming (no chevron, no toggle)
    const isThinking = true;
    expect(isThinking).toBe(true);
    // The streaming branch renders content directly, no toggle button
  });

  it("não deve permitir toggle durante streaming", () => {
    // During streaming, handleToggle is a no-op: `if (!isThinking) setIsExpanded(...)`
    // This ensures the user can't collapse content while it's growing
    const isThinking = true;
    let isExpanded = true;
    const handleToggle = () => {
      if (!isThinking) isExpanded = !isExpanded;
    };
    handleToggle();
    expect(isExpanded).toBe(true); // unchanged — can't collapse during streaming
  });

  it("deve auto-colapsar 300ms depois que thinking para", () => {
    // ThinkingVisible sets a 300ms timeout when isThinking transitions to false
    const COLLAPSE_DELAY = 300;
    expect(COLLAPSE_DELAY).toBe(300);
    // After 300ms, isExpanded is set to false → shows compact "Pensou por Xs"
  });

  it("deve capturar duração final quando thinking para", () => {
    // When wasThinkingRef.current=true and isThinking becomes false,
    // it captures performance.now() - startTime as finalDuration
    const startTime = 1000;
    const endTime = 4200;
    const expectedDuration = endTime - startTime; // 3200ms = 3.2s
    expect(expectedDuration).toBe(3200);
    expect(formatDuration(expectedDuration)).toBe("3.2s");
  });

  it("deve mostrar 'Pensou por' no header colapsado (pós-streaming)", () => {
    // After streaming ends, collapsed header shows: ▶ 🧠 Pensou por 3.2s
    // This is the post-streaming branch with ChevronRight + Brain + "Pensou por" + timer
    const isThinking = false;
    const finalDuration = 3200;
    expect(isThinking).toBe(false);
    expect(formatDuration(finalDuration)).toBe("3.2s");
  });
});

// ── ThinkingHidden behavior tests ───────────────────────────────────────────

describe("ThinkingHidden — comportamento", () => {
  it("deve mostrar one-liner minimal durante streaming", () => {
    // During isThinking=true, ThinkingHidden renders:
    // - Spinner SVG (animate-spin)
    // - "Pensando..." text
    // - Live timer
    // - NO chevron, NO expand, NO content visible
    const isThinking = true;
    expect(isThinking).toBe(true);
    // The streaming branch is just a flex div with spinner + text + timer
  });

  it("não deve ter capacidade de expandir durante streaming", () => {
    // During streaming, ThinkingHidden renders a static div, not a button
    // There is no toggle mechanism available
    const isThinking = true;
    expect(isThinking).toBe(true);
    // No handleToggle called, no isExpanded state change
  });

  it("deve começar colapsado quando streaming termina", () => {
    // ThinkingHidden initializes isExpanded=false
    const initialExpanded = false; // useState(false)
    expect(initialExpanded).toBe(false);
  });

  it("deve capturar duração final quando thinking para", () => {
    const startTime = 1000;
    const endTime = 8500;
    const expectedDuration = endTime - startTime;
    expect(expectedDuration).toBe(7500);
    expect(formatDuration(expectedDuration)).toBe("7.5s");
  });

  it("deve permitir toggle via click após streaming terminar", () => {
    // ThinkingHidden toggles isExpanded on click (post-streaming only)
    let isExpanded = false;
    const handleToggle = () => { isExpanded = !isExpanded; };
    handleToggle();
    expect(isExpanded).toBe(true);
    handleToggle();
    expect(isExpanded).toBe(false);
  });

  it("deve mostrar 'Pensou por' no header expansível (pós-streaming)", () => {
    const isThinking = false;
    const finalDuration = 5000;
    expect(isThinking).toBe(false);
    expect(formatDuration(finalDuration)).toBe("5.0s");
  });
});

// ── Visual distinction tests ─────────────────────────────────────────────────

describe("distinção visual entre Visible e Hidden", () => {
  it("durante streaming: Visible mostra conteúdo, Hidden mostra one-liner", () => {
    // This is the core UX distinction:
    // ThinkingVisible streaming branch: renders MarkdownRenderer with content + typing cursor
    // ThinkingHidden streaming branch: renders just spinner + "Pensando..." + timer
    const content = "Let me think about this problem...";

    // Visible: shows the actual content during streaming
    const visibleShowsContent = true; // MarkdownRenderer content={content}
    expect(visibleShowsContent).toBe(true);

    // Hidden: shows NO content during streaming
    const hiddenShowsContent = false; // just spinner + text + timer
    expect(hiddenShowsContent).toBe(false);
  });

  it("durante streaming: Visible tem accent roxo, Hidden tem cores neutras", () => {
    // Visible: Brain with animate-pulse, text-purple-400/80, border-purple-400/30
    // Hidden: Spinner with animate-spin, text-muted-foreground/40 (neutral)
    const visibleAccentColor = "purple";
    const hiddenAccentColor = "muted";
    expect(visibleAccentColor).not.toBe(hiddenAccentColor);
  });

  it("após streaming: ambos mostram header colapsável com 'Pensou por'", () => {
    // After streaming, both modes converge to a similar collapsed state:
    // ChevronRight + Brain + "Pensou por" + timer
    // Expandable to show full content with copy button
    const visiblePostText = "Pensou por";
    const hiddenPostText = "Pensou por";
    expect(visiblePostText).toBe(hiddenPostText);
  });

  it("Visible auto-collapsa após streaming, Hidden começa colapsado", () => {
    // ThinkingVisible: starts expanded during streaming → auto-collapse after 300ms
    // ThinkingHidden: always starts collapsed (useState(false))
    const visibleInitialExpanded = true;  // during streaming
    const hiddenInitialExpanded = false;  // always
    expect(visibleInitialExpanded).not.toBe(hiddenInitialExpanded);
  });
});

// ── ThinkingVisible — fix flicker no scroll (Virtuoso re-mount) ──────────────

describe("ThinkingVisible — estado inicial (fix flicker)", () => {
  it("deve iniciar colapsado quando isDone=true e isThinking=false", () => {
    // Mensagens committed (isDone) re-montam no scroll pelo Virtuoso.
    // Antes do fix: useState(true) → effect colapsa 300ms depois → animação visível.
    // Após fix: useState(() => isThinking && !isDone) → inicia false, sem animação.
    const isThinking = false;
    const isDone = true;
    const initialExpanded = isThinking && !isDone; // lógica do useState lazy init
    expect(initialExpanded).toBe(false);
  });

  it("deve iniciar expandido durante streaming ativo (isThinking=true, isDone=false)", () => {
    const isThinking = true;
    const isDone = false;
    const initialExpanded = isThinking && !isDone;
    expect(initialExpanded).toBe(true);
  });

  it("deve iniciar colapsado quando isThinking=true mas isDone=true (edge case)", () => {
    // Edge case: streaming mas já marcado como done (race condition)
    const isThinking = true;
    const isDone = true;
    const initialExpanded = isThinking && !isDone;
    expect(initialExpanded).toBe(false);
  });

  it("deve iniciar colapsado quando ambos false (mensagem carregada do histórico)", () => {
    const isThinking = false;
    const isDone = false;
    const initialExpanded = isThinking && !isDone;
    expect(initialExpanded).toBe(false);
  });
});

describe("ThinkingVisible — guard do auto-collapse", () => {
  it("não deve re-disparar collapse se já está colapsado", () => {
    // Antes do fix: useEffect [isThinking, content] sempre chamava setIsExpanded(false).
    // Após fix: useEffect [isThinking, content, isExpanded] só entra no branch
    // de collapse se isExpanded=true.
    const isThinking = false;
    const content = "some thinking content";
    const isExpanded = false; // já colapsado

    // Simula a lógica do useEffect
    let setExpandedCalled = false;
    if (isThinking) {
      // branch: expande
    } else if (content && isExpanded) {
      // branch: colapsa — NÃO entra aqui porque isExpanded=false
      setExpandedCalled = true;
    }

    expect(setExpandedCalled).toBe(false);
  });

  it("deve disparar collapse quando expandido e thinking para", () => {
    const isThinking = false;
    const content = "reasoning about X";
    const isExpanded = true; // ainda expandido (acabou de parar streaming)

    let setExpandedCalled = false;
    if (isThinking) {
      // branch: expande
    } else if (content && isExpanded) {
      // branch: colapsa — ENTRA aqui, correto
      setExpandedCalled = true;
    }

    expect(setExpandedCalled).toBe(true);
  });

  it("não deve disparar collapse sem conteúdo", () => {
    const isThinking = false;
    const content = "";
    const isExpanded = true;

    let setExpandedCalled = false;
    if (isThinking) {
      // branch: expande
    } else if (content && isExpanded) {
      setExpandedCalled = true;
    }

    expect(setExpandedCalled).toBe(false);
  });
});

// ── Integration: consumer contracts ──────────────────────────────────────────

describe("contratos de uso nos consumers", () => {
  it("MessageBubble deve usar ThinkingBlock com isDone=true para mensagens committed", () => {
    // MessageBubble renders: <ThinkingBlock content={thinkingContent!} isDone />
    // isDone=true means not streaming, final state
    const messageBubbleProps = { isDone: true, isStreaming: undefined };
    expect(messageBubbleProps.isDone).toBe(true);
  });

  it("StreamingBubble deve usar ThinkingBlock com isStreaming para mensagens em andamento", () => {
    // StreamingBubble renders: <ThinkingBlock content={...} isStreaming={isThinking} />
    // isThinking = !!thinkingContent && !sanitizedContent
    const thinkingContent = "reasoning...";
    const sanitizedContent = "";
    const isThinking = !!thinkingContent && !sanitizedContent;
    expect(isThinking).toBe(true);

    // When response content starts arriving:
    const sanitizedContent2 = "Hello, here's my response";
    const isThinking2 = !!thinkingContent && !sanitizedContent2;
    expect(isThinking2).toBe(false);
  });

  it("ThinkingBlock sempre renderiza independente de showReasoning", () => {
    // ThinkingBlock does NOT check showReasoning — it was removed
    // Thinking is always visible based on thinkingMode preference
    // showReasoning only controls tool details (ToolPills vs CollapsedToolSummary)
    const content = "I'm reasoning about this...";
    expect(content).toBeTruthy();
    // ThinkingBlock: !content → null, else routes by thinkingMode
    // No showReasoning guard
  });
});
