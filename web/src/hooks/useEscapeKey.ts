"use client";

import { useEffect } from "react";

/**
 * Hook que executa um callback quando a tecla Escape é pressionada.
 * Só ativa o listener quando `active` é true (padrão: true).
 *
 * Uso típico: fechar dropdowns, modais, sidebars.
 */
export function useEscapeKey(callback: () => void, active: boolean = true) {
  useEffect(() => {
    if (!active) return;

    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") callback();
    };

    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [callback, active]);
}
