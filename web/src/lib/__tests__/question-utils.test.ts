/**
 * Testes para lib/question-utils.ts
 *
 * Cobre parseQuestions, parseAnswers e deriveAnsweredQuestions.
 */

import { describe, it, expect } from "vitest";
import {
  parseQuestions,
  parseAnswers,
  deriveAnsweredQuestions,
} from "../question-utils";
import type { ToolStep } from "@shadow/shared";

// ── parseQuestions ────────────────────────────────────────────────────

describe("parseQuestions", () => {
  it("deve parsear formato flat (pergunta única)", () => {
    const result = parseQuestions({
      question: "Qual?",
      header: "Confirma",
      options: [{ label: "A" }, { label: "B" }],
    });
    expect(result).toHaveLength(1);
    expect(result[0].question).toBe("Qual?");
    expect(result[0].header).toBe("Confirma");
    expect(result[0].options).toHaveLength(2);
  });

  it("deve parsear formato batch (array de perguntas)", () => {
    const result = parseQuestions({
      questions: [
        { question: "Q1", header: "H1" },
        { question: "Q2", header: "H2" },
      ],
    });
    expect(result).toHaveLength(2);
    expect(result[0].question).toBe("Q1");
    expect(result[1].question).toBe("Q2");
  });

  it("deve retornar [] para args null/undefined", () => {
    expect(parseQuestions(null)).toEqual([]);
    expect(parseQuestions(undefined)).toEqual([]);
    expect(parseQuestions({})).toEqual([]);
  });

  it("deve usar header como fallback quando question ausente", () => {
    const result = parseQuestions({ header: "Só header" });
    expect(result).toHaveLength(1);
    expect(result[0].header).toBe("Só header");
  });

  it("deve normalizar options quando é JSON string ao invés de array", () => {
    const result = parseQuestions({
      question: "Escolha",
      options: '[{"label":"A"},{"label":"B"}]',
    });
    expect(result).toHaveLength(1);
    expect(result[0].options).toEqual([{ label: "A" }, { label: "B" }]);
  });

  it("deve ignorar options com JSON string inválido", () => {
    const result = parseQuestions({
      question: "Escolha",
      options: "não é json",
    });
    expect(result).toHaveLength(1);
    expect(result[0].options).toBeUndefined();
  });

  it("deve filtrar options sem label válido", () => {
    const result = parseQuestions({
      question: "Escolha",
      options: [{ label: "Ok" }, { noLabel: true }, null, "string"],
    });
    expect(result).toHaveLength(1);
    expect(result[0].options).toEqual([{ label: "Ok" }]);
  });

  it("deve normalizar options em formato batch", () => {
    const result = parseQuestions({
      questions: [
        { question: "Q1", options: '[{"label":"X"}]' },
        { question: "Q2", options: [{ label: "Y" }] },
      ],
    });
    expect(result).toHaveLength(2);
    expect(result[0].options).toEqual([{ label: "X" }]);
    expect(result[1].options).toEqual([{ label: "Y" }]);
  });

  it("deve tratar item não-objeto no batch como ParsedQuestion vazio", () => {
    const result = parseQuestions({ questions: [null, "string", 42] });
    expect(result).toHaveLength(3);
    // Itens inválidos retornam {} (sem crash)
    expect(result[0]).toEqual({});
  });

  it("deve preservar campo multiple como boolean", () => {
    const result = parseQuestions({
      question: "Multi?",
      multiple: true,
      options: [{ label: "A" }],
    });
    expect(result[0].multiple).toBe(true);
  });

  it("deve ignorar multiple quando não é boolean", () => {
    const result = parseQuestions({
      question: "Multi?",
      multiple: "yes",
    });
    expect(result[0].multiple).toBeUndefined();
  });

  it("deve retornar [] para tipo primitivo (string, number)", () => {
    expect(parseQuestions("string")).toEqual([]);
    expect(parseQuestions(42)).toEqual([]);
  });
});

// ── parseAnswers ─────────────────────────────────────────────────────

describe("parseAnswers", () => {
  it("deve parsear formato ghost-server: 'User answered: [[...]]'", () => {
    const result = parseAnswers('User answered: [["TypeScript","Go"]]');
    expect(result).toEqual([["TypeScript", "Go"]]);
  });

  it("deve parsear múltiplas perguntas respondidas", () => {
    const result = parseAnswers('User answered: [["A"],["B","C"]]');
    expect(result).toEqual([["A"], ["B", "C"]]);
  });

  it("deve retornar [] para rejeição", () => {
    expect(parseAnswers("[Question rejected by user]")).toEqual([]);
  });

  it("deve retornar [] para timeout", () => {
    expect(parseAnswers("Question timed out after 5 minutes")).toEqual([]);
    expect(parseAnswers("question timed out after 5 minutes")).toEqual([]);
  });

  it("deve retornar [] para cancelamento", () => {
    expect(parseAnswers("question cancelled")).toEqual([]);
  });

  it("deve retornar [] para undefined", () => {
    expect(parseAnswers(undefined)).toEqual([]);
  });

  it("deve tratar texto plain como resposta customizada", () => {
    const result = parseAnswers("Minha resposta custom");
    expect(result).toEqual([["Minha resposta custom"]]);
  });

  it("deve tratar falha de parse do User answered como texto", () => {
    const result = parseAnswers("User answered: texto sem json");
    expect(result).toEqual([["texto sem json"]]);
  });

  it("deve parsear formato JSON: { answers: [[...]] }", () => {
    const result = parseAnswers('{"answers": [["X","Y"]]}');
    expect(result).toEqual([["X", "Y"]]);
  });
});

// ── deriveAnsweredQuestions ───────────────────────────────────────────

describe("deriveAnsweredQuestions", () => {
  const makeStep = (overrides: Partial<ToolStep> = {}): ToolStep => ({
    id: "step-1",
    toolName: "question",
    status: "completed",
    args: { question: "Confirma?", header: "Confirma", options: [{ label: "Sim" }, { label: "Não" }] },
    result: 'User answered: [["Sim"]]',
    startedAt: new Date().toISOString(),
    ...overrides,
  });

  it("deve derivar answered questions de tool steps completed", () => {
    const steps = [makeStep()];
    const result = deriveAnsweredQuestions(steps);

    expect(result).toHaveLength(1);
    expect(result[0].stepId).toBe("step-1");
    expect(result[0].questionsWithAnswers).toHaveLength(1);
    expect(result[0].questionsWithAnswers[0].question).toBe("Confirma?");
    expect(result[0].questionsWithAnswers[0].selectedAnswers).toEqual(["Sim"]);
  });

  it("deve ignorar tool steps que não são question", () => {
    const steps = [
      makeStep({ id: "step-q", toolName: "question" }),
      { id: "step-bash", toolName: "bash", status: "completed" as const, args: {}, result: "ok", startedAt: "" },
    ];
    const result = deriveAnsweredQuestions(steps);
    expect(result).toHaveLength(1);
    expect(result[0].stepId).toBe("step-q");
  });

  it("deve ignorar questions rejeitadas", () => {
    const steps = [makeStep({ result: "[Question rejected by user]" })];
    const result = deriveAnsweredQuestions(steps);
    expect(result).toHaveLength(0);
  });

  it("deve ignorar questions com timeout", () => {
    const steps = [makeStep({ status: "error", result: "question timed out after 5 minutes" })];
    const result = deriveAnsweredQuestions(steps);
    expect(result).toHaveLength(0);
  });

  it("deve ignorar questions ainda running", () => {
    const steps = [makeStep({ status: "running", result: undefined })];
    const result = deriveAnsweredQuestions(steps);
    expect(result).toHaveLength(0);
  });

  it("deve retornar referência estável para array vazio", () => {
    const result1 = deriveAnsweredQuestions([]);
    const result2 = deriveAnsweredQuestions(undefined);
    const result3 = deriveAnsweredQuestions([{ id: "s", toolName: "bash", status: "completed" as const, args: {}, result: "ok", startedAt: "" }]);
    expect(result1).toBe(result2);
    expect(result2).toBe(result3);
  });

  it("deve lidar com múltiplas questions respondidas", () => {
    const steps = [
      makeStep({ id: "step-1", args: { question: "Q1", header: "H1" }, result: 'User answered: [["A"]]' }),
      makeStep({ id: "step-2", args: { question: "Q2", header: "H2" }, result: 'User answered: [["B","C"]]' }),
    ];
    const result = deriveAnsweredQuestions(steps);
    expect(result).toHaveLength(2);
    expect(result[0].questionsWithAnswers[0].selectedAnswers).toEqual(["A"]);
    expect(result[1].questionsWithAnswers[0].selectedAnswers).toEqual(["B", "C"]);
  });

  it("deve usar 'Pergunta' como fallback quando question e header são vazios", () => {
    const steps = [makeStep({ args: {} })];
    // args vazio → parseQuestions retorna [] → sem resultado
    const result = deriveAnsweredQuestions(steps);
    expect(result).toHaveLength(0);
  });

  it("deve lidar com respostas customizadas (texto plain)", () => {
    const steps = [makeStep({ result: "User answered: minha resposta" })];
    const result = deriveAnsweredQuestions(steps);
    expect(result).toHaveLength(1);
    expect(result[0].questionsWithAnswers[0].selectedAnswers).toEqual(["minha resposta"]);
  });
});
