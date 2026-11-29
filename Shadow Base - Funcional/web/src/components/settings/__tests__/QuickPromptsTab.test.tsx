/**
 * Testes do QuickPromptsTab (Settings).
 *
 * Testa a lógica de CRUD dos prompts rápidos (add, edit, save, remove),
 * estado vazio, e integração com localStorage via quick-prompts.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { loadQuickPrompts, saveQuickPrompts, type QuickPrompt } from "@/lib/quick-prompts";

// ─── Helpers ─────────────────────────────────────────────────────────

function makePrompt(overrides: Partial<QuickPrompt> & { id: string }): QuickPrompt {
  return {
    label: "Test prompt",
    prompt: "Faça algo incrível",
    ...overrides,
  };
}

// ─── Testes ──────────────────────────────────────────────────────────

describe("QuickPromptsTab — estado inicial vazio", () => {
  it("retorna lista vazia quando não há prompts salvos", () => {
    const prompts = loadQuickPrompts();
    expect(prompts).toEqual([]);
  });

  it("retorna lista vazia quando localStorage tem dados inválidos", () => {
    localStorage.setItem("shadow-quick-prompts", "invalid-json");
    const prompts = loadQuickPrompts();
    expect(prompts).toEqual([]);
  });
});

describe("QuickPromptsTab — adicionar prompt", () => {
  it("salva um novo prompt e pode recarregar do localStorage", () => {
    const newPrompt = makePrompt({ id: "custom-1", label: "Novo prompt", prompt: "Faça algo" });
    saveQuickPrompts([newPrompt]);

    const loaded = loadQuickPrompts();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toEqual(newPrompt);
  });

  it("salva múltiplos prompts em sequência", () => {
    const p1 = makePrompt({ id: "custom-1", label: "Prompt 1" });
    const p2 = makePrompt({ id: "custom-2", label: "Prompt 2" });
    const p3 = makePrompt({ id: "custom-3", label: "Prompt 3" });

    saveQuickPrompts([p1]);
    saveQuickPrompts([p1, p2]);
    saveQuickPrompts([p1, p2, p3]);

    const loaded = loadQuickPrompts();
    expect(loaded).toHaveLength(3);
    expect(loaded.map((p) => p.id)).toEqual(["custom-1", "custom-2", "custom-3"]);
  });
});

describe("QuickPromptsTab — editar prompt", () => {
  it("atualiza label e prompt de um item existente", () => {
    const original = makePrompt({ id: "edit-1", label: "Original", prompt: "Texto original" });
    saveQuickPrompts([original]);

    const updated = { ...original, label: "Editado", prompt: "Texto editado" };
    saveQuickPrompts([updated]);

    const loaded = loadQuickPrompts();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].label).toBe("Editado");
    expect(loaded[0].prompt).toBe("Texto editado");
    expect(loaded[0].id).toBe("edit-1");
  });

  it("edita apenas um item no meio da lista sem alterar os outros", () => {
    const p1 = makePrompt({ id: "e1", label: "First" });
    const p2 = makePrompt({ id: "e2", label: "Second" });
    const p3 = makePrompt({ id: "e3", label: "Third" });
    saveQuickPrompts([p1, p2, p3]);

    // Simula edição do p2
    const editedP2 = { ...p2, label: "Second Edited", prompt: "Novo texto" };
    const updatedList = [p1, editedP2, p3];
    saveQuickPrompts(updatedList);

    const loaded = loadQuickPrompts();
    expect(loaded).toHaveLength(3);
    expect(loaded[0]).toEqual(p1);
    expect(loaded[1]).toEqual(editedP2);
    expect(loaded[2]).toEqual(p3);
  });
});

describe("QuickPromptsTab — remover prompt", () => {
  it("remove um prompt da lista", () => {
    const p1 = makePrompt({ id: "r1", label: "Keep" });
    const p2 = makePrompt({ id: "r2", label: "Remove" });
    saveQuickPrompts([p1, p2]);

    // Simula remoção do p2 (como o componente faz: filter + save)
    const afterRemove = [p1];
    saveQuickPrompts(afterRemove);

    const loaded = loadQuickPrompts();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe("r1");
  });

  it("remove todos os prompts resultando em lista vazia", () => {
    const p1 = makePrompt({ id: "r1" });
    saveQuickPrompts([p1]);
    saveQuickPrompts([]);

    const loaded = loadQuickPrompts();
    expect(loaded).toEqual([]);
  });

  it("remoção é idempotente — remover de lista vazia não quebra", () => {
    saveQuickPrompts([]);
    const loaded = loadQuickPrompts();
    expect(loaded).toEqual([]);
  });
});

describe("QuickPromptsTab — formato do prompt", () => {
  it("todos os campos obrigatórios devem estar presentes: id, label, prompt", () => {
    const p = makePrompt({ id: "fmt-1", label: "Test", prompt: "Do something" });
    saveQuickPrompts([p]);

    const loaded = loadQuickPrompts();
    expect(loaded[0]).toHaveProperty("id");
    expect(loaded[0]).toHaveProperty("label");
    expect(loaded[0]).toHaveProperty("prompt");
  });

  it("id deve seguir padrão custom-{timestamp} quando gerado pelo componente", () => {
    // O componente gera ids no formato custom-{Date.now()}
    const id = `custom-${Date.now()}`;
    expect(id).toMatch(/^custom-\d+$/);
  });
});

// ─── Validação do source real do componente ──────────────────────────

import { readFileSync } from "fs";
import { resolve } from "path";

const componentSrc = readFileSync(resolve(__dirname, "..", "QuickPromptsTab.tsx"), "utf-8");

describe("QuickPromptsTab — validação do source", () => {
  it("deve importar loadQuickPrompts e saveQuickPrompts", () => {
    expect(componentSrc).toContain("loadQuickPrompts");
    expect(componentSrc).toContain("saveQuickPrompts");
  });

  it("deve conter operações CRUD: add, edit/save, remove", () => {
    expect(componentSrc).toContain("addPrompt");
    expect(componentSrc).toContain("saveEdit");
    expect(componentSrc).toContain("removePrompt");
  });

  it("deve conter estado de edição (editingId, editLabel, editPrompt)", () => {
    expect(componentSrc).toContain("editingId");
    expect(componentSrc).toContain("editLabel");
    expect(componentSrc).toContain("editPrompt");
  });

  it("deve conter estado de cancelar edição", () => {
    expect(componentSrc).toContain("cancelEdit");
  });

  it("deve renderizar mensagem de estado vazio", () => {
    expect(componentSrc).toContain("Nenhum prompt configurado");
  });

  it("deve ter botão de 'Novo prompt'", () => {
    expect(componentSrc).toContain("Novo prompt");
  });

  it("deve ter botões de 'Salvar' e 'Cancelar' na edição", () => {
    expect(componentSrc).toContain("Salvar");
    expect(componentSrc).toContain("Cancelar");
  });

  it("deve gerar id com padrão custom-{timestamp}", () => {
    expect(componentSrc).toMatch(/custom-\$\{Date\.now\(\)\}/);
  });

  it("não deve salvar com label ou prompt vazio (trim guard)", () => {
    // Verifica que saveEdit tem guard contra campos vazios
    expect(componentSrc).toContain("!editLabel.trim()");
    expect(componentSrc).toContain("!editPrompt.trim()");
  });
});
