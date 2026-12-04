import { describe, it, expect } from "vitest";
import { formatTokenCount, formatTokenCountExact } from "../format-tokens";

describe("formatTokenCount", () => {
  it("mantém números abaixo de mil sem sufixo", () => {
    expect(formatTokenCount(0)).toBe("0");
    expect(formatTokenCount(43)).toBe("43");
    expect(formatTokenCount(999)).toBe("999");
  });

  it("usa 'mil' com uma casa decimal em vírgula", () => {
    expect(formatTokenCount(1000)).toBe("1 mil");
    expect(formatTokenCount(1500)).toBe("1,5 mil");
    expect(formatTokenCount(6512)).toBe("6,5 mil");
    expect(formatTokenCount(9999)).toBe("10 mil");
  });

  it("arredonda para inteiro a partir de 100 mil", () => {
    expect(formatTokenCount(128000)).toBe("128 mil");
    expect(formatTokenCount(128400)).toBe("128 mil");
  });

  it("usa 'milhão' e 'milhões'", () => {
    expect(formatTokenCount(1000000)).toBe("1 milhão");
    expect(formatTokenCount(1200000)).toBe("1,2 milhão");
    expect(formatTokenCount(2500000)).toBe("2,5 milhões");
  });

  it("não escreve '1000 mil' na virada do milhão", () => {
    expect(formatTokenCount(999999)).toBe("1 milhão");
  });

  it("trata valores inválidos como zero", () => {
    expect(formatTokenCount(Number.NaN)).toBe("0");
    expect(formatTokenCount(-5)).toBe("0");
  });
});

describe("formatTokenCountExact", () => {
  it("usa ponto de milhar", () => {
    expect(formatTokenCountExact(43)).toBe("43");
    expect(formatTokenCountExact(6512)).toBe("6.512");
    expect(formatTokenCountExact(128000)).toBe("128.000");
    expect(formatTokenCountExact(1234567)).toBe("1.234.567");
  });

  it("arredonda frações", () => {
    expect(formatTokenCountExact(1234.6)).toBe("1.235");
  });
});
