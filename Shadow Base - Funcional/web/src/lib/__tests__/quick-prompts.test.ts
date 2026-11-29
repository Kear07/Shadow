/**
 * Testes da lib quick-prompts.
 *
 * Testa loadQuickPrompts e saveQuickPrompts com foco em:
 * - localStorage vazio / ausente
 * - JSON inválido
 * - Shape errado (objeto, null, array com campos faltando)
 * - Dados válidos
 * - Falha de escrita no localStorage
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { loadQuickPrompts, saveQuickPrompts, type QuickPrompt } from "@/lib/quick-prompts";

// ─── Helpers ─────────────────────────────────────────────────────────

const STORAGE_KEY = "shadow-quick-prompts";

const validPrompts: QuickPrompt[] = [
  { id: "p1", label: "Resumir", prompt: "Resuma o texto acima" },
  { id: "p2", label: "Traduzir", prompt: "Traduza para inglês" },
];

// ─── loadQuickPrompts ────────────────────────────────────────────────

describe("loadQuickPrompts — retorna [] quando não há localStorage", () => {
  it("retorna array vazio quando a key não existe", () => {
    expect(loadQuickPrompts()).toEqual([]);
  });

  it("retorna array vazio quando getItem retorna null", () => {
    // localStorage.getItem retorna null por padrão para keys inexistentes
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(loadQuickPrompts()).toEqual([]);
  });
});

describe("loadQuickPrompts — retorna [] quando JSON inválido", () => {
  it("retorna array vazio para string aleatória", () => {
    localStorage.setItem(STORAGE_KEY, "not-json-at-all");
    expect(loadQuickPrompts()).toEqual([]);
  });

  it("retorna array vazio para JSON truncado", () => {
    localStorage.setItem(STORAGE_KEY, '[{"id":"1","label":"te');
    expect(loadQuickPrompts()).toEqual([]);
  });

  it("retorna array vazio para string vazia", () => {
    localStorage.setItem(STORAGE_KEY, "");
    expect(loadQuickPrompts()).toEqual([]);
  });
});

describe("loadQuickPrompts — retorna [] quando shape errado", () => {
  it("retorna array vazio quando é um objeto (não array)", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ id: "1", label: "Test", prompt: "abc" }));
    expect(loadQuickPrompts()).toEqual([]);
  });

  it("retorna array vazio quando é null", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(null));
    expect(loadQuickPrompts()).toEqual([]);
  });

  it("retorna array vazio quando é um número", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(42));
    expect(loadQuickPrompts()).toEqual([]);
  });

  it("retorna array vazio quando é uma string", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify("hello"));
    expect(loadQuickPrompts()).toEqual([]);
  });

  it("retorna array vazio quando é boolean", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(true));
    expect(loadQuickPrompts()).toEqual([]);
  });

  it("retorna array vazio quando array tem item sem id", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{ label: "Test", prompt: "abc" }]));
    expect(loadQuickPrompts()).toEqual([]);
  });

  it("retorna array vazio quando array tem item sem label", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id: "1", prompt: "abc" }]));
    expect(loadQuickPrompts()).toEqual([]);
  });

  it("retorna array vazio quando array tem item sem prompt", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id: "1", label: "Test" }]));
    expect(loadQuickPrompts()).toEqual([]);
  });

  it("retorna array vazio quando array tem item com id numérico (não string)", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id: 1, label: "Test", prompt: "abc" }]));
    expect(loadQuickPrompts()).toEqual([]);
  });

  it("retorna array vazio quando array tem null como item", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([null]));
    expect(loadQuickPrompts()).toEqual([]);
  });

  it("retorna array vazio quando um item é válido mas outro não", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        { id: "1", label: "Valid", prompt: "ok" },
        { id: 2, label: "Invalid id type", prompt: "fail" },
      ]),
    );
    expect(loadQuickPrompts()).toEqual([]);
  });
});

describe("loadQuickPrompts — retorna prompts quando QuickPrompt[] válido", () => {
  it("retorna array com prompts válidos", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(validPrompts));
    const result = loadQuickPrompts();
    expect(result).toEqual(validPrompts);
    expect(result).toHaveLength(2);
  });

  it("retorna array vazio válido quando salvo como []", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
    expect(loadQuickPrompts()).toEqual([]);
  });

  it("preserva campos extras sem quebrar (forward-compatible)", () => {
    const withExtras = [{ id: "1", label: "Test", prompt: "abc", extra: "ignored" }];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(withExtras));
    const result = loadQuickPrompts();
    // Deve carregar pois tem os 3 campos obrigatórios como string
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("1");
  });

  it("retorna prompt único corretamente", () => {
    const single: QuickPrompt[] = [{ id: "solo", label: "Solo", prompt: "Único prompt" }];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(single));
    const result = loadQuickPrompts();
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual(single[0]);
  });
});

// ─── saveQuickPrompts ────────────────────────────────────────────────

describe("saveQuickPrompts — salva no localStorage", () => {
  it("salva array de prompts como JSON stringificado", () => {
    saveQuickPrompts(validPrompts);
    const raw = localStorage.getItem(STORAGE_KEY);
    expect(raw).toBe(JSON.stringify(validPrompts));
  });

  it("salva array vazio", () => {
    saveQuickPrompts([]);
    const raw = localStorage.getItem(STORAGE_KEY);
    expect(raw).toBe("[]");
  });

  it("sobrescreve dados anteriores", () => {
    saveQuickPrompts(validPrompts);
    const newPrompts: QuickPrompt[] = [{ id: "new", label: "New", prompt: "Overwritten" }];
    saveQuickPrompts(newPrompts);

    const loaded = loadQuickPrompts();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe("new");
  });

  it("round-trip: save → load retorna os mesmos dados", () => {
    saveQuickPrompts(validPrompts);
    const loaded = loadQuickPrompts();
    expect(loaded).toEqual(validPrompts);
  });
});

describe("saveQuickPrompts — lida com falha de localStorage gracefully", () => {
  it("não lança exceção quando localStorage.setItem falha", () => {
    const originalSetItem = localStorage.setItem;
    localStorage.setItem = () => {
      throw new Error("QuotaExceededError");
    };

    expect(() => saveQuickPrompts(validPrompts)).not.toThrow();

    localStorage.setItem = originalSetItem;
  });

  it("não corrompe dados existentes quando setItem falha", () => {
    // Primeiro, salva dados válidos
    saveQuickPrompts(validPrompts);

    // Depois, tenta salvar com localStorage falhando
    const originalSetItem = localStorage.setItem;
    localStorage.setItem = () => {
      throw new Error("QuotaExceededError");
    };

    saveQuickPrompts([{ id: "fail", label: "Fail", prompt: "Should not save" }]);

    localStorage.setItem = originalSetItem;

    // Dados originais devem estar preservados
    const loaded = loadQuickPrompts();
    expect(loaded).toEqual(validPrompts);
  });
});
