/**
 * Utilitários compartilhados para parsing de dados de pergunta do tool step "question".
 *
 * O backend persiste perguntas como tool calls normais:
 *   - tool_input (ToolStep.args): { question, header, options[], multiple, custom }
 *   - tool_output (ToolStep.result): "User answered: [[\"opt1\"]]" | "[Question rejected by user]"
 *
 * Este módulo extrai esses dados e converte para o formato de exibição.
 */

import type { ToolStep } from "@shadow/shared";

// ─── Types ───────────────────────────────────────────────────────────

export interface ParsedQuestion {
  question?: string;
  header?: string;
  options?: Array<{ label: string; description?: string }>;
  multiple?: boolean;
}

export interface DerivedAnsweredQuestion {
  /** ID do tool step (estável — vem do backend) */
  stepId: string;
  questionsWithAnswers: {
    question: string;
    header: string;
    selectedAnswers: string[];
  }[];
}

// ─── Parsers ─────────────────────────────────────────────────────────

/**
 * Normaliza args do tool step em array de perguntas.
 * Suporta formato flat (pergunta única) e batch (array).
 *
 * Flat (ghost-server): { header, question, options?, multiple?, custom? }
 * Batch (hipotético):  { questions: [{ header, question, options? }] }
 */
export function parseQuestions(args: unknown): ParsedQuestion[] {
  if (!args || typeof args !== "object") return [];
  const a = args as Record<string, unknown>;

  let raw: unknown[];
  if (Array.isArray(a.questions)) {
    raw = a.questions;
  } else if (a.question || a.header) {
    raw = [a];
  } else {
    return [];
  }

  // Normaliza cada item — garante que options é sempre array ou undefined
  return raw.map((item) => {
    if (!item || typeof item !== "object") return {} as ParsedQuestion;
    const q = item as Record<string, unknown>;
    let options: ParsedQuestion["options"];

    if (Array.isArray(q.options)) {
      options = q.options.filter(
        (o): o is { label: string; description?: string } =>
          !!o && typeof o === "object" && typeof (o as Record<string, unknown>).label === "string",
      );
    } else if (typeof q.options === "string") {
      // Backend pode enviar options como JSON string
      try {
        const parsed = JSON.parse(q.options);
        if (Array.isArray(parsed)) {
          options = parsed.filter(
            (o): o is { label: string; description?: string } =>
              !!o && typeof o === "object" && typeof (o as Record<string, unknown>).label === "string",
          );
        }
      } catch {
        // Ignora — options inválido
      }
    }

    return {
      question: typeof q.question === "string" ? q.question : undefined,
      header: typeof q.header === "string" ? q.header : undefined,
      options,
      multiple: typeof q.multiple === "boolean" ? q.multiple : undefined,
    };
  });
}

/**
 * Faz parse das respostas do resultado do tool step.
 *
 * Formatos suportados:
 *   - "User answered: [[\"opt1\",\"opt2\"]]" (ghost-server)
 *   - "[Question rejected by user]" / timeout → []
 *   - JSON: { answers: [[...]] }
 *   - Texto plain como resposta customizada
 */
export function parseAnswers(result: string | undefined): string[][] {
  if (!result) return [];

  // Rejeição / timeout / cancelamento
  if (
    result.startsWith("[Question rejected") ||
    result.startsWith("Question timed out") ||
    result.startsWith("question cancelled") ||
    result.startsWith("question timed out")
  ) {
    return [];
  }

  // Wolf-server format: "User answered: [[...]]"
  const prefix = "User answered: ";
  if (result.startsWith(prefix)) {
    try {
      const parsed = JSON.parse(result.slice(prefix.length));
      if (Array.isArray(parsed)) return parsed as string[][];
    } catch {
      const text = result.slice(prefix.length).trim();
      if (text) return [[text]];
    }
    return [];
  }

  // JSON format: { answers: [[...]] }
  try {
    const parsed = JSON.parse(result);
    if (parsed?.answers && Array.isArray(parsed.answers)) {
      return parsed.answers as string[][];
    }
  } catch {
    if (result.trim()) return [[result.trim()]];
  }

  return [];
}

// ─── Deriver ─────────────────────────────────────────────────────────

/**
 * Deriva perguntas respondidas a partir dos tool steps de uma mensagem.
 *
 * Filtra tool steps com toolName === "question", status "completed",
 * e resultado contendo resposta do usuário (não rejeição/timeout).
 *
 * Retorna array estável ([] se sem perguntas) — seguro pra uso em memo/render.
 */
export function deriveAnsweredQuestions(toolSteps: ToolStep[] | undefined): DerivedAnsweredQuestion[] {
  if (!toolSteps || toolSteps.length === 0) return EMPTY_ARRAY;

  const result: DerivedAnsweredQuestion[] = [];

  for (const step of toolSteps) {
    if (step.toolName !== "question") continue;
    if (step.status !== "completed") continue;

    const answers = parseAnswers(step.result);
    if (answers.length === 0) continue; // rejeitada ou timeout — não exibe badge

    const questions = parseQuestions(step.args);
    if (questions.length === 0) continue;

    result.push({
      stepId: step.id,
      questionsWithAnswers: questions.map((q, idx) => ({
        question: q.question || q.header || "Pergunta",
        header: q.header || "",
        selectedAnswers: answers[idx] || [],
      })),
    });
  }

  return result.length > 0 ? result : EMPTY_ARRAY;
}

/** Referência estável pra evitar re-renders quando não há perguntas respondidas */
const EMPTY_ARRAY: DerivedAnsweredQuestion[] = [];
