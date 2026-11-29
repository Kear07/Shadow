/**
 * Testes do hook useSuggestions — extrai sugestões de plugin/skill dos tool steps.
 *
 * Cenários cobertos:
 * - Retorna arrays vazios quando toolSteps undefined/vazio
 * - Extrai plugin suggestions de steps com toolName "suggest_plugin"
 * - Extrai skill suggestions de steps com toolName "suggest_skill"
 * - Ignora steps com status !== "completed"
 * - Ignora steps com resultado JSON inválido
 * - Ignora steps sem campos obrigatórios (pluginId/downloadUrl, skillId/downloadUrl)
 * - Lida com toolName com prefixo MCP (ex: "plans.suggest_plugin")
 * - Filtra corretamente mix de steps válidos e inválidos
 */
import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useSuggestions } from '../useSuggestions';
import type { ToolStep } from '@shadow/shared';

/** Helper pra criar ToolStep com defaults */
function makeStep(overrides: Partial<ToolStep> & Pick<ToolStep, 'toolName'>): ToolStep {
  return {
    id: `step-${Math.random().toString(36).slice(2, 8)}`,
    status: 'completed',
    args: '{}',
    result: undefined,
    startedAt: new Date().toISOString(),
    ...overrides,
  } as ToolStep;
}

const validPluginResult = JSON.stringify({
  pluginId: 'my-plugin',
  name: 'My Plugin',
  description: 'A cool plugin',
  version: '1.0.0',
  downloadUrl: 'https://example.com/plugin.zip',
  reason: 'Useful for testing',
});

const validSkillResult = JSON.stringify({
  skillId: 'my-skill',
  name: 'My Skill',
  description: 'A cool skill',
  version: '2.0.0',
  downloadUrl: 'https://example.com/skill.zip',
  reason: 'Useful for coding',
});

describe('useSuggestions', () => {
  // ── Retornos vazios ──

  it('deve retornar arrays vazios quando toolSteps é undefined', () => {
    const { result } = renderHook(() => useSuggestions(undefined));
    expect(result.current.pluginSuggestions).toEqual([]);
    expect(result.current.skillSuggestions).toEqual([]);
  });

  it('deve retornar arrays vazios quando toolSteps é array vazio', () => {
    const { result } = renderHook(() => useSuggestions([]));
    expect(result.current.pluginSuggestions).toEqual([]);
    expect(result.current.skillSuggestions).toEqual([]);
  });

  // ── Plugin suggestions ──

  it('deve extrair plugin suggestion de step "suggest_plugin" completado', () => {
    const steps = [makeStep({ toolName: 'suggest_plugin', result: validPluginResult })];
    const { result } = renderHook(() => useSuggestions(steps));
    expect(result.current.pluginSuggestions).toHaveLength(1);
    expect(result.current.pluginSuggestions[0].pluginId).toBe('my-plugin');
    expect(result.current.pluginSuggestions[0].downloadUrl).toBe('https://example.com/plugin.zip');
  });

  it('deve extrair múltiplas plugin suggestions', () => {
    const plugin2 = JSON.stringify({
      pluginId: 'plugin-2',
      name: 'Plugin 2',
      description: 'Another',
      version: '1.0.0',
      downloadUrl: 'https://example.com/plugin2.zip',
      reason: 'Also useful',
    });
    const steps = [
      makeStep({ toolName: 'suggest_plugin', result: validPluginResult }),
      makeStep({ toolName: 'suggest_plugin', result: plugin2 }),
    ];
    const { result } = renderHook(() => useSuggestions(steps));
    expect(result.current.pluginSuggestions).toHaveLength(2);
  });

  // ── Skill suggestions ──

  it('deve extrair skill suggestion de step "suggest_skill" completado', () => {
    const steps = [makeStep({ toolName: 'suggest_skill', result: validSkillResult })];
    const { result } = renderHook(() => useSuggestions(steps));
    expect(result.current.skillSuggestions).toHaveLength(1);
    expect(result.current.skillSuggestions[0].skillId).toBe('my-skill');
    expect(result.current.skillSuggestions[0].downloadUrl).toBe('https://example.com/skill.zip');
  });

  // ── Ignora steps não completados ──

  it('deve ignorar steps com status "running"', () => {
    const steps = [makeStep({ toolName: 'suggest_plugin', status: 'running', result: validPluginResult })];
    const { result } = renderHook(() => useSuggestions(steps));
    expect(result.current.pluginSuggestions).toEqual([]);
  });

  it('deve ignorar steps com status "error"', () => {
    const steps = [makeStep({ toolName: 'suggest_skill', status: 'error', result: validSkillResult })];
    const { result } = renderHook(() => useSuggestions(steps));
    expect(result.current.skillSuggestions).toEqual([]);
  });

  // ── Ignora JSON inválido ──

  it('deve ignorar steps com resultado JSON inválido', () => {
    const steps = [makeStep({ toolName: 'suggest_plugin', result: 'not-json{' })];
    const { result } = renderHook(() => useSuggestions(steps));
    expect(result.current.pluginSuggestions).toEqual([]);
  });

  // ── Ignora campos obrigatórios ausentes ──

  it('deve ignorar plugin sem pluginId', () => {
    const incomplete = JSON.stringify({ name: 'No ID', downloadUrl: 'https://x.com/p.zip' });
    const steps = [makeStep({ toolName: 'suggest_plugin', result: incomplete })];
    const { result } = renderHook(() => useSuggestions(steps));
    expect(result.current.pluginSuggestions).toEqual([]);
  });

  it('deve ignorar plugin sem downloadUrl', () => {
    const incomplete = JSON.stringify({ pluginId: 'missing-url', name: 'Missing' });
    const steps = [makeStep({ toolName: 'suggest_plugin', result: incomplete })];
    const { result } = renderHook(() => useSuggestions(steps));
    expect(result.current.pluginSuggestions).toEqual([]);
  });

  it('deve ignorar skill sem skillId', () => {
    const incomplete = JSON.stringify({ name: 'No ID', downloadUrl: 'https://x.com/s.zip' });
    const steps = [makeStep({ toolName: 'suggest_skill', result: incomplete })];
    const { result } = renderHook(() => useSuggestions(steps));
    expect(result.current.skillSuggestions).toEqual([]);
  });

  it('deve ignorar skill sem downloadUrl', () => {
    const incomplete = JSON.stringify({ skillId: 'missing-url', name: 'Missing' });
    const steps = [makeStep({ toolName: 'suggest_skill', result: incomplete })];
    const { result } = renderHook(() => useSuggestions(steps));
    expect(result.current.skillSuggestions).toEqual([]);
  });

  // ── Prefixo MCP no toolName ──

  it('deve reconhecer toolName com prefixo MCP "plans.suggest_plugin"', () => {
    // normalizeToolName("plans.suggest_plugin") → "suggest_plugin" (extrai sufixo após o .)
    const steps = [makeStep({ toolName: 'plans.suggest_plugin', result: validPluginResult })];
    const { result } = renderHook(() => useSuggestions(steps));
    // normalizeToolName agora retorna o toolName real (sufixo), não o prefixo
    expect(result.current.pluginSuggestions).toHaveLength(1);
    expect(result.current.pluginSuggestions[0].pluginId).toBe('my-plugin');
  });

  // ── Mix de steps válidos e inválidos ──

  it('deve filtrar corretamente um mix de steps', () => {
    const steps = [
      makeStep({ toolName: 'suggest_plugin', result: validPluginResult }),           // ✅ plugin
      makeStep({ toolName: 'suggest_skill', result: validSkillResult }),             // ✅ skill
      makeStep({ toolName: 'suggest_plugin', status: 'running', result: validPluginResult }), // ❌ running
      makeStep({ toolName: 'bash', result: 'ls output' }),                            // ❌ wrong tool
      makeStep({ toolName: 'suggest_skill', result: 'invalid-json' }),                // ❌ bad json
      makeStep({ toolName: 'suggest_plugin', result: undefined }),                    // ❌ no result
    ];
    const { result } = renderHook(() => useSuggestions(steps));
    expect(result.current.pluginSuggestions).toHaveLength(1);
    expect(result.current.skillSuggestions).toHaveLength(1);
  });

  // ── Steps sem result ──

  it('deve ignorar steps com result undefined', () => {
    const steps = [makeStep({ toolName: 'suggest_plugin', result: undefined })];
    const { result } = renderHook(() => useSuggestions(steps));
    expect(result.current.pluginSuggestions).toEqual([]);
  });

  // ── Outros toolNames não afetam ──

  it('deve ignorar tools que não são suggest_plugin/suggest_skill', () => {
    const steps = [
      makeStep({ toolName: 'bash', status: 'completed', result: '{}' }),
      makeStep({ toolName: 'memory_save', status: 'completed', result: '{}' }),
    ];
    const { result } = renderHook(() => useSuggestions(steps));
    expect(result.current.pluginSuggestions).toEqual([]);
    expect(result.current.skillSuggestions).toEqual([]);
  });
});
