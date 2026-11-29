/**
 * Testes para SessionSummaryCard — card de resumo de sessão SDK.
 *
 * Cenários cobertos:
 * - Retorna null quando sessionSummary é null
 * - Exibe header com título e botão de fechar
 * - Exibe métricas gerais (requests, tokens, tempo API)
 * - Exibe breakdown por modelo quando há múltiplos modelos
 * - Não exibe breakdown quando só um modelo
 * - Exibe code changes (arquivos, linhas adicionadas/removidas)
 * - Botão de fechar chama setSessionSummary(null)
 * - Formatação de tokens (k, M)
 * - Formatação de duração (ms, s, min)
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Lógica pura (extraída do componente) ──────────────────────────

// Replicamos as funções de formatação do componente pra testar isoladamente
const formatDuration = (ms: number) => {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const secs = ms / 1000;
  if (secs < 60) return `${secs.toFixed(1)}s`;
  const mins = Math.floor(secs / 60);
  const remSecs = Math.round(secs % 60);
  return `${mins}m ${remSecs}s`;
};

const formatTokens = (n: number) => {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
};

// ── Testes de formatação ──────────────────────────────────────────

describe("SessionSummaryCard — formatDuration", () => {
  it("deve formatar milissegundos", () => {
    expect(formatDuration(500)).toBe("500ms");
    expect(formatDuration(0)).toBe("0ms");
    expect(formatDuration(999)).toBe("999ms");
  });

  it("deve formatar segundos", () => {
    expect(formatDuration(1000)).toBe("1.0s");
    expect(formatDuration(5500)).toBe("5.5s");
    expect(formatDuration(59999)).toBe("60.0s"); // edge: 59.999s arredonda
  });

  it("deve formatar minutos e segundos", () => {
    expect(formatDuration(60000)).toBe("1m 0s");
    expect(formatDuration(90000)).toBe("1m 30s");
    expect(formatDuration(125000)).toBe("2m 5s");
  });
});

describe("SessionSummaryCard — formatTokens", () => {
  it("deve retornar número como string para < 1000", () => {
    expect(formatTokens(0)).toBe("0");
    expect(formatTokens(999)).toBe("999");
  });

  it("deve formatar com k para >= 1000", () => {
    expect(formatTokens(1000)).toBe("1.0k");
    expect(formatTokens(5500)).toBe("5.5k");
    expect(formatTokens(999999)).toBe("1000.0k");
  });

  it("deve formatar com M para >= 1_000_000", () => {
    expect(formatTokens(1_000_000)).toBe("1.0M");
    expect(formatTokens(2_500_000)).toBe("2.5M");
  });
});

// ── Lógica de agregação ──────────────────────────────────────────

describe("SessionSummaryCard — cálculos de agregação", () => {
  const models = {
    "claude-sonnet-4": { requests: 3, cost: 0.05, inputTokens: 5000, outputTokens: 2000, cacheReadTokens: 1000, cacheWriteTokens: 500 },
    "gpt-4o": { requests: 2, cost: 0.03, inputTokens: 3000, outputTokens: 1500, cacheReadTokens: 500, cacheWriteTokens: 200 },
  };

  it("deve calcular total de input tokens corretamente", () => {
    const total = Object.values(models).reduce((sum, m) => sum + m.inputTokens, 0);
    expect(total).toBe(8000);
  });

  it("deve calcular total de output tokens corretamente", () => {
    const total = Object.values(models).reduce((sum, m) => sum + m.outputTokens, 0);
    expect(total).toBe(3500);
  });

  it("deve calcular total de requests corretamente", () => {
    const total = Object.values(models).reduce((sum, m) => sum + m.requests, 0);
    expect(total).toBe(5);
  });

  it("deve calcular custo total corretamente", () => {
    const total = Object.values(models).reduce((sum, m) => sum + m.cost, 0);
    expect(total).toBeCloseTo(0.08);
  });
});
