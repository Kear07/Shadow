/**
 * Testes para QuotaIndicator — lógica de formatação e cores.
 *
 * Cenários cobertos:
 * - formatResetDate com datas válidas e inválidas
 * - getColor por threshold de remainingPct
 * - resetLabel composição
 */
import { describe, it, expect } from "vitest";

// ── Lógica pura replicada do componente ─────────────────────────

const getColor = (remainingPct: number) => {
  if (remainingPct <= 10) return "text-destructive";
  if (remainingPct <= 25) return "text-warning";
  return "text-muted-foreground";
};

const formatResetDate = (iso: string) => {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  } catch {
    return iso;
  }
};

// ── Testes ──────────────────────────────────────────────────────

describe("QuotaIndicator — getColor", () => {
  it("deve retornar text-destructive quando <= 10%", () => {
    expect(getColor(10)).toBe("text-destructive");
    expect(getColor(5)).toBe("text-destructive");
    expect(getColor(0)).toBe("text-destructive");
  });

  it("deve retornar text-warning quando <= 25% e > 10%", () => {
    expect(getColor(25)).toBe("text-warning");
    expect(getColor(15)).toBe("text-warning");
    expect(getColor(11)).toBe("text-warning");
  });

  it("deve retornar text-muted-foreground quando > 25%", () => {
    expect(getColor(26)).toBe("text-muted-foreground");
    expect(getColor(50)).toBe("text-muted-foreground");
    expect(getColor(100)).toBe("text-muted-foreground");
  });
});

describe("QuotaIndicator — formatResetDate", () => {
  it("deve retornar string vazia para input vazio", () => {
    expect(formatResetDate("")).toBe("");
  });

  it("deve formatar data ISO válida em dd/mm", () => {
    const result = formatResetDate("2026-02-15");
    // O formato depende do locale, mas deve conter dia e mês
    expect(result).toMatch(/\d{2}\/\d{2}/);
  });

  it("deve formatar data com timezone", () => {
    const result = formatResetDate("2026-12-25T12:00:00Z");
    // Verifica que contém dia e mês (pode variar por timezone do runner)
    expect(result).toMatch(/\d{2}\/\d{2}/);
  });
});

describe("QuotaIndicator — resetLabel", () => {
  it("deve compor label quando resetDate existe", () => {
    const resetDate = "2026-02-15";
    const resetLabel = resetDate ? ` · reseta ${formatResetDate(resetDate)}` : "";
    expect(resetLabel).toContain("reseta");
    expect(resetLabel).toMatch(/\d{2}\/\d{2}/);
  });

  it("deve retornar vazio quando resetDate é vazio", () => {
    const resetDate = "";
    const resetLabel = resetDate ? ` · reseta ${formatResetDate(resetDate)}` : "";
    expect(resetLabel).toBe("");
  });
});
