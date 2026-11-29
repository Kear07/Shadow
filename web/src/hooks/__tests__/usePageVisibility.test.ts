/**
 * Testes do usePageVisibility.
 *
 * Como o environment é node (sem jsdom/renderHook), validamos o contrato
 * lendo o source e verificando as garantias do hook:
 *  - Escuta visibilitychange no document
 *  - Adiciona/remove classe "tab-hidden" no <html>
 *  - Limpa listener no cleanup (return do useEffect)
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const SOURCE_PATH = path.resolve(__dirname, '../../hooks/usePageVisibility.ts');
const source = fs.readFileSync(SOURCE_PATH, 'utf-8');

describe('usePageVisibility', () => {
  it('deve registrar listener de visibilitychange', () => {
    expect(source).toContain('addEventListener("visibilitychange"');
  });

  it('deve adicionar classe tab-hidden quando document.hidden', () => {
    expect(source).toContain('classList.add("tab-hidden")');
  });

  it('deve remover classe tab-hidden quando document fica visível', () => {
    expect(source).toContain('classList.remove("tab-hidden")');
  });

  it('deve limpar listener no cleanup do useEffect', () => {
    expect(source).toContain('removeEventListener("visibilitychange"');
    // O cleanup também deve remover a classe para estado limpo
    // Verificamos que o remove aparece dentro do return (cleanup)
    const cleanupMatch = /return\s*\(\)\s*=>\s*\{[\s\S]*?removeEventListener[\s\S]*?classList\.remove/.exec(source);
    expect(cleanupMatch).toBeTruthy();
  });

  it('deve ser exportado como function nomeada (não default export)', () => {
    expect(source).toMatch(/export function usePageVisibility\(\)/);
  });

  it('deve ter "use client" directive (hook React com side-effects)', () => {
    expect(source).toMatch(/^"use client"/);
  });

  it('deve chamar handleVisibilityChange no setup inicial', () => {
    // O hook deve setar o estado inicial (caso a tab já esteja hidden no mount)
    expect(source).toContain('handleVisibilityChange()');
    // Deve aparecer pelo menos 2x: 1 no addEventListener callback ref, 1 como chamada direta
    const calls = source.match(/handleVisibilityChange\(\)/g);
    expect(calls).toBeTruthy();
    expect(calls!.length).toBeGreaterThanOrEqual(2);
  });
});
