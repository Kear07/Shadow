"use client";

import {
  useState,
  useEffect,
  useCallback,
  useLayoutEffect,
  useRef,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { X, ArrowRight, ArrowLeft, Square, CheckSquare } from "lucide-react";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface OnboardingStep {
  /** CSS selector for the target element to highlight */
  target: string;
  /** Title of this step */
  title: string;
  /** Description / explanation */
  content: string;
  /** Preferred popover placement relative to target */
  placement?: "top" | "bottom" | "left" | "right";
}

interface OnboardingTourProps {
  /** Unique ID — used to persist "don't show again" in localStorage */
  tourId: string;
  /** Ordered list of steps */
  steps: OnboardingStep[];
  /** Called when tour completes or is dismissed */
  onComplete?: () => void;
  /** Called when the active step changes — use to sync external state (e.g. switch tabs) */
  onStepChange?: (stepIndex: number) => void;
  /** Force show even if dismissed (for testing/preview) */
  force?: boolean;
  /** Delay before showing the first step in ms (default 600) */
  delay?: number;
}

// ─── localStorage persistence ─────────────────────────────────────────────────

function getDismissKey(tourId: string) {
  return `onboarding-tour-dismissed:${tourId}`;
}

function isTourDismissed(tourId: string): boolean {
  try {
    return localStorage.getItem(getDismissKey(tourId)) === "true";
  } catch {
    return false;
  }
}

function setTourDismissed(tourId: string, dismissed: boolean) {
  try {
    if (dismissed) {
      localStorage.setItem(getDismissKey(tourId), "true");
    } else {
      localStorage.removeItem(getDismissKey(tourId));
    }
  } catch {
    // localStorage unavailable
  }
}

// ─── Component ────────────────────────────────────────────────────────────────

/**
 * OnboardingTour — guided walkthrough overlay.
 *
 * Shows every time the screen mounts UNLESS the user has checked
 * Shows every time the screen mounts UNLESS the user has checked
 * "Don't show again". That preference is persisted per tourId.
 *
 * Features:
 * - Spotlight cutout around target element via clip-path
 * - Auto-scroll target into view
 * - Keyboard: Escape to dismiss, Arrow keys / Enter to navigate
 * - "Don't show again" checkbox on the last step
 * - Responsive placement with viewport-aware flip
 *
 * @example
 * <OnboardingTour
 *   tourId="agent-creation"
 *   steps={[
 *     { target: '[data-tour="avatar"]', title: "Avatar", content: "Clique pra trocar" },
 *   ]}
 * />
 */
export function OnboardingTour({
  tourId,
  steps,
  onComplete,
  onStepChange,
  force = false,
  delay = 600,
}: OnboardingTourProps) {
  const [active, setActive] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [mounted, setMounted] = useState(false);
  const [spotlightRect, setSpotlightRect] = useState<DOMRect | null>(null);
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties>({});
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const measureTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const step = steps[currentStep];
  const isFirst = currentStep === 0;
  const isLast = currentStep === steps.length - 1;

  // Mount portal
  useEffect(() => setMounted(true), []);

  // Auto-start: always show unless user dismissed AND not forced
  useEffect(() => {
    if (!force && isTourDismissed(tourId)) return;
    if (steps.length === 0) return;

    const timer = setTimeout(() => setActive(true), delay);
    return () => clearTimeout(timer);
  }, [tourId, steps.length, force, delay]);

  // Find and measure target element
  const measureTarget = useCallback(() => {
    if (!active || !step) return;

    const el = document.querySelector(step.target);
    if (!el) {
      if (isLast) {
        handleFinish();
      } else {
        setCurrentStep((s) => s + 1);
      }
      return;
    }

    el.scrollIntoView({ behavior: "smooth", block: "center" });

    // Measure after scroll settles — store timer for cleanup
    if (measureTimerRef.current) clearTimeout(measureTimerRef.current);
    measureTimerRef.current = setTimeout(() => {
      const rect = el.getBoundingClientRect();
      setSpotlightRect(rect);
      measureTimerRef.current = null;
    }, 300);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, currentStep, step?.target]);

  useLayoutEffect(() => {
    measureTarget();
  }, [measureTarget]);

  // Recalculate on resize/scroll
  useEffect(() => {
    if (!active) return;
    window.addEventListener("resize", measureTarget, { passive: true });
    window.addEventListener("scroll", measureTarget, {
      passive: true,
      capture: true,
    });
    return () => {
      window.removeEventListener("resize", measureTarget);
      window.removeEventListener("scroll", measureTarget, true);
      if (measureTimerRef.current) {
        clearTimeout(measureTimerRef.current);
        measureTimerRef.current = null;
      }
    };
  }, [active, measureTarget]);

  // Position popover relative to spotlight
  useLayoutEffect(() => {
    if (!spotlightRect || !popoverRef.current) return;

    const popover = popoverRef.current;
    const popW = popover.offsetWidth;
    const popH = popover.offsetHeight;
    const gap = 12;
    const margin = 16;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const placement = step?.placement ?? "bottom";

    let top = 0;
    let left = 0;

    switch (placement) {
      case "bottom":
        top = spotlightRect.bottom + gap;
        left = spotlightRect.left + spotlightRect.width / 2 - popW / 2;
        break;
      case "top":
        top = spotlightRect.top - popH - gap;
        left = spotlightRect.left + spotlightRect.width / 2 - popW / 2;
        break;
      case "left":
        top = spotlightRect.top + spotlightRect.height / 2 - popH / 2;
        left = spotlightRect.left - popW - gap;
        break;
      case "right":
        top = spotlightRect.top + spotlightRect.height / 2 - popH / 2;
        left = spotlightRect.right + gap;
        break;
    }

    // Auto-flip
    if (placement === "bottom" && top + popH > vh - margin) {
      top = spotlightRect.top - popH - gap;
    } else if (placement === "top" && top < margin) {
      top = spotlightRect.bottom + gap;
    }

    // Clamp
    left = Math.max(margin, Math.min(left, vw - popW - margin));
    top = Math.max(margin, Math.min(top, vh - popH - margin));

    setPopoverStyle({ position: "fixed", top, left });
  }, [spotlightRect, step?.placement]);

  // ── Handlers (ordered by dependency: finish → next/prev → keyboard) ──

  const handleFinish = useCallback(() => {
    setActive(false);
    if (dontShowAgain) {
      setTourDismissed(tourId, true);
    }
    onComplete?.();
  }, [tourId, dontShowAgain, onComplete]);

  const handleSkip = useCallback(() => {
    setActive(false);
    if (dontShowAgain) {
      setTourDismissed(tourId, true);
    }
    onComplete?.();
  }, [tourId, dontShowAgain, onComplete]);

  const handleNext = useCallback(() => {
    if (isLast) {
      handleFinish();
    } else {
      const next = currentStep + 1;
      setCurrentStep(next);
      onStepChange?.(next);
    }
  }, [isLast, currentStep, onStepChange, handleFinish]);

  const handlePrev = useCallback(() => {
    if (!isFirst) {
      const prev = currentStep - 1;
      setCurrentStep(prev);
      onStepChange?.(prev);
    }
  }, [isFirst, currentStep, onStepChange]);

  // Keyboard navigation
  useEffect(() => {
    if (!active) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        handleFinish();
      } else if (e.key === "ArrowRight" || e.key === "Enter") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrev();
      }
    };
    document.addEventListener("keydown", handler, true);
    return () => document.removeEventListener("keydown", handler, true);
  }, [active, handleFinish, handleNext, handlePrev]);

  if (!active || !mounted || !step) return null;

  // Spotlight cutout padding
  const pad = 6;

  const spotlightClip = spotlightRect
    ? `polygon(
        0% 0%, 0% 100%, 100% 100%, 100% 0%, 0% 0%,
        ${spotlightRect.left - pad}px ${spotlightRect.top - pad}px,
        ${spotlightRect.left - pad}px ${spotlightRect.bottom + pad}px,
        ${spotlightRect.right + pad}px ${spotlightRect.bottom + pad}px,
        ${spotlightRect.right + pad}px ${spotlightRect.top - pad}px,
        ${spotlightRect.left - pad}px ${spotlightRect.top - pad}px
      )`
    : undefined;

  const CheckIcon = dontShowAgain ? CheckSquare : Square;

  const overlay = (
    <dialog open className="fixed inset-0 z-[9998] bg-transparent p-0 m-0 w-full h-full max-w-none max-h-none border-none" aria-modal="true">
      {/* Dark overlay with spotlight cutout */}
      <div
        className="absolute inset-0 bg-black/60 transition-[clip-path] duration-300 ease-out"
        style={{ clipPath: spotlightClip }}
        onClick={handleSkip}
        onKeyDown={(e) => { if (e.key === 'Escape') handleSkip(); }}
        role="presentation"
      />

      {/* Spotlight ring */}
      {spotlightRect && (
        <div
          className="absolute rounded-xl ring-2 ring-primary/50 ring-offset-2 ring-offset-transparent pointer-events-none transition-all duration-300 ease-out"
          style={{
            top: spotlightRect.top - pad,
            left: spotlightRect.left - pad,
            width: spotlightRect.width + pad * 2,
            height: spotlightRect.height + pad * 2,
          }}
        />
      )}

      {/* Popover card */}
      <div
        ref={popoverRef}
        style={popoverStyle}
        className={cn(
          "z-[9999] w-80",
          "bg-popover/95 backdrop-blur-md rounded-xl shadow-2xl",
          "border border-border/50",
          "animate-in fade-in slide-in-from-bottom-2 duration-200",
        )}
      >
        {/* Header */}
        <div className="flex items-start justify-between px-4 pt-3 pb-0">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <span className="flex items-center justify-center w-5 h-5 rounded-full bg-primary/15 text-xs font-bold text-primary shrink-0">
              {currentStep + 1}
            </span>
            <p className="text-sm font-semibold text-foreground">
              {step.title}
            </p>
          </div>
          <button // ds-guardrail-ignore — internal DS component
            type="button"
            onClick={handleSkip}
            className="p-1 rounded-md hover:bg-muted/50 text-muted-foreground hover:text-foreground transition-colors shrink-0 ml-2"
            aria-label="Pular tour"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="px-4 py-2.5">
          <p className="text-sm text-muted-foreground leading-relaxed">
            {step.content}
          </p>
        </div>

        {/* "Don't show again" — only on last step */}
        {isLast && (
          <div className="px-4 pb-2">
            <label className="flex items-center gap-2 group cursor-pointer">
              <input
                type="checkbox"
                checked={dontShowAgain}
                onChange={() => setDontShowAgain((v) => !v)}
                className="sr-only"
              />
              <CheckIcon
                className={cn(
                  "h-4 w-4 transition-colors",
                  dontShowAgain
                    ? "text-primary"
                    : "text-muted-foreground/40 group-hover:text-muted-foreground/60",
                )}
              />
              <span className="text-xs text-muted-foreground/60 group-hover:text-muted-foreground transition-colors">
                Não mostrar novamente
              </span>
            </label>
          </div>
        )}

        {/* Footer: progress + nav */}
        <div className="flex items-center justify-between px-4 pb-3 pt-1 border-t border-border/20">
          {/* Progress dots */}
          <div className="flex items-center gap-1">
            {steps.map((s, i) => {
              let dotStyle: string;
              if (i === currentStep) dotStyle = "w-4 h-1.5 bg-primary";
              else if (i < currentStep) dotStyle = "w-1.5 h-1.5 bg-primary/40";
              else dotStyle = "w-1.5 h-1.5 bg-muted-foreground/20";

              return (
                <div
                  key={s.target}
                  className={cn("rounded-full transition-all duration-200", dotStyle)}
                />
              );
            })}
          </div>

          {/* Navigation */}
          <div className="flex items-center gap-1.5">
            {!isFirst && (
              <button // ds-guardrail-ignore — internal DS component
                type="button"
                onClick={handlePrev}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-sm text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Voltar
              </button>
            )}
            <button // ds-guardrail-ignore — internal DS component
              type="button"
              onClick={handleNext}
              className="flex items-center gap-1 px-3 py-1.5 rounded-md text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              {isLast ? "Entendi" : "Próximo"}
              {!isLast && <ArrowRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );

  return createPortal(overlay, document.body);
}

// ─── Helper: reset dismissal (for settings/debug) ─────────────────────────────

/** Reset a tour so it shows again */
export function resetOnboardingTour(tourId: string) {
  setTourDismissed(tourId, false);
}
