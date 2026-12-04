/**
 * Formatação de contagem de tokens em português.
 *
 * Usada no rodapé de cada mensagem, no indicador de contexto e no total da
 * conversa, para o número não aparecer cru ("6.5k") nem em inglês.
 */

/** Uma casa decimal com vírgula, sem ",0" no fim: 6.5 → "6,5" · 10 → "10" */
function oneDecimal(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return rounded.toFixed(1).replace(".", ",").replace(",0", "");
}

/** 43 → "43" · 6512 → "6,5 mil" · 128000 → "128 mil" · 1200000 → "1,2 milhão" */
export function formatTokenCount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n < 1000) return String(Math.round(n));

  if (n < 1_000_000) {
    const mil = n / 1000;
    if (mil < 100) return `${oneDecimal(mil)} mil`;
    const rounded = Math.round(mil);
    if (rounded < 1000) return `${rounded} mil`;
  }

  const milhoes = n / 1_000_000;
  const label = oneDecimal(milhoes);
  return `${label} ${milhoes >= 2 ? "milhões" : "milhão"}`;
}

/** 6512 → "6.512" (ponto de milhar, como se lê em português) */
export function formatTokenCountExact(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const rounded = Math.round(n);
  const sign = rounded < 0 ? "-" : "";
  const digits = Math.abs(rounded).toString();
  let out = "";
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ".";
    out += digits[i];
  }
  return sign + out;
}
