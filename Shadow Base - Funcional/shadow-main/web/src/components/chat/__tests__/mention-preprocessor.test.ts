/**
 * Testes do preprocessMentions — converte @type:value em <mention> HTML tags.
 */
import { describe, it, expect } from "vitest";
import { preprocessMentions } from "../mention-preprocessor";

describe("preprocessMentions", () => {
  it("deve converter @agent:Nome em <mention>", () => {
    expect(preprocessMentions("Olá @agent:Lucas")).toBe(
      'Olá <mention type="agent">Lucas</mention>',
    );
  });

  it("deve converter @agent:\"Nome Com Espaço\" em <mention>", () => {
    expect(preprocessMentions('Olá @agent:"Shadow"')).toBe(
      'Olá <mention type="agent">Shadow</mention>',
    );
  });

  it("deve converter @skill:\"UI/UX Pro Max\" com espaços", () => {
    expect(preprocessMentions('Usa @skill:"UI/UX Pro Max"')).toBe(
      'Usa <mention type="skill">UI/UX Pro Max</mention>',
    );
  });

  it("deve converter @skill:slug em <mention>", () => {
    expect(preprocessMentions("Usa @skill:web-performance")).toBe(
      'Usa <mention type="skill">web-performance</mention>',
    );
  });

  it("deve converter @mcp:server em <mention>", () => {
    expect(preprocessMentions("Conecta @mcp:databricks")).toBe(
      'Conecta <mention type="mcp">databricks</mention>',
    );
  });

  it("deve converter @tool:nome em <mention>", () => {
    expect(preprocessMentions("Roda @tool:bash")).toBe(
      'Roda <mention type="tool">bash</mention>',
    );
  });

  it("deve converter @file:path em <mention>", () => {
    expect(preprocessMentions("Lê @file:src/index.ts")).toBe(
      'Lê <mention type="file">src/index.ts</mention>',
    );
  });

  it("deve converter @folder:path em <mention>", () => {
    expect(preprocessMentions("Analisa @folder:src/components")).toBe(
      'Analisa <mention type="folder">src/components</mention>',
    );
  });

  it("deve converter múltiplas mentions (com e sem espaço)", () => {
    const input = 'Olá @agent:"Shadow", usa @skill:testing pra analisar @file:test.ts';
    const result = preprocessMentions(input);
    expect(result).toContain('<mention type="agent">Shadow</mention>');
    expect(result).toContain('<mention type="skill">testing</mention>');
    expect(result).toContain('<mention type="file">test.ts</mention>');
  });

  it("não deve alterar texto sem mentions", () => {
    const input = "Texto normal sem mentions";
    expect(preprocessMentions(input)).toBe(input);
  });

  it("não deve alterar emails", () => {
    const input = "Manda pra user@example.com";
    expect(preprocessMentions(input)).toBe(input);
  });

  it("não deve alterar @types desconhecidos", () => {
    const input = "Olha @random:coisa";
    expect(preprocessMentions(input)).toBe(input);
  });

  it("deve preservar markdown em volta", () => {
    const input = '**Bold** com @agent:"Nome Longo" e `code`';
    const result = preprocessMentions(input);
    expect(result).toContain("**Bold**");
    expect(result).toContain('<mention type="agent">Nome Longo</mention>');
    expect(result).toContain("`code`");
  });
});
