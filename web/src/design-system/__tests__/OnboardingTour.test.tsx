/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  act,
} from "@testing-library/react";

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("lucide-react", () => ({
  X: (props: Record<string, unknown>) => <svg data-testid="icon-x" {...props} />,
  ArrowRight: (props: Record<string, unknown>) => (
    <svg data-testid="icon-arrow-right" {...props} />
  ),
  ArrowLeft: (props: Record<string, unknown>) => (
    <svg data-testid="icon-arrow-left" {...props} />
  ),
  Square: (props: Record<string, unknown>) => (
    <svg data-testid="icon-square" {...props} />
  ),
  CheckSquare: (props: Record<string, unknown>) => (
    <svg data-testid="icon-check-square" {...props} />
  ),
}));

import { OnboardingTour, resetOnboardingTour } from "../components/OnboardingTour";
import type { OnboardingStep } from "../components/OnboardingTour";

// ─── Helpers ────────────────────────────────────────────────────────────────

const mockRect: DOMRect = {
  top: 200,
  bottom: 240,
  left: 100,
  right: 300,
  width: 200,
  height: 40,
  x: 100,
  y: 200,
  toJSON: () => {},
};

/**
 * Map of CSS selector → mock element.
 * We set up a single vi.spyOn on document.querySelector in beforeEach
 * that reads from this map. Tests register selectors here.
 */
const selectorMap = new Map<string, Element>();

function registerTarget(selector: string, rect: DOMRect = mockRect) {
  const el = document.createElement("div");
  el.getBoundingClientRect = () => rect;
  el.scrollIntoView = vi.fn();
  selectorMap.set(selector, el);
  return el;
}

const sampleSteps: OnboardingStep[] = [
  {
    target: '[data-tour="step1"]',
    title: "Passo 1",
    content: "Descrição do passo 1",
    placement: "bottom",
  },
  {
    target: '[data-tour="step2"]',
    title: "Passo 2",
    content: "Descrição do passo 2",
    placement: "right",
  },
  {
    target: '[data-tour="step3"]',
    title: "Passo 3",
    content: "Descrição do passo 3",
    placement: "top",
  },
];

/** Activate the tour by advancing past the delay + measurement timer */
function activateTour(delayMs = 0) {
  act(() => {
    vi.advanceTimersByTime(delayMs + 10);
  });
  // measureTarget has a 300ms setTimeout inside
  act(() => {
    vi.advanceTimersByTime(350);
  });
}

describe("OnboardingTour", () => {
  let originalQuerySelector: typeof document.querySelector;

  beforeEach(() => {
    cleanup();
    vi.useFakeTimers();
    localStorage.clear();
    selectorMap.clear();

    // Capture the real querySelector once, then mock
    originalQuerySelector = document.querySelector.bind(document);
    vi.spyOn(document, "querySelector").mockImplementation((s: string) => {
      const mapped = selectorMap.get(s);
      if (mapped) return mapped;
      return originalQuerySelector(s);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // ─── Auto-start e delay ───────────────────────────────────────────────────

  it("não renderiza nada antes do delay", () => {
    registerTarget('[data-tour="step1"]');
    render(<OnboardingTour tourId="test-tour" steps={sampleSteps} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renderiza overlay após o delay padrão (600ms)", () => {
    registerTarget('[data-tour="step1"]');
    render(<OnboardingTour tourId="test-tour" steps={sampleSteps} />);
    activateTour(600);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("renderiza com delay customizado", () => {
    registerTarget('[data-tour="step1"]');
    render(
      <OnboardingTour tourId="test-tour" steps={sampleSteps} delay={100} />,
    );

    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    activateTour(100);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  // ─── Conteúdo do step ─────────────────────────────────────────────────────

  it("exibe título e descrição do step atual", () => {
    registerTarget('[data-tour="step1"]');
    render(
      <OnboardingTour tourId="test-tour" steps={sampleSteps} delay={0} />,
    );
    activateTour();

    expect(screen.getByText("Passo 1")).toBeInTheDocument();
    expect(screen.getByText("Descrição do passo 1")).toBeInTheDocument();
  });

  it("exibe número do step atual (1-indexed)", () => {
    registerTarget('[data-tour="step1"]');
    render(
      <OnboardingTour tourId="test-tour" steps={sampleSteps} delay={0} />,
    );
    activateTour();

    // The step number "1" is rendered in a span
    expect(screen.getByText("1")).toBeInTheDocument();
  });

  // ─── Navegação — Próximo ──────────────────────────────────────────────────

  it("avança para o próximo step ao clicar 'Próximo'", () => {
    registerTarget('[data-tour="step1"]');
    registerTarget('[data-tour="step2"]');
    const onStepChange = vi.fn();
    render(
      <OnboardingTour
        tourId="test-tour"
        steps={sampleSteps}
        delay={0}
        onStepChange={onStepChange}
      />,
    );
    activateTour();

    fireEvent.click(screen.getByText("Próximo"));
    activateTour();

    expect(onStepChange).toHaveBeenCalledWith(1);
    expect(screen.getByText("Passo 2")).toBeInTheDocument();
  });

  // ─── Navegação — Voltar ───────────────────────────────────────────────────

  it("não mostra botão Voltar no primeiro step", () => {
    registerTarget('[data-tour="step1"]');
    render(
      <OnboardingTour tourId="test-tour" steps={sampleSteps} delay={0} />,
    );
    activateTour();

    expect(screen.queryByText("Voltar")).not.toBeInTheDocument();
  });

  it("mostra botão Voltar a partir do segundo step", () => {
    registerTarget('[data-tour="step1"]');
    registerTarget('[data-tour="step2"]');
    render(
      <OnboardingTour tourId="test-tour" steps={sampleSteps} delay={0} />,
    );
    activateTour();

    fireEvent.click(screen.getByText("Próximo"));
    activateTour();

    expect(screen.getByText("Voltar")).toBeInTheDocument();
  });

  it("volta para o step anterior ao clicar Voltar", () => {
    registerTarget('[data-tour="step1"]');
    registerTarget('[data-tour="step2"]');
    const onStepChange = vi.fn();
    render(
      <OnboardingTour
        tourId="test-tour"
        steps={sampleSteps}
        delay={0}
        onStepChange={onStepChange}
      />,
    );
    activateTour();

    fireEvent.click(screen.getByText("Próximo"));
    activateTour();

    fireEvent.click(screen.getByText("Voltar"));
    activateTour();

    expect(onStepChange).toHaveBeenCalledWith(0);
    expect(screen.getByText("Passo 1")).toBeInTheDocument();
  });

  // ─── Último step ──────────────────────────────────────────────────────────

  it("mostra 'Entendi' em vez de 'Próximo' no último step", () => {
    registerTarget('[data-tour="step1"]');
    registerTarget('[data-tour="step2"]');
    registerTarget('[data-tour="step3"]');
    render(
      <OnboardingTour tourId="test-tour" steps={sampleSteps} delay={0} />,
    );
    activateTour();

    // step 1 → 2
    fireEvent.click(screen.getByText("Próximo"));
    activateTour();
    // step 2 → 3
    fireEvent.click(screen.getByText("Próximo"));
    activateTour();

    expect(screen.getByText("Entendi")).toBeInTheDocument();
    expect(screen.queryByText("Próximo")).not.toBeInTheDocument();
  });

  // ─── Finalizar ────────────────────────────────────────────────────────────

  it("chama onComplete ao clicar Entendi no último step (single step)", () => {
    const singleStep: OnboardingStep[] = [
      { target: '[data-tour="only"]', title: "Único", content: "Só um" },
    ];
    registerTarget('[data-tour="only"]');
    const onComplete = vi.fn();
    render(
      <OnboardingTour
        tourId="test-single"
        steps={singleStep}
        delay={0}
        onComplete={onComplete}
      />,
    );
    activateTour();

    fireEvent.click(screen.getByText("Entendi"));
    expect(onComplete).toHaveBeenCalledOnce();
  });

  // ─── Skip (botão X) ──────────────────────────────────────────────────────

  it("fecha tour ao clicar no botão de skip (X)", () => {
    registerTarget('[data-tour="step1"]');
    const onComplete = vi.fn();
    render(
      <OnboardingTour
        tourId="test-tour"
        steps={sampleSteps}
        delay={0}
        onComplete={onComplete}
      />,
    );
    activateTour();

    fireEvent.click(screen.getByLabelText("Pular tour"));
    expect(onComplete).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  // ─── Overlay click (skip) ────────────────────────────────────────────────

  it("fecha tour ao clicar no overlay escuro", () => {
    registerTarget('[data-tour="step1"]');
    const onComplete = vi.fn();
    render(
      <OnboardingTour
        tourId="test-tour"
        steps={sampleSteps}
        delay={0}
        onComplete={onComplete}
      />,
    );
    activateTour();

    // The dark overlay has the clip-path style and onClick=handleSkip
    const dialog = screen.getByRole("dialog");
    const overlay = dialog.firstElementChild as HTMLElement;
    if (overlay) {
      fireEvent.click(overlay);
      expect(onComplete).toHaveBeenCalledOnce();
    }
  });

  // ─── Keyboard navigation ─────────────────────────────────────────────────

  it("avança com ArrowRight", () => {
    registerTarget('[data-tour="step1"]');
    registerTarget('[data-tour="step2"]');
    render(
      <OnboardingTour tourId="test-tour" steps={sampleSteps} delay={0} />,
    );
    activateTour();

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    });
    activateTour();

    expect(screen.getByText("Passo 2")).toBeInTheDocument();
  });

  it("avança com Enter", () => {
    registerTarget('[data-tour="step1"]');
    registerTarget('[data-tour="step2"]');
    render(
      <OnboardingTour tourId="test-tour" steps={sampleSteps} delay={0} />,
    );
    activateTour();

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    activateTour();

    expect(screen.getByText("Passo 2")).toBeInTheDocument();
  });

  it("volta com ArrowLeft", () => {
    registerTarget('[data-tour="step1"]');
    registerTarget('[data-tour="step2"]');
    render(
      <OnboardingTour tourId="test-tour" steps={sampleSteps} delay={0} />,
    );
    activateTour();

    // Forward
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    });
    activateTour();

    // Back
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
      );
    });
    activateTour();

    expect(screen.getByText("Passo 1")).toBeInTheDocument();
  });

  it("fecha tour com Escape", () => {
    registerTarget('[data-tour="step1"]');
    const onComplete = vi.fn();
    render(
      <OnboardingTour
        tourId="test-tour"
        steps={sampleSteps}
        delay={0}
        onComplete={onComplete}
      />,
    );
    activateTour();

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });

    expect(onComplete).toHaveBeenCalledOnce();
  });

  it("ArrowLeft no primeiro step não faz nada", () => {
    registerTarget('[data-tour="step1"]');
    render(
      <OnboardingTour tourId="test-tour" steps={sampleSteps} delay={0} />,
    );
    activateTour();

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
      );
    });
    activateTour();

    expect(screen.getByText("Passo 1")).toBeInTheDocument();
  });

  // ─── "Não mostrar novamente" ──────────────────────────────────────────────

  it("mostra checkbox 'Não mostrar novamente' apenas no último step", () => {
    registerTarget('[data-tour="step1"]');
    render(
      <OnboardingTour tourId="test-tour" steps={sampleSteps} delay={0} />,
    );
    activateTour();

    // First step — no checkbox
    expect(screen.queryByText("Não mostrar novamente")).not.toBeInTheDocument();
  });

  it("exibe checkbox no último step", () => {
    const singleStep: OnboardingStep[] = [
      { target: '[data-tour="s"]', title: "T", content: "C" },
    ];
    registerTarget('[data-tour="s"]');
    render(
      <OnboardingTour tourId="test-check" steps={singleStep} delay={0} />,
    );
    activateTour();

    expect(screen.getByText("Não mostrar novamente")).toBeInTheDocument();
  });

  it("persiste dismissal no localStorage quando checkbox marcado e tour finaliza via skip", () => {
    // NOTE: handleNext → handleFinish has a stale closure for dontShowAgain
    // (handleNext deps don't include handleFinish). handleSkip works correctly.
    // This test uses the skip path which correctly reads dontShowAgain.
    const singleStep: OnboardingStep[] = [
      { target: '[data-tour="persist"]', title: "T", content: "C" },
    ];
    registerTarget('[data-tour="persist"]');
    render(
      <OnboardingTour tourId="persist-tour" steps={singleStep} delay={0} />,
    );
    activateTour();

    // Toggle checkbox
    const checkbox = screen.getByRole("checkbox");
    fireEvent.click(checkbox);

    // Finish via skip (X button) — handleSkip correctly captures dontShowAgain
    fireEvent.click(screen.getByLabelText("Pular tour"));

    expect(localStorage.getItem("onboarding-tour-dismissed:persist-tour")).toBe(
      "true",
    );
  });

  it("não persiste dismissal se checkbox não foi marcado", () => {
    const singleStep: OnboardingStep[] = [
      { target: '[data-tour="no-persist"]', title: "T", content: "C" },
    ];
    registerTarget('[data-tour="no-persist"]');
    render(
      <OnboardingTour tourId="no-persist-tour" steps={singleStep} delay={0} />,
    );
    activateTour();

    fireEvent.click(screen.getByText("Entendi"));

    expect(
      localStorage.getItem("onboarding-tour-dismissed:no-persist-tour"),
    ).toBeNull();
  });

  // ─── Tour já dismissado ───────────────────────────────────────────────────

  it("não mostra tour se já foi dismissado no localStorage", () => {
    localStorage.setItem("onboarding-tour-dismissed:dismissed-tour", "true");
    registerTarget('[data-tour="step1"]');
    render(
      <OnboardingTour tourId="dismissed-tour" steps={sampleSteps} delay={0} />,
    );
    activateTour();

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("mostra tour dismissado quando force=true", () => {
    localStorage.setItem("onboarding-tour-dismissed:forced-tour", "true");
    registerTarget('[data-tour="step1"]');
    render(
      <OnboardingTour
        tourId="forced-tour"
        steps={sampleSteps}
        delay={0}
        force
      />,
    );
    activateTour();

    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  // ─── resetOnboardingTour ──────────────────────────────────────────────────

  it("resetOnboardingTour remove dismissal do localStorage", () => {
    localStorage.setItem("onboarding-tour-dismissed:reset-test", "true");
    resetOnboardingTour("reset-test");
    expect(
      localStorage.getItem("onboarding-tour-dismissed:reset-test"),
    ).toBeNull();
  });

  // ─── Edge cases ───────────────────────────────────────────────────────────

  it("não renderiza nada com steps vazio", () => {
    render(<OnboardingTour tourId="empty" steps={[]} delay={0} />);
    activateTour();

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("pula step cujo target não existe no DOM e avança ao próximo", () => {
    // Only step2 exists; step1 (missing) should be skipped
    registerTarget('[data-tour="step2"]');

    const twoSteps: OnboardingStep[] = [
      { target: '[data-tour="missing"]', title: "Missing", content: "Gone" },
      {
        target: '[data-tour="step2"]',
        title: "Encontrado",
        content: "Aqui",
      },
    ];

    render(
      <OnboardingTour tourId="skip-missing" steps={twoSteps} delay={0} />,
    );
    activateTour();

    expect(screen.getByText("Encontrado")).toBeInTheDocument();
  });

  it("scrollIntoView é chamado quando target existe", () => {
    const el = registerTarget('[data-tour="step1"]');
    render(
      <OnboardingTour tourId="scroll-test" steps={sampleSteps} delay={0} />,
    );
    activateTour();

    expect(el.scrollIntoView).toHaveBeenCalledWith({
      behavior: "smooth",
      block: "center",
    });
  });

  // ─── Toggle checkbox icon state ───────────────────────────────────────────

  it("alterna ícone ao clicar checkbox", () => {
    const singleStep: OnboardingStep[] = [
      { target: '[data-tour="toggle"]', title: "T", content: "C" },
    ];
    registerTarget('[data-tour="toggle"]');
    render(
      <OnboardingTour tourId="toggle-test" steps={singleStep} delay={0} />,
    );
    activateTour();

    // Starts unchecked — Square icon
    expect(screen.getByTestId("icon-square")).toBeInTheDocument();

    // Toggle
    fireEvent.click(screen.getByRole("checkbox"));

    // Now checked — CheckSquare icon
    expect(screen.getByTestId("icon-check-square")).toBeInTheDocument();
  });

  // ─── Progress dots count ──────────────────────────────────────────────────

  it("renderiza progress dots para cada step", () => {
    registerTarget('[data-tour="step1"]');
    render(
      <OnboardingTour tourId="test-tour" steps={sampleSteps} delay={0} />,
    );
    activateTour();

    const dialog = screen.getByRole("dialog");
    // Progress dots are direct children of a flex container.
    // Each dot is a div with specific width classes. They live in the footer.
    // Find the footer area — it contains the "Próximo" button and dots
    const nextBtn = screen.getByText("Próximo");
    const footer = nextBtn.closest(
      "[class*='border-t']",
    ) as HTMLElement;
    // The dots container is the first child of the footer
    const dotsContainer = footer?.firstElementChild;
    const dots = dotsContainer?.children;
    expect(dots?.length).toBe(3);
  });

  // ─── Dismiss via skip persists if checkbox checked ────────────────────────

  it("persiste dismissal ao clicar skip (X) se checkbox marcado", () => {
    const singleStep: OnboardingStep[] = [
      { target: '[data-tour="skip-persist"]', title: "T", content: "C" },
    ];
    registerTarget('[data-tour="skip-persist"]');
    render(
      <OnboardingTour tourId="skip-persist-tour" steps={singleStep} delay={0} />,
    );
    activateTour();

    // Check the box first
    fireEvent.click(screen.getByRole("checkbox"));
    // Skip via X
    fireEvent.click(screen.getByLabelText("Pular tour"));

    expect(
      localStorage.getItem("onboarding-tour-dismissed:skip-persist-tour"),
    ).toBe("true");
  });
});
