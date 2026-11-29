/**
 * Testes do ProcessingPill.
 *
 * Como o environment é node (sem jsdom), validamos o contrato via source:
 * - Número de strings (optimized from 7 → 5 → 3)
 * - Estrutura dos componentes exportados
 * - Label padrão "Processando"
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const SOURCE_PATH = path.resolve(__dirname, '../ProcessingPill.tsx');
const source = fs.readFileSync(SOURCE_PATH, 'utf-8');

describe('ProcessingPill', () => {
  it('deve ter exatamente 3 strings no array STRINGS (optimized for compositor cost)', () => {
    // Conta entradas no array STRINGS
    const startIdx = source.indexOf('const STRINGS');
    expect(startIdx).toBeGreaterThan(-1);
    const bracketStart = source.indexOf('[', startIdx);
    const bracketEnd = source.indexOf('];', bracketStart);
    const arrayContent = source.slice(bracketStart + 1, bracketEnd);
    const entries = arrayContent.split('},').filter(s => s.includes('{'));
    expect(entries).toBeTruthy();
    expect(entries!.length).toBe(3);
  });

  it('cada string deve ter className processing-string-N', () => {
    for (let i = 1; i <= 3; i++) {
      expect(source).toContain(`processing-string-${i}`);
    }
  });

  it('ProcessingPill deve ter label padrão "Processando"', () => {
    // Verifica default prop
    expect(source).toMatch(/label\s*=\s*"Processando"/);
  });

  it('ProcessingStrings e ProcessingPill devem ser exportados com memo', () => {
    expect(source).toMatch(/export const ProcessingStrings\s*=\s*memo/);
    expect(source).toMatch(/export const ProcessingPill\s*=\s*memo/);
  });

  it('ProcessingStrings deve ter opção randomize', () => {
    expect(source).toContain('randomize');
    // Default deve ser false
    expect(source).toMatch(/randomize\s*=\s*false/);
  });

  it('deve usar aria-hidden para acessibilidade', () => {
    expect(source).toContain('aria-hidden="true"');
  });

  it('deve aceitar prop retryInfo e exibir label "Retentando N/M"', () => {
    // Verifica que ProcessingPill aceita retryInfo como prop
    expect(source).toMatch(/retryInfo/);
    // Verifica que exibe "Retentando" quando retryInfo está presente
    expect(source).toContain('Retentando');
  });

  it('deve aplicar classe CSS de retry quando retryInfo está presente', () => {
    // Verifica a classe CSS amber/retry
    expect(source).toMatch(/processing-pill-retry/);
  });

  it('deve ter lógica condicional para retryInfo vs label padrão', () => {
    // Verifica que há ternário ou condicional baseado em retryInfo
    expect(source).toMatch(/retryInfo\s*\?/);
  });
});
