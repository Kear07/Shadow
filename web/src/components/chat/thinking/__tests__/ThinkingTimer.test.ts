import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

import { formatDuration } from '../ThinkingTimer';

describe('ThinkingTimer', () => {
  it('formatDuration deve formatar milissegundos corretamente', () => {
    expect(formatDuration(0)).toBe('0.0s');
    expect(formatDuration(500)).toBe('0.5s');
    expect(formatDuration(1000)).toBe('1.0s');
    expect(formatDuration(59900)).toBe('59.9s');
    expect(formatDuration(60000)).toBe('1m 0s');
    expect(formatDuration(90000)).toBe('1m 30s');
    expect(formatDuration(125000)).toBe('2m 5s');
  });

  it('deve usar interval de 250ms (não 100ms) para economizar CPU', () => {
    const content = fs.readFileSync(
      path.resolve(__dirname, '../ThinkingTimer.tsx'),
      'utf-8'
    );
    // Check that setInterval uses 250ms (call spans multiple lines)
    expect(content).toMatch(/setInterval\([\s\S]*?,\s*250\s*\)/);
    expect(content).not.toMatch(/setInterval\([\s\S]*?,\s*100\s*\)/);
  });

  it('formatDuration deve lidar com valores de borda', () => {
    // Exatamente 1 minuto
    expect(formatDuration(60000)).toBe('1m 0s');
    // Sub-segundo edge
    expect(formatDuration(50)).toBe('0.1s'); // 0.05 rounds to 0.1
    expect(formatDuration(999)).toBe('1.0s'); // 0.999 rounds to 1.0
    // Valores grandes
    expect(formatDuration(3600000)).toBe('60m 0s'); // 1 hora
  });
});
