"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";

/**
 * Estado de collapse persistente que sobrevive re-montagens do React (scroll do Virtuoso,
 * mudanças de key durante streaming, transições de tool-group).
 *
 * As chaves seguem o padrão `${messageId}:${section}` onde section é uma de:
 *   "tools"      — pills de ferramentas / resumo colapsado de ferramentas
 *   "summary"    — painel de resumo de raciocínio
 *   "thinking"   — bloco de thinking/raciocínio
 *   "metadata"   — metadados da mensagem (toggle ℹ️)
 *   "step:${id}" — step individual dentro do ToolExpandedPanel
 *
 * O Map vive em um ref — mutá-lo NÃO dispara re-renders.
 * Componentes leem dele na montagem (estado inicial) e escrevem no toggle.
 */
type CollapseMap = Map<string, boolean>;

interface CollapseContextValue {
  get: (key: string) => boolean | undefined;
  set: (key: string, value: boolean) => void;
  /** Armazena/recupera dados arbitrários (ex: duração do thinking) que sobrevivem re-montagens */
  getData: (key: string) => unknown;
  setData: (key: string, value: unknown) => void;
  getExpandedSteps: (messageId: string) => Set<string>;
  setStepExpanded: (messageId: string, stepId: string, value: boolean) => void;
  clear: () => void;
}

const CollapseContext = createContext<CollapseContextValue | null>(null);

export function CollapseProvider({ sessionId, children }: Readonly<{ sessionId?: string | null; children: React.ReactNode }>) {
  const mapRef = useRef<CollapseMap>(new Map());
  const dataRef = useRef<Map<string, unknown>>(new Map());
  const prevSessionRef = useRef(sessionId);

  // Limpa ambos os maps quando a sessão muda
  if (sessionId !== prevSessionRef.current) {
    mapRef.current.clear();
    dataRef.current.clear();
    prevSessionRef.current = sessionId;
  }

  const get = useCallback((key: string) => mapRef.current.get(key), []);

  const set = useCallback((key: string, value: boolean) => {
    mapRef.current.set(key, value);
  }, []);

  const getData = useCallback((key: string) => dataRef.current.get(key), []);

  const setData = useCallback((key: string, value: unknown) => {
    dataRef.current.set(key, value);
  }, []);

  const getExpandedSteps = useCallback((messageId: string) => {
    const result = new Set<string>();
    const prefix = `${messageId}:step:`;
    for (const [k, v] of mapRef.current) {
      if (v && k.startsWith(prefix)) {
        result.add(k.slice(prefix.length));
      }
    }
    return result;
  }, []);

  const setStepExpanded = useCallback((messageId: string, stepId: string, value: boolean) => {
    mapRef.current.set(`${messageId}:step:${stepId}`, value);
  }, []);

  const clear = useCallback(() => {
    mapRef.current.clear();
    dataRef.current.clear();
  }, []);

  const value = useRef<CollapseContextValue>({ get, set, getData, setData, getExpandedSteps, setStepExpanded, clear });

  return (
    <CollapseContext.Provider value={value.current}>
      {children}
    </CollapseContext.Provider>
  );
}

/**
 * Hook para estado booleano simples de collapse (tools, thinking, metadata, summary).
 * Retorna [isExpanded, toggle, setExpanded].
 *
 * Lê valor persistido do map na montagem. Escreve de volta a cada toggle.
 * useState local dispara re-renders; o map é a fonte de verdade persistente.
 *
 * @param key — ex: `${messageId}:tools`. Se undefined, usa estado local puro.
 * @param defaultValue — fallback quando não existe entrada no map.
 */
export function useCollapse(
  key: string | undefined,
  defaultValue: boolean = false,
): [boolean, () => void, (v: boolean) => void] {
  const ctx = useContext(CollapseContext);

  const [value, setValue] = useState<boolean>(() => {
    if (!key || !ctx) return defaultValue;
    const stored = ctx.get(key);
    return stored !== undefined ? stored : defaultValue;
  });

  const toggle = useCallback(() => {
    setValue((prev) => {
      const next = !prev;
      if (key && ctx) ctx.set(key, next);
      return next;
    });
  }, [key, ctx]);

  const setExpanded = useCallback((v: boolean) => {
    setValue(v);
    if (key && ctx) ctx.set(key, v);
  }, [key, ctx]);

  return [value, toggle, setExpanded];
}

/**
 * Acesso direto ao contexto de collapse (para estado baseado em Set do ToolExpandedPanel).
 */
export function useCollapseContext(): CollapseContextValue {
  const ctx = useContext(CollapseContext);
  if (!ctx) throw new Error("useCollapseContext deve ser usado dentro de CollapseProvider");
  return ctx;
}
