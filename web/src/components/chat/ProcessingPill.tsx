"use client";

/**
 * ProcessingPill — Vibrating strings indicator inside a pill capsule.
 *
 * 3 vertical "strings" oscillate with a single shared keyframe and different
 * delays/durations — creating a living waveform effect with minimal compositor
 * cost (3 promoted layers instead of the previous 5-7).
 */

import { memo, useMemo } from "react";

const STRINGS = [
  { delay: "0ms", className: "processing-string-1" },
  { delay: "80ms", className: "processing-string-2" },
  { delay: "40ms", className: "processing-string-3" },
];

/** Shuffle array (Fisher-Yates) — retorna cópia */
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Gera delays aleatórios entre 0-200ms */
function randomDelays(count: number): string[] {
  const values = crypto.getRandomValues(new Uint32Array(count));
  return Array.from({ length: count }, (_, i) => `${values[i] % 200}ms`);
}

interface ProcessingPillProps {
  label?: string;
  retryInfo?: { attempt: number; maxAttempts: number } | null;
}

/**
 * ProcessingStrings — apenas as cordas vibrando, sem pill/label.
 * Compacto pra usar inline (ex: ao lado do avatar).
 */
export const ProcessingStrings = memo(function ProcessingStrings({
  className,
  randomize = false,
}: {
  className?: string;
  randomize?: boolean;
}) {
  const strings = useMemo(() => {
    if (!randomize) return STRINGS;
    const shuffled = shuffle(STRINGS);
    const delays = randomDelays(shuffled.length);
    return shuffled.map((s, i) => ({ ...s, delay: delays[i] }));
  }, [randomize]);

  return (
    <div className={`processing-strings ${className ?? ""}`} aria-hidden="true">
      {strings.map((s, i) => (
        <span
          key={`string-${i}`}
          className={`processing-string ${s.className}`}
          style={{ animationDelay: s.delay }}
        />
      ))}
    </div>
  );
});

export const ProcessingPill = memo(function ProcessingPill({
  label = "Processando",
  retryInfo,
}: ProcessingPillProps) {
  const displayLabel = retryInfo
    ? `Retentando ${retryInfo.attempt}/${retryInfo.maxAttempts}`
    : label;

  return (
    <div className={`processing-pill ${retryInfo ? "processing-pill-retry" : ""}`} data-testid="processing-pill">
      <ProcessingStrings />
      <span className="processing-pill-label">{displayLabel}</span>
    </div>
  );
});
