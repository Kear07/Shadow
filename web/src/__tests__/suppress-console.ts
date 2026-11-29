/**
 * Helper para suprimir output de console esperado durante testes.
 *
 * Evita poluição de stderr/stdout com logs de erro/warn que são
 * comportamento esperado em testes de paths de erro e zustand persist.
 *
 * Uso no beforeEach:
 *   import { silenceConsole } from '@/__tests__/suppress-console';
 *
 *   beforeEach(() => { silenceConsole('error', 'warn'); });
 *   afterEach(() => { vi.restoreAllMocks(); });
 */
import { vi } from 'vitest';

type ConsoleMethod = 'error' | 'warn' | 'log' | 'info';

/**
 * Silencia métodos do console via vi.spyOn.
 * Deve ser chamado dentro de beforeEach.
 * Requer vi.restoreAllMocks() no afterEach correspondente.
 */
export function silenceConsole(...methods: ConsoleMethod[]): void {
  for (const method of methods) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
}
